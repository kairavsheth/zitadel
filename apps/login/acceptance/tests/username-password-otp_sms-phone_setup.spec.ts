import { faker } from "@faker-js/faker";
import { test as base, expect } from "@playwright/test";
import dotenv from "dotenv";
import path from "path";
import en from "../../locales/en.json";
import { code } from "./code";
import { emailVerify } from "./email-verify";
import { loginScreenExpect, loginWithPassword } from "./login";
import { changePhone, setPhone, setupSmsOTPFromSink, verifyPhoneFromSink } from "./phone";
import {
  phoneErrorExpect,
  phoneScreenExpect,
  phoneScreenExpectValues,
  phoneVerifyScreenExpect,
  smsSetupScreenExpect,
} from "./phone-screen";
import { registerPasswordScreen, registerUserScreen } from "./register-screen";
import { getCodeFromSink } from "./sink";
import { PasswordUser } from "./user";
import { addOrganizationWithForcedMFA, removeOrganization } from "./zitadel";

// Read from ".env" file.
dotenv.config({ path: path.resolve(__dirname, "../../login/.env.test.local") });

// a Swiss mobile number, in the national format a user types and in the format ZITADEL stores
function swissPhone() {
  const subscriber = faker.string.numeric({ length: 7, allowLeadingZeros: false });
  return { national: `079 ${subscriber}`, digits: `79${subscriber}`, e164: `+4179${subscriber}` };
}

type Fixtures = {
  organization: string;
  phone: ReturnType<typeof swissPhone>;
  user: PasswordUser;
  userWithUnverifiedPhone: PasswordUser;
};

const test = base.extend<Fixtures>({
  // Given multifactor is enforced and OTP SMS is the only second factor allowed on the organization of the user
  // eslint-disable-next-line no-empty-pattern
  organization: async ({}, use) => {
    const organization = await addOrganizationWithForcedMFA(["SECOND_FACTOR_TYPE_OTP_SMS"]);
    await use(organization);
    await removeOrganization(organization);
  },
  // eslint-disable-next-line no-empty-pattern
  phone: async ({}, use) => {
    await use(swissPhone());
  },
  // Given the user has no phone number
  user: async ({ page, organization }, use) => {
    const user = newUser(organization);
    await user.ensure(page);
    await use(user);
    await user.cleanup();
  },
  // Given the user has a phone number that is not verified
  userWithUnverifiedPhone: async ({ page, organization, phone }, use) => {
    const user = newUser(organization, phone.e164);
    await user.ensure(page);
    await use(user);
    await user.cleanup();
  },
});

function newUser(organization: string, phone?: string) {
  return new PasswordUser({
    email: faker.internet.email(),
    isEmailVerified: true,
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
    organization,
    phone,
    isPhoneVerified: false,
    password: "Password1!",
    passwordChangeRequired: false,
  });
}

test("forced OTP SMS setup without phone, add and verify phone", async ({ user, phone, page }) => {
  // User enters username and password
  // User is asked for a phone number instead of seeing a setup page without any choice
  // User enters the number in the national format and selects the country
  // User receives a sms with a verification code and enters it
  // User sets up OTP SMS and enters the one-time password
  // User is redirected to the app (default redirect url)
  await loginWithPassword(page, user.getUsername(), user.getPassword());
  await phoneScreenExpect(page);
  await setPhone(page, phone.national, "CH");
  await phoneVerifyScreenExpect(page);
  // phone numbers must not end up in the browser history or in access logs
  expect(decodeURIComponent(page.url())).not.toContain(phone.digits);
  await verifyPhoneFromSink(page, phone.e164);
  await setupSmsOTPFromSink(page, phone.e164);
  await loginScreenExpect(page, user.getFullName());
});

test("forced OTP SMS setup after registration", async ({ organization, phone, page }) => {
  // Given the user doesn't exist
  // User registers with a password and verifies the email
  // User is asked for a phone number, verifies it and sets up OTP SMS
  // User is redirected to the app (default redirect url)
  const email = faker.internet.email();
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();

  await page.goto(`./register?organization=${organization}`);
  // text typed before the form is hydrated gets lost
  await page.waitForLoadState("networkidle");
  await registerUserScreen(page, firstName, lastName, email);
  await page.getByTestId("submit-button").click();
  await registerPasswordScreen(page, "Password1!", "Password1!");
  await page.getByTestId("submit-button").click();
  await expect(page).toHaveURL(/\/verify\?/);
  await emailVerify(page, await getCodeFromSink(email));

  await phoneScreenExpect(page);
  await setPhone(page, phone.e164);
  await phoneVerifyScreenExpect(page);
  await verifyPhoneFromSink(page, phone.e164);
  await setupSmsOTPFromSink(page, phone.e164);
  await loginScreenExpect(page, `${firstName} ${lastName}`);
});

test("forced OTP SMS setup without phone, invalid number", async ({ user, page }) => {
  // User enters a number that is too short
  // Error message - "Enter a valid phone number." is shown
  await loginWithPassword(page, user.getUsername(), user.getPassword());
  await phoneScreenExpect(page);
  await setPhone(page, "123", "CH");
  await phoneErrorExpect(page, en.phone.errors.invalidNumber);
  await phoneScreenExpect(page);
});

test("forced OTP SMS setup without phone, wrong code", async ({ user, phone, page }) => {
  // User enters a wrong code
  // Error message - "Could not verify the code." is shown
  // User enters the right code and continues with the setup of OTP SMS
  await loginWithPassword(page, user.getUsername(), user.getPassword());
  await phoneScreenExpect(page);
  await setPhone(page, phone.national, "CH");
  await phoneVerifyScreenExpect(page);
  await code(page, "wrongcode");
  await phoneErrorExpect(page, en.phone.errors.couldNotVerifyCode);

  await page.getByTestId("code-text-input").clear();
  await verifyPhoneFromSink(page, phone.e164);
  await smsSetupScreenExpect(page);
});

test("forced OTP SMS setup with unverified phone, prefilled number", async ({ userWithUnverifiedPhone, phone, page }) => {
  // User sees the number that is already stored
  // User submits it unchanged and still receives a sms with a verification code
  // User can't request another code right away
  // User goes back to change the number and sees the entered number
  await loginWithPassword(page, userWithUnverifiedPhone.getUsername(), userWithUnverifiedPhone.getPassword());
  await phoneScreenExpectValues(page, "CH", phone.digits);
  await page.getByTestId("submit-button").click();
  await phoneVerifyScreenExpect(page);
  await expect(page.getByTestId("resend-button")).toBeDisabled();
  await changePhone(page);
  await phoneScreenExpectValues(page, "CH", phone.digits);
  await page.getByTestId("submit-button").click();
  await phoneVerifyScreenExpect(page);
  await verifyPhoneFromSink(page, phone.e164);
  await smsSetupScreenExpect(page);
});

test("forced OTP SMS setup, back after phone verification", async ({ user, phone, page }) => {
  // User verifies the phone number and goes back
  // User enters the same code again
  // User continues with the setup of OTP SMS instead of seeing an error
  await loginWithPassword(page, user.getUsername(), user.getPassword());
  await phoneScreenExpect(page);
  await setPhone(page, phone.national, "CH");
  await phoneVerifyScreenExpect(page);
  const c = await getCodeFromSink(phone.e164);
  await code(page, c);
  await smsSetupScreenExpect(page);
  await page.goBack();
  await phoneVerifyScreenExpect(page);
  await code(page, c);
  await smsSetupScreenExpect(page);
});
