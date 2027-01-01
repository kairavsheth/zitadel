"use client";

import { resendPhoneCode, verifyPhone } from "@/lib/actions/phone";
import { handleServerActionResponse } from "@/lib/client-utils";
import { useSettledAction } from "@/lib/settled-action";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Alert, AlertType } from "./alert";
import { BackButton } from "./back-button";
import { Button, ButtonVariants } from "./button";
import { TextInput } from "./input";
import { Spinner } from "./spinner";
import { TextButton, textLinkClasses } from "./text-button";
import { Translated } from "./translated";

type Inputs = {
  code: string;
};

type Props = {
  loginName?: string;
  sessionId: string;
  requestId?: string;
  organization?: string;
  checkAfter: boolean;
  changeNumberUrl: string;
  initialRetryAfterSeconds: number;
};

export function VerifyPhoneForm({
  loginName,
  sessionId,
  requestId,
  organization,
  checkAfter,
  changeNumberUrl,
  initialRetryAfterSeconds,
}: Props) {
  const t = useTranslations("phone");
  const tOtp = useTranslations("otp");
  const router = useRouter();
  const runAction = useSettledAction();

  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  // seconds until the server sends another code
  const [cooldown, setCooldown] = useState<{ total: number; left: number }>({
    total: initialRetryAfterSeconds,
    left: initialRetryAfterSeconds,
  });

  const { register, handleSubmit, formState } = useForm<Inputs>({ mode: "onChange", defaultValues: { code: "" } });

  const { total } = cooldown;
  useEffect(() => {
    if (total <= 0) {
      return;
    }
    // counts against the clock, timers are throttled in background tabs
    const availableAt = Date.now() + total * 1000;
    const timer = setInterval(() => {
      const left = Math.max(Math.ceil((availableAt - Date.now()) / 1000), 0);
      setCooldown(left > 0 ? { total, left } : { total: 0, left: 0 });
    }, 1000);
    return () => clearInterval(timer);
  }, [total]);

  async function resend() {
    setError("");
    setLoading(true);

    try {
      const response = await resendPhoneCode({ sessionId });
      if ("error" in response) {
        setError(response.error);
      } else {
        setCooldown({ total: response.retryAfterSeconds, left: response.retryAfterSeconds });
      }
    } catch {
      setError(t("errors.couldNotSendCode"));
    } finally {
      setLoading(false);
    }
  }

  async function submit({ code }: Inputs) {
    setError("");
    setLoading(true);

    try {
      const response = await runAction(() =>
        verifyPhone({ loginName, sessionId, requestId, organization, checkAfter, code: code.trim() }),
      );
      handleServerActionResponse(response, router, setError);
    } catch {
      setError(t("errors.couldNotVerifyCode"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="w-full" onSubmit={handleSubmit(submit)}>
      <Alert type={AlertType.INFO}>
        <div className="flex flex-row">
          <span className="mr-auto flex-1 text-left">
            <Translated i18nKey="verify.noCodeReceived" namespace="otp" />
          </span>
          <TextButton
            disabled={loading || cooldown.left > 0}
            inline
            className="ml-4"
            onClick={resend}
            data-testid="resend-button"
          >
            {cooldown.left > 0 ? (
              <Translated i18nKey="verify.resendCodeIn" namespace="otp" data={{ seconds: cooldown.left }} />
            ) : (
              <Translated i18nKey="verify.resendCode" namespace="otp" />
            )}
          </TextButton>
        </div>
      </Alert>

      <div className="mt-4">
        <TextInput
          type="text"
          autoComplete="one-time-code"
          autoFocus
          {...register("code", { required: tOtp("verify.required.code") })}
          label={tOtp("verify.labels.code")}
          data-testid="code-text-input"
        />
      </div>

      <Link href={changeNumberUrl} className={textLinkClasses} data-testid="change-number-link">
        <Translated i18nKey="verify.changeNumber" namespace="phone" />
      </Link>

      {error && (
        <div className="py-4" data-testid="error">
          <Alert>{error}</Alert>
        </div>
      )}

      <div className="mt-8 flex w-full flex-row items-center">
        <BackButton />
        <span className="flex-grow"></span>
        <Button
          type="submit"
          className="self-end"
          variant={ButtonVariants.Primary}
          disabled={loading || !formState.isValid}
          data-testid="submit-button"
        >
          {loading && <Spinner className="mr-2 h-5 w-5" />}
          <Translated i18nKey="verify.submit" namespace="otp" />
        </Button>
      </div>
    </form>
  );
}
