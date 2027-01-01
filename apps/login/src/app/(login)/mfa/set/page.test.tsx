import { getSessionCookieById } from "@/lib/server/cookies";
import * as zitadel from "@/lib/server/zitadel";
import { timestampFromDate } from "@zitadel/client";
import { SecondFactorType } from "@zitadel/proto/zitadel/settings/v2/login_settings_pb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import Page from "./page";

vi.mock("@/lib/server/zitadel", () => ({
  getBrandingSettings: vi.fn(),
  getLoginSettings: vi.fn(),
  getSession: vi.fn(),
  getUserByID: vi.fn(),
  listAuthenticationMethodTypes: vi.fn(),
}));
vi.mock("@/lib/server/cookies", () => ({ getSessionCookieById: vi.fn() }));
vi.mock("@/lib/server/service-url", () => ({ getServiceConfig: vi.fn(() => ({ serviceConfig: {} })) }));
vi.mock("@/lib/actions/session", () => ({ skipMFAAndContinueWithNextUrl: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(() => new Headers()) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  useRouter: vi.fn(),
}));

const { OTP, OTP_EMAIL, OTP_SMS } = SecondFactorType;

function setup(secondFactors: SecondFactorType[], verified: { email?: boolean; phone?: boolean } = {}) {
  vi.mocked(zitadel.getLoginSettings).mockResolvedValue({ secondFactors } as any);
  vi.mocked(zitadel.getUserByID).mockResolvedValue({
    user: {
      type: {
        case: "human",
        value: { email: { isVerified: !!verified.email }, phone: { isVerified: !!verified.phone } },
      },
    },
  } as any);
}

function open(searchParams: Record<string, string> = {}) {
  return Page({
    searchParams: Promise.resolve({
      loginName: "user@example.com",
      sessionId: "session-1",
      requestId: "oidc_1",
      force: "true",
      checkAfter: "true",
      ...searchParams,
    }),
  });
}

describe("mfa set page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSessionCookieById).mockResolvedValue({ id: "session-1", token: "token" } as any);
    vi.mocked(zitadel.listAuthenticationMethodTypes).mockResolvedValue({ authMethodTypes: [] } as any);
    vi.mocked(zitadel.getSession).mockResolvedValue({
      session: {
        id: "session-1",
        factors: {
          user: { id: "user-1", loginName: "user@example.com", organizationId: "org-1" },
          password: { verifiedAt: timestampFromDate(new Date()) },
        },
      },
    } as any);
  });

  test("continues with the phone setup when OTP SMS is the only factor and no phone is verified", async () => {
    setup([OTP_SMS], { email: true });

    await expect(open()).rejects.toThrow(
      "redirect:/phone/set?loginName=user%40example.com&sessionId=session-1&requestId=oidc_1&organization=org-1&checkAfter=true",
    );
  });

  test("still verifies the email first when OTP email is allowed too", async () => {
    setup([OTP_SMS, OTP_EMAIL]);

    await expect(open()).rejects.toThrow("redirect:/verify?");
  });

  test.each([
    ["another factor can be set up", [OTP, OTP_SMS], {}, {}],
    ["the email can be used", [OTP_EMAIL, OTP_SMS], { email: true }, {}],
    ["the phone is verified", [OTP_SMS], { phone: true }, {}],
    ["OTP SMS is not allowed", [], {}, {}],
    ["the setup is not forced", [OTP_SMS], {}, { force: "false" }],
  ])("shows the choices when %s", async (_, factors, verified, searchParams) => {
    setup(factors, verified);

    await expect(open(searchParams as Record<string, string>)).resolves.toBeTruthy();
  });

  test("does not continue with a session without a verified primary factor", async () => {
    setup([OTP_SMS]);
    vi.mocked(zitadel.getSession).mockResolvedValue({
      session: { id: "session-1", factors: { user: { id: "user-1", loginName: "user@example.com" } } },
    } as any);

    await expect(open()).resolves.toBeTruthy();
  });
});
