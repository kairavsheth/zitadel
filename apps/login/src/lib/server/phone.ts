import "server-only";

import { getSessionCookieById } from "@/lib/server/cookies";
import { getSetupAuthorizationError } from "@/lib/server/enrollment-guard";
import { loadMostRecentSession, loadSessionById } from "@/lib/server/session";
import { getUserByID, ServiceConfig } from "@/lib/server/zitadel";
import { Session } from "@zitadel/proto/zitadel/session/v2/session_pb";
import { HumanPhone } from "@zitadel/proto/zitadel/user/v2/phone_pb";
import {
  CountryCode,
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from "libphonenumber-js";

export type Country = { code: string; name: string; callingCode: string };

export type PhoneSetupContext = {
  loginName?: string;
  sessionId?: string;
  requestId?: string;
  organization?: string;
  checkAfter?: boolean;
};

/** The search params that carry the login through the phone setup. Never contains the phone number. */
export function phoneSetupParams({ loginName, sessionId, requestId, organization, checkAfter }: PhoneSetupContext) {
  const params = new URLSearchParams();

  if (loginName) {
    params.set("loginName", loginName);
  }
  if (sessionId) {
    params.set("sessionId", sessionId);
  }
  if (requestId) {
    params.set("requestId", requestId);
  }
  if (organization) {
    params.set("organization", organization);
  }
  if (checkAfter) {
    params.set("checkAfter", "true");
  }

  return params;
}

/** All countries with their calling code, sorted by their name in the given language. */
export function listCountries(locale: string): Country[] {
  const names = new Intl.DisplayNames([locale], { type: "region" });

  return getCountries()
    .map((code) => ({ code, name: names.of(code) ?? code, callingCode: getCountryCallingCode(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** The first country named in an Accept-Language header ("de-CH, en;q=0.8"), if there is one. */
export function countryFromAcceptLanguage(header: string | null): string | undefined {
  for (const entry of (header ?? "").split(",")) {
    try {
      const region = new Intl.Locale(entry.split(";")[0].trim()).region;
      if (region && isSupportedCountry(region)) {
        return region;
      }
    } catch {
      // "*" or a malformed tag
    }
  }
  return undefined;
}

/** Splits a stored number for the form. */
export function splitPhoneNumber(phone: string | undefined): { country?: string; number: string } | undefined {
  const parsed = phone ? parsePhoneNumberFromString(phone) : undefined;
  if (!parsed) {
    return undefined;
  }
  // some calling codes belong to no single country, the number is then shown with its prefix
  return parsed.country ? { country: parsed.country, number: parsed.nationalNumber } : { number: parsed.number };
}

/**
 * Converts the input to E.164, the format ZITADEL stores. A number without a leading "+" is only
 * accepted together with a country: ZITADEL itself would read it as a Swiss number.
 */
export function normalizePhoneNumber(phone: string, country?: string): string | undefined {
  const defaultCountry = country && isSupportedCountry(country) ? (country as CountryCode) : undefined;
  const parsed = parsePhoneNumberFromString(phone, defaultCountry);

  // only the length is checked: number ranges change and an outdated list would lock users out
  return parsed?.isPossible() ? parsed.number : undefined;
}

export async function getHumanPhone(serviceConfig: ServiceConfig, userId: string): Promise<HumanPhone | undefined> {
  const { user } = await getUserByID({ serviceConfig, userId });
  return user?.type.case === "human" ? user.type.value.phone : undefined;
}

export type PhoneSetup = {
  session?: Session;
  /** an error of `getSetupAuthorizationError`, the phone is not loaded then */
  setupError?: string;
  phone?: HumanPhone;
  phoneCodeSentTs?: string;
};

/** Loads what the phone setup pages need, and whether the session may set up OTP SMS at all. */
export async function loadPhoneSetup({
  serviceConfig,
  loginName,
  sessionId,
  organization,
}: { serviceConfig: ServiceConfig } & Pick<
  PhoneSetupContext,
  "loginName" | "sessionId" | "organization"
>): Promise<PhoneSetup> {
  // act on the session the flow was started with, and only fall back to the most recent one without it
  const session = sessionId
    ? await loadSessionById(serviceConfig, sessionId, organization)
    : await loadMostRecentSession({ serviceConfig, sessionParams: { loginName, organization } });
  const userId = session?.factors?.user?.id;

  if (!session || !userId) {
    return {};
  }

  const setupError = await getSetupAuthorizationError({ serviceConfig, session, userId, method: "otp_sms" });
  if (setupError) {
    return { session, setupError };
  }

  const [phone, cookie] = await Promise.all([
    getHumanPhone(serviceConfig, userId),
    getSessionCookieById({ sessionId: session.id }),
  ]);

  return { session, phone, phoneCodeSentTs: cookie?.phoneCodeSentTs };
}
