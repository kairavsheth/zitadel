import { SetPhoneForm } from "@/components/set-phone-form";
import { VerifyPhoneForm } from "@/components/verify-phone-form";
import { getSessionCookieById } from "@/lib/server/cookies";
import { getSetupAuthorizationError } from "@/lib/server/enrollment-guard";
import { loadMostRecentSession, loadSessionById } from "@/lib/server/session";
import { getUserByID } from "@/lib/server/zitadel";
import { render } from "@testing-library/react";
import { headers } from "next/headers";
import { beforeEach, describe, expect, test, vi } from "vitest";
import SetPage from "./set/page";
import VerifyPage from "./verify/page";

vi.mock("@/lib/server/zitadel", () => ({ getBrandingSettings: vi.fn(), getUserByID: vi.fn() }));
vi.mock("@/lib/server/cookies", () => ({ getSessionCookieById: vi.fn() }));
vi.mock("@/lib/server/session", () => ({ loadMostRecentSession: vi.fn(), loadSessionById: vi.fn() }));
vi.mock("@/lib/server/enrollment-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/enrollment-guard")>()),
  getSetupAuthorizationError: vi.fn(),
}));
vi.mock("@/lib/server/service-url", () => ({ getServiceConfig: vi.fn(() => ({ serviceConfig: {} })) }));
vi.mock("@/components/set-phone-form", () => ({ SetPhoneForm: vi.fn(() => null) }));
vi.mock("@/components/verify-phone-form", () => ({ VerifyPhoneForm: vi.fn(() => null) }));
vi.mock("@/components/dynamic-theme", () => ({ DynamicTheme: ({ children }: any) => children }));
vi.mock("@/components/user-avatar", () => ({ UserAvatar: () => null }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en"), getTranslations: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  useRouter: vi.fn(),
}));

const session = { id: "session-1", factors: { user: { id: "user-1", loginName: "user@example.com" } } };
const searchParams = { loginName: "user@example.com", sessionId: "session-1", requestId: "oidc_1", checkAfter: "true" };
const context = { ...searchParams, checkAfter: true };

function storedPhone(phone?: { phone: string; isVerified: boolean }) {
  vi.mocked(getUserByID).mockResolvedValue({ user: { type: { case: "human", value: { phone } } } } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(headers).mockResolvedValue(new Headers({ "accept-language": "de-CH" }) as any);
  vi.mocked(loadSessionById).mockResolvedValue(session as any);
  vi.mocked(getSessionCookieById).mockResolvedValue({ id: "session-1" } as any);
  vi.mocked(getSetupAuthorizationError).mockResolvedValue(null);
  storedPhone();
});

describe.each([
  ["set", SetPage, SetPhoneForm],
  ["verify", VerifyPage, VerifyPhoneForm],
])("phone %s page", (_, Page, Form) => {
  const open = async (params: Record<string, string> = searchParams) =>
    render(await Page({ searchParams: Promise.resolve(params) }));

  test("passes the login context to the form", async () => {
    await open();

    expect(vi.mocked(Form).mock.calls[0][0]).toMatchObject(context);
    expect(loadMostRecentSession).not.toHaveBeenCalled();
  });

  test("skips the step when the phone is already verified", async () => {
    storedPhone({ phone: "+41791234567", isVerified: true });

    await expect(open()).rejects.toThrow(
      "redirect:/otp/sms/set?loginName=user%40example.com&sessionId=session-1&requestId=oidc_1&checkAfter=true",
    );
  });

  test("shows no form and does not load the phone when the setup is not allowed", async () => {
    vi.mocked(getSetupAuthorizationError).mockResolvedValue("This second factor is not allowed");

    const { container } = await open();

    expect(Form).not.toHaveBeenCalled();
    expect(getUserByID).not.toHaveBeenCalled();
    expect(container.textContent).toContain("authenticatorNotAllowed");
  });

  test("offers to restart when the session is gone", async () => {
    vi.mocked(loadSessionById).mockResolvedValue(undefined);

    const { container } = await open();

    expect(Form).not.toHaveBeenCalled();
    expect(container.textContent).toContain("sessionExpired");
    expect(container.querySelector('[data-testid="restart-sign-in"]')).toBeTruthy();
  });
});

describe("phone form defaults", () => {
  const formProps = async () => {
    render(await SetPage({ searchParams: Promise.resolve(searchParams) }));
    return vi.mocked(SetPhoneForm).mock.calls[0][0];
  };

  test("preselects the country of the browser language", async () => {
    storedPhone();
    expect(await formProps()).toMatchObject({ defaultCountry: "CH", defaultPhone: undefined });
  });

  test("prefills a stored number that is not verified yet", async () => {
    storedPhone({ phone: "+4915123456789", isVerified: false });
    expect(await formProps()).toMatchObject({ defaultCountry: "DE", defaultPhone: "15123456789" });
  });
});
