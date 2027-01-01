import { resendPhoneCode, setPhone, verifyPhone } from "@/lib/actions/phone";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SetPhoneForm } from "./set-phone-form";
import { VerifyPhoneForm } from "./verify-phone-form";

const push = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, back: vi.fn() }) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, data?: { seconds: number }) => (data ? `${key} ${data.seconds}` : key),
}));
vi.mock("@/lib/actions/phone", () => ({ resendPhoneCode: vi.fn(), setPhone: vi.fn(), verifyPhone: vi.fn() }));

const context = { loginName: "user", sessionId: "session-1", requestId: "oidc_1", organization: "org-1", checkAfter: true };
const countries = [
  { code: "DE", name: "Germany", callingCode: "49" },
  { code: "CH", name: "Switzerland", callingCode: "41" },
];

const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const submitButton = () => screen.getByTestId("submit-button") as HTMLButtonElement;

async function submit() {
  await waitFor(() => expect(submitButton().disabled).toBe(false));
  fireEvent.click(submitButton());
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SetPhoneForm", () => {
  test("submits the number with the selected country and follows the redirect", async () => {
    vi.mocked(setPhone).mockResolvedValue({ redirect: "/phone/verify?sessionId=session-1" });
    render(<SetPhoneForm {...context} countries={countries} />);

    type("country-select", "CH");
    type("phone-text-input", "079 123 45 67");
    await submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/phone/verify?sessionId=session-1"));
    expect(setPhone).toHaveBeenCalledWith({ ...context, phone: "079 123 45 67", country: "CH" });
  });

  test("needs a country unless the number starts with +", async () => {
    render(<SetPhoneForm {...context} countries={countries} />);

    type("phone-text-input", "0791234567");
    expect(await screen.findByText("set.required.country")).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    type("phone-text-input", "+41791234567");
    await waitFor(() => expect(submitButton().disabled).toBe(false));
  });

  test("accepts the number once a country is selected", async () => {
    render(<SetPhoneForm {...context} countries={countries} />);

    type("phone-text-input", "0791234567");
    await screen.findByText("set.required.country");
    type("country-select", "CH");

    await waitFor(() => expect(submitButton().disabled).toBe(false));
  });

  test("can be submitted with the prefilled values", async () => {
    vi.mocked(setPhone).mockResolvedValue({ error: "errors.invalidNumber" });
    render(<SetPhoneForm {...context} countries={countries} defaultCountry="DE" defaultPhone="15123456789" />);

    await submit();

    expect(await screen.findByText("errors.invalidNumber")).toBeTruthy();
    expect(setPhone).toHaveBeenCalledWith({ ...context, phone: "15123456789", country: "DE" });
    expect(push).not.toHaveBeenCalled();
  });
});

describe("VerifyPhoneForm", () => {
  const form = (initialRetryAfterSeconds = 0) => (
    <VerifyPhoneForm
      {...context}
      changeNumberUrl="/phone/set?sessionId=session-1"
      initialRetryAfterSeconds={initialRetryAfterSeconds}
    />
  );

  test("submits the code and follows the redirect", async () => {
    vi.mocked(verifyPhone).mockResolvedValue({ redirect: "/otp/sms/set?sessionId=session-1" });
    render(form());

    type("code-text-input", " ABC123 ");
    await submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/otp/sms/set?sessionId=session-1"));
    expect(verifyPhone).toHaveBeenCalledWith({ ...context, code: "ABC123" });
  });

  test("shows the error for a wrong code", async () => {
    vi.mocked(verifyPhone).mockResolvedValue({ error: "errors.couldNotVerifyCode" });
    render(form());

    type("code-text-input", "WRONG");
    await submit();

    expect(await screen.findByText("errors.couldNotVerifyCode")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  test("links back to change the number", () => {
    render(form());
    expect(screen.getByTestId("change-number-link").getAttribute("href")).toBe("/phone/set?sessionId=session-1");
  });

  test("counts down before and after a new code is requested", async () => {
    vi.useFakeTimers();
    vi.mocked(resendPhoneCode).mockResolvedValue({ retryAfterSeconds: 2 });
    render(form(2));
    const resend = screen.getByTestId("resend-button") as HTMLButtonElement;

    expect(resend.disabled).toBe(true);
    expect(resend.textContent).toBe("verify.resendCodeIn 2");
    act(() => void vi.advanceTimersByTime(1000));
    expect(resend.textContent).toBe("verify.resendCodeIn 1");
    act(() => void vi.advanceTimersByTime(1000));
    expect(resend.disabled).toBe(false);

    await act(async () => void fireEvent.click(resend));
    expect(resendPhoneCode).toHaveBeenCalledWith({ sessionId: "session-1" });
    expect(resend.textContent).toBe("verify.resendCodeIn 2");
  });
});
