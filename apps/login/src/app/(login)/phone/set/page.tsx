import { PhoneSetupLayout } from "@/components/phone-setup-layout";
import { SetPhoneForm } from "@/components/set-phone-form";
import {
  countryFromAcceptLanguage,
  listCountries,
  loadPhoneSetup,
  phoneSetupParams,
  splitPhoneNumber,
} from "@/lib/server/phone";
import { getServiceConfig } from "@/lib/server/service-url";
import { getBrandingSettings } from "@/lib/server/zitadel";
import { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("phone");
  return { title: t("set.title") };
}

export default async function Page(props: { searchParams: Promise<Record<string | number | symbol, string | undefined>> }) {
  const searchParams = await props.searchParams;
  const { loginName, sessionId, requestId, organization } = searchParams;
  const checkAfter = searchParams.checkAfter === "true";

  const _headers = await headers();
  const { serviceConfig } = getServiceConfig(_headers);

  const branding = await getBrandingSettings({ serviceConfig, organization });
  const setup = await loadPhoneSetup({ serviceConfig, loginName, sessionId, organization });
  const context = { loginName, sessionId: setup.session?.id ?? "", requestId, organization, checkAfter };

  if (setup.phone?.isVerified) {
    redirect(`/otp/sms/set?${phoneSetupParams(context)}`);
  }

  const stored = splitPhoneNumber(setup.phone?.phone);

  return (
    <PhoneSetupLayout step="set" branding={branding} setup={setup} searchParams={searchParams}>
      <SetPhoneForm
        {...context}
        countries={listCountries(await getLocale())}
        defaultCountry={stored ? stored.country : countryFromAcceptLanguage(_headers.get("accept-language"))}
        defaultPhone={stored?.number}
      />
    </PhoneSetupLayout>
  );
}
