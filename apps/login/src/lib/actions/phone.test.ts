import { resendPhoneCode, setPhone, verifyPhone } from "@/lib/actions/phone";
import { getSessionCookieById, updateSessionCookie } from "@/lib/server/cookies";
import { getSetupAuthorizationError } from "@/lib/server/enrollment-guard";
import { loadSession } from "@/lib/server/session";
import * as zitadel from "@/lib/server/zitadel";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/server/zitadel", () => ({
  getSecuritySettings: vi.fn(),
  getUserByID: vi.fn(),
  resendPhoneCode: vi.fn(),
  updateUser: vi.fn(),
  verifyPhone: vi.fn(),
}));
vi.mock("@/lib/server/service-url", () => ({
  getServiceConfig: vi.fn(() => ({ serviceConfig: { baseUrl: "https://example.com" } })),
}));
vi.mock("@/lib/server/cookies", () => ({ getSessionCookieById: vi.fn(), updateSessionCookie: vi.fn() }));
vi.mock("@/lib/server/session", () => ({ loadSession: vi.fn() }));
vi.mock("@/lib/server/enrollment-guard", () => ({ getSetupAuthorizationError: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("next/headers", () => ({ headers: vi.fn(() => new Headers()) }));

const NOW = 1_000_000_000;
const serviceConfig = { baseUrl: "https://example.com" };
const cookie = { id: "session-1", token: "token-1", otpSmsSentTs: "5" };
const context = {
  loginName: "user@example.com",
  sessionId: "session-1",
  requestId: "oidc_1",
  organization: "org-1",
  checkAfter: true,
};
const params = "loginName=user%40example.com&sessionId=session-1&requestId=oidc_1&organization=org-1&checkAfter=true";

function storedPhone(phone?: { phone: string; isVerified: boolean }) {
  vi.mocked(zitadel.getUserByID).mockResolvedValue({ user: { type: { case: "human", value: { phone } } } } as any);
}

function lastCodeSent(msAgo: number) {
  vi.mocked(getSessionCookieById).mockResolvedValue({ ...cookie, phoneCodeSentTs: `${NOW - msAgo}` } as any);
}

function expectNothingSent() {
  expect(zitadel.updateUser).not.toHaveBeenCalled();
  expect(zitadel.resendPhoneCode).not.toHaveBeenCalled();
  expect(updateSessionCookie).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: NOW });
  vi.mocked(getSessionCookieById).mockResolvedValue(cookie as any);
  vi.mocked(loadSession).mockResolvedValue({ id: "session-1", factors: { user: { id: "user-1" } } } as any);
  vi.mocked(getSetupAuthorizationError).mockResolvedValue(null);
  storedPhone();
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  ["setPhone", () => setPhone({ ...context, phone: "+41791234567" })],
  ["resendPhoneCode", () => resendPhoneCode({ sessionId: "session-1" })],
  ["verifyPhone", () => verifyPhone({ ...context, code: "ABC123" })],
])("%s authorization", (_, run) => {
  test("rejects a session that is not in the cookie", async () => {
    vi.mocked(getSessionCookieById).mockResolvedValue(undefined);

    expect(await run()).toEqual({ error: "errors.couldNotGetSession" });
    expectNothingSent();
    expect(zitadel.verifyPhone).not.toHaveBeenCalled();
  });

  test("rejects a session the API no longer knows", async () => {
    vi.mocked(loadSession).mockResolvedValue(undefined);

    expect(await run()).toEqual({ error: "errors.couldNotGetSession" });
    expectNothingSent();
    expect(zitadel.verifyPhone).not.toHaveBeenCalled();
  });

  test("rejects a session that may not set up OTP SMS", async () => {
    vi.mocked(getSetupAuthorizationError).mockResolvedValue("not allowed");

    expect(await run()).toEqual({ error: "not allowed" });
    expect(getSetupAuthorizationError).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", method: "otp_sms" }),
    );
    expectNothingSent();
    expect(zitadel.verifyPhone).not.toHaveBeenCalled();
  });
});

describe("setPhone", () => {
  test("stores a national number in E.164, sends the code and remembers when", async () => {
    expect(await setPhone({ ...context, phone: "079 123 45 67", country: "CH" })).toEqual({
      redirect: `/phone/verify?${params}`,
    });

    expect(zitadel.updateUser).toHaveBeenCalledTimes(1);
    expect(vi.mocked(zitadel.updateUser).mock.calls[0][0].request).toMatchObject({
      userId: "user-1",
      userType: { case: "human", value: { phone: { phone: "+41791234567", verification: { case: "sendCode" } } } },
    });
    expect(updateSessionCookie).toHaveBeenCalledWith(
      expect.objectContaining({ id: "session-1", session: { ...cookie, phoneCodeSentTs: `${NOW}` } }),
    );
  });

  test.each([
    ["079 123 45 67", undefined],
    ["079 123 45 67", "XX"],
    ["123", "CH"],
    ["hello", "CH"],
  ])("rejects %s with country %s", async (phone, country) => {
    expect(await setPhone({ ...context, phone, country })).toEqual({ error: "errors.invalidNumber" });
    expectNothingSent();
  });

  test("never replaces a verified number", async () => {
    storedPhone({ phone: "+41790000000", isVerified: true });

    expect(await setPhone({ ...context, phone: "+41791234567" })).toEqual({ error: "errors.alreadyVerified" });
    expectNothingSent();
  });

  // updating to the same number succeeds without an SMS, the user would wait forever
  test("requests a new code when the number is already stored", async () => {
    storedPhone({ phone: "+41791234567", isVerified: false });

    expect(await setPhone({ ...context, phone: "+41 79 123 45 67" })).toEqual({ redirect: `/phone/verify?${params}` });
    expect(zitadel.resendPhoneCode).toHaveBeenCalledWith({ serviceConfig, userId: "user-1" });
    expect(zitadel.updateUser).not.toHaveBeenCalled();
  });

  test("refuses another number during the cooldown", async () => {
    storedPhone({ phone: "+41790000000", isVerified: false });
    lastCodeSent(10_000);

    expect(await setPhone({ ...context, phone: "+41791234567" })).toEqual({ error: "errors.tooManyRequests" });
    expectNothingSent();
  });

  test("continues with the code already sent when the same number is submitted during the cooldown", async () => {
    storedPhone({ phone: "+41791234567", isVerified: false });
    lastCodeSent(10_000);

    expect(await setPhone({ ...context, phone: "+41791234567" })).toEqual({ redirect: `/phone/verify?${params}` });
    expectNothingSent();
  });

  test("reports a failure of the API and starts no cooldown", async () => {
    vi.mocked(zitadel.updateUser).mockRejectedValue(new Error("unavailable"));

    expect(await setPhone({ ...context, phone: "+41791234567" })).toEqual({ error: "errors.couldNotSendCode" });
    expect(updateSessionCookie).not.toHaveBeenCalled();
  });
});

describe("resendPhoneCode", () => {
  test("sends a new code after the cooldown", async () => {
    lastCodeSent(31_000);

    expect(await resendPhoneCode({ sessionId: "session-1" })).toEqual({ retryAfterSeconds: 30 });
    expect(zitadel.resendPhoneCode).toHaveBeenCalledWith({ serviceConfig, userId: "user-1" });
    expect(updateSessionCookie).toHaveBeenCalledTimes(1);
  });

  test("sends nothing during the cooldown", async () => {
    lastCodeSent(10_000);

    expect(await resendPhoneCode({ sessionId: "session-1" })).toEqual({ retryAfterSeconds: 20 });
    expectNothingSent();
  });

  test("reports a failure of the API", async () => {
    vi.mocked(zitadel.resendPhoneCode).mockRejectedValue(new Error("unavailable"));

    expect(await resendPhoneCode({ sessionId: "session-1" })).toEqual({ error: "errors.couldNotSendCode" });
  });
});

describe("verifyPhone", () => {
  test("verifies the phone of the session's user and continues with the OTP SMS setup", async () => {
    expect(await verifyPhone({ ...context, code: "ABC123" })).toEqual({ redirect: `/otp/sms/set?${params}` });
    expect(zitadel.verifyPhone).toHaveBeenCalledWith({ serviceConfig, userId: "user-1", verificationCode: "ABC123" });
  });

  test("reports a wrong code", async () => {
    vi.mocked(zitadel.verifyPhone).mockRejectedValue(new Error("invalid code"));

    expect(await verifyPhone({ ...context, code: "WRONG" })).toEqual({ error: "errors.couldNotVerifyCode" });
  });

  // e.g. after going back in the browser, the code can't be used a second time
  test("continues when the phone is already verified", async () => {
    vi.mocked(zitadel.verifyPhone).mockRejectedValue(new Error("code not found"));
    storedPhone({ phone: "+41791234567", isVerified: true });

    expect(await verifyPhone({ ...context, code: "ABC123" })).toEqual({ redirect: `/otp/sms/set?${params}` });
  });

  test("still reports the wrong code when the phone can't be loaded", async () => {
    vi.mocked(zitadel.verifyPhone).mockRejectedValue(new Error("invalid code"));
    vi.mocked(zitadel.getUserByID).mockRejectedValue(new Error("unavailable"));

    expect(await verifyPhone({ ...context, code: "WRONG" })).toEqual({ error: "errors.couldNotVerifyCode" });
  });
});
