"use server";

import { getOTPSMSResendCooldownSeconds, getOTPSMSRetryAfterSeconds } from "@/lib/server/challenges";
import { Cookie, getSessionCookieById, updateSessionCookie } from "@/lib/server/cookies";
import { getSetupAuthorizationError } from "@/lib/server/enrollment-guard";
import { createLogger } from "@/lib/server/logger";
import { getHumanPhone, normalizePhoneNumber, PhoneSetupContext, phoneSetupParams } from "@/lib/server/phone";
import { getServiceConfig } from "@/lib/server/service-url";
import { loadSession } from "@/lib/server/session";
import {
  getSecuritySettings,
  ServiceConfig,
  updateUser,
  resendPhoneCode as zitadelResendPhoneCode,
  verifyPhone as zitadelVerifyPhone,
} from "@/lib/server/zitadel";
import { create } from "@zitadel/client";
import { UpdateUserRequestSchema } from "@zitadel/proto/zitadel/user/v2/user_service_pb";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";

const logger = createLogger("phone");

type SessionCommand = PhoneSetupContext & { sessionId: string };

type AuthorizedSession = { serviceConfig: ServiceConfig; cookie: Cookie; userId: string };

/**
 * The user is always the one of the caller's own session, and the session must be allowed to
 * set up OTP SMS: these actions are public endpoints and send text messages.
 */
async function authorize(sessionId: string): Promise<AuthorizedSession | { error: string }> {
  const { serviceConfig } = getServiceConfig(await headers());
  const t = await getTranslations("otp");

  const cookie = await getSessionCookieById({ sessionId });
  const session = cookie && (await loadSession(serviceConfig, cookie));
  const userId = session?.factors?.user?.id;

  if (!cookie || !session || !userId) {
    return { error: t("errors.couldNotGetSession") };
  }

  const setupError = await getSetupAuthorizationError({ serviceConfig, session, userId, method: "otp_sms" });
  if (setupError) {
    return { error: setupError };
  }

  return { serviceConfig, cookie, userId };
}

async function rememberCodeSent(serviceConfig: ServiceConfig, cookie: Cookie) {
  const securitySettings = await getSecuritySettings({ serviceConfig });

  await updateSessionCookie({
    id: cookie.id,
    session: { ...cookie, phoneCodeSentTs: `${Date.now()}` },
    iFrameEnabled: !!securitySettings?.embeddedIframe?.enabled,
  });
}

/**
 * Stores the phone number of the user of the session and sends a verification code to it.
 * A phone number that is already verified is never replaced here.
 */
export async function setPhone(
  command: SessionCommand & { phone: string; country?: string },
): Promise<{ redirect: string } | { error: string }> {
  const t = await getTranslations("phone");

  const authorized = await authorize(command.sessionId);
  if ("error" in authorized) {
    return authorized;
  }
  const { serviceConfig, cookie, userId } = authorized;

  const phone = normalizePhoneNumber(command.phone, command.country);
  if (!phone) {
    return { error: t("errors.invalidNumber") };
  }

  try {
    const current = await getHumanPhone(serviceConfig, userId);
    if (current?.isVerified) {
      return { error: t("errors.alreadyVerified") };
    }

    const unchanged = current?.phone === phone;
    const next = { redirect: `/phone/verify?${phoneSetupParams(command)}` };

    const retryAfterSeconds = getOTPSMSRetryAfterSeconds(cookie.phoneCodeSentTs);
    if (retryAfterSeconds > 0) {
      // the code for this number was sent moments ago and is still valid
      return unchanged ? next : { error: t("errors.tooManyRequests", { seconds: retryAfterSeconds }) };
    }

    if (unchanged) {
      // updating the user with the number it already has succeeds without sending a code
      await zitadelResendPhoneCode({ serviceConfig, userId });
    } else {
      await updateUser({
        serviceConfig,
        request: create(UpdateUserRequestSchema, {
          userId,
          userType: {
            case: "human",
            value: { phone: { phone, verification: { case: "sendCode", value: {} } } },
          },
        }),
      });
    }

    await rememberCodeSent(serviceConfig, cookie);
    return next;
  } catch (error) {
    logger.warn("Could not set phone", { error });
    return { error: t("errors.couldNotSendCode") };
  }
}

/** Sends a new code, unless the last one was sent moments ago. Returns the seconds until the next one may be sent. */
export async function resendPhoneCode(command: {
  sessionId: string;
}): Promise<{ retryAfterSeconds: number } | { error: string }> {
  const t = await getTranslations("phone");

  const authorized = await authorize(command.sessionId);
  if ("error" in authorized) {
    return authorized;
  }
  const { serviceConfig, cookie, userId } = authorized;

  const retryAfterSeconds = getOTPSMSRetryAfterSeconds(cookie.phoneCodeSentTs);
  if (retryAfterSeconds > 0) {
    return { retryAfterSeconds };
  }

  try {
    await zitadelResendPhoneCode({ serviceConfig, userId });
    await rememberCodeSent(serviceConfig, cookie);
    return { retryAfterSeconds: getOTPSMSResendCooldownSeconds() };
  } catch (error) {
    logger.warn("Could not resend phone code", { error });
    return { error: t("errors.couldNotSendCode") };
  }
}

/** Verifies the phone number of the user of the session and continues with the setup of OTP SMS. */
export async function verifyPhone(
  command: SessionCommand & { code: string },
): Promise<{ redirect: string } | { error: string }> {
  const t = await getTranslations("phone");

  const authorized = await authorize(command.sessionId);
  if ("error" in authorized) {
    return authorized;
  }
  const { serviceConfig, userId } = authorized;
  const next = { redirect: `/otp/sms/set?${phoneSetupParams(command)}` };

  try {
    await zitadelVerifyPhone({ serviceConfig, userId, verificationCode: command.code });
  } catch (error) {
    // a code only works once: going back after the verification and submitting it again must not end in an error
    const phone = await getHumanPhone(serviceConfig, userId).catch(() => undefined);
    if (phone?.isVerified) {
      return next;
    }

    logger.warn("Could not verify phone", { error });
    return { error: t("errors.couldNotVerifyCode") };
  }

  return next;
}
