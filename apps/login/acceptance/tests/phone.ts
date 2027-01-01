import { expect, Page } from "@playwright/test";
import { code } from "./code";
import { phoneScreen, smsSetupScreenExpect } from "./phone-screen";
import { getCodeFromSink, getOtpFromSink } from "./sink";

export async function setPhone(page: Page, phone: string, country?: string) {
  await phoneScreen(page, phone, country);
  await page.getByTestId("submit-button").click();
}

export async function changePhone(page: Page) {
  await page.getByTestId("change-number-link").click();
}

export async function verifyPhoneFromSink(page: Page, phone: string) {
  await code(page, await getCodeFromSink(phone));
}

/** Confirms OTP SMS as second factor and enters the one-time password sent for it. */
export async function setupSmsOTPFromSink(page: Page, phone: string) {
  await smsSetupScreenExpect(page);
  await page.getByTestId("add-button").click();
  await expect(page).toHaveURL(/\/otp\/sms\?/);

  // the sink only keeps the last message per number, which is the phone verification until the OTP arrives
  let otp = "";
  await expect(async () => {
    otp = await getOtpFromSink(phone);
  }).toPass({ timeout: 10_000 });
  await code(page, otp);
}
