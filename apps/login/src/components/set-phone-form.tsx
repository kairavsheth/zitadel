"use client";

import { setPhone } from "@/lib/actions/phone";
import { handleServerActionResponse } from "@/lib/client-utils";
import { useSettledAction } from "@/lib/settled-action";
import { getComponentRoundness } from "@/lib/theme";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import { clsx } from "clsx";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "./alert";
import { BackButton } from "./back-button";
import { Button, ButtonVariants } from "./button";
import { TextInput } from "./input";
import { Spinner } from "./spinner";
import { Translated } from "./translated";

type Inputs = {
  country: string;
  phone: string;
};

type Props = {
  loginName?: string;
  sessionId: string;
  requestId?: string;
  organization?: string;
  checkAfter: boolean;
  countries: { code: string; name: string; callingCode: string }[];
  defaultCountry?: string;
  defaultPhone?: string;
};

export function SetPhoneForm({
  loginName,
  sessionId,
  requestId,
  organization,
  checkAfter,
  countries,
  defaultCountry,
  defaultPhone,
}: Props) {
  const t = useTranslations("phone");
  const router = useRouter();
  const runAction = useSettledAction();

  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const { register, handleSubmit, formState } = useForm<Inputs>({
    mode: "onChange",
    defaultValues: { country: defaultCountry ?? "", phone: defaultPhone ?? "" },
  });

  async function submit({ country, phone }: Inputs) {
    setError("");
    setLoading(true);

    try {
      const response = await runAction(() =>
        setPhone({ loginName, sessionId, requestId, organization, checkAfter, phone, country: country || undefined }),
      );
      handleServerActionResponse(response, router, setError);
    } catch {
      setError(t("errors.couldNotSendCode"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="w-full" onSubmit={handleSubmit(submit)}>
      <div className="flex flex-col space-y-2">
        <label className="text-12px text-input-light-label dark:text-input-dark-label relative flex flex-col">
          <span className="mb-1 leading-3">{t("set.labels.country")}</span>
          <span className="relative">
            <select
              className={clsx(
                "bg-input-light-background dark:bg-input-dark-background mb-[2px] h-[40px] w-full appearance-none bg-none p-[7px] pr-10 text-base text-black transition-colors duration-300 dark:text-white",
                "border-input-light-border dark:border-input-dark-border focus:border-primary-light-500 focus:dark:border-primary-dark-500 border hover:border-black focus:ring-0 focus:outline-none hover:dark:border-white",
                getComponentRoundness("input"),
              )}
              autoComplete="tel-country-code"
              {...register("country", { deps: ["phone"] })}
              data-testid="country-select"
            >
              <option value="">{t("set.selectCountry")}</option>
              {countries.map(({ code, name, callingCode }) => (
                <option key={code} value={code}>
                  {name} (+{callingCode})
                </option>
              ))}
            </select>
            {/* the arrow of the forms plugin is a data: image, which the Content-Security-Policy blocks */}
            <ChevronDownIcon className="pointer-events-none absolute top-[12px] right-3 h-4 w-4 text-gray-500" />
          </span>
        </label>

        <TextInput
          type="tel"
          autoComplete="tel-national"
          autoFocus
          {...register("phone", {
            required: t("set.required.phone"),
            // a number with its own country prefix needs no country
            validate: (phone, { country }) => !!country || phone.trim().startsWith("+") || t("set.required.country"),
          })}
          label={t("set.labels.phone")}
          error={formState.errors.phone?.message}
          data-testid="phone-text-input"
        />
      </div>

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
