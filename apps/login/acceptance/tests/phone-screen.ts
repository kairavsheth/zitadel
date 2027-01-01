import { expect, Page } from "@playwright/test";
import en from "../../locales/en.json";

const countrySelect = "country-select";
const phoneTextInput = "phone-text-input";

export async function phoneScreen(page: Page, phone: string, country?: string) {
  if (country !== undefined) {
    await page.getByTestId(countrySelect).selectOption(country);
  }
  await page.getByTestId(phoneTextInput).fill(phone);
}

export async function phoneScreenExpect(page: Page) {
  await expect(page).toHaveURL(/\/phone\/set\?/);
  await expect(page.getByRole("heading")).toHaveText(en.phone.set.title);
}

export async function phoneScreenExpectValues(page: Page, country: string, phone: string) {
  await phoneScreenExpect(page);
  await expect(page.getByTestId(countrySelect)).toHaveValue(country);
  await expect(page.getByTestId(phoneTextInput)).toHaveValue(phone);
}

export async function phoneVerifyScreenExpect(page: Page) {
  await expect(page).toHaveURL(/\/phone\/verify\?/);
  await expect(page.getByRole("heading")).toHaveText(en.phone.verify.title);
}

export async function phoneErrorExpect(page: Page, error: string) {
  await expect(page.getByTestId("error").locator("div")).toContainText(error);
}

export async function smsSetupScreenExpect(page: Page) {
  await expect(page).toHaveURL(/\/otp\/sms\/set\?/);
}
