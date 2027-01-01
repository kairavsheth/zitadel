import { PhoneSetupLayout } from "@/components/phone-setup-layout";
import { VerifyPhoneForm } from "@/components/verify-phone-form";
import { getOTPSMSRetryAfterSeconds } from "@/lib/server/challenges";
import { loadPhoneSetup, phoneSetupParams } from "@/lib/server/phone";
import { getServiceConfig } from "@/lib/server/service-url";
import { getBrandingSettings } from "@/lib/server/zitadel";
import { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("phone");
  return { title: t("verify.title") };
}

export default async function Page(props: { searchParams: Promise<Record<string | number | symbol, string | undefined>> }) {
  const searchParams = await props.searchParams;
  const { loginName, sessionId, requestId, organization } = searchParams;
  const checkAfter = searchParams.checkAfter === "true";

  const { serviceConfig } = getServiceConfig(await headers());

  const branding = await getBrandingSettings({ serviceConfig, organization });
  const setup = await loadPhoneSetup({ serviceConfig, loginName, sessionId, organization });
  const context = { loginName, sessionId: setup.session?.id ?? "", requestId, organization, checkAfter };
  const params = phoneSetupParams(context);

  if (setup.phone?.isVerified) {
    redirect(`/otp/sms/set?${params}`);
  }

  return (
    <PhoneSetupLayout step="verify" branding={branding} setup={setup} searchParams={searchParams}>
      <VerifyPhoneForm
        {...context}
        changeNumberUrl={`/phone/set?${params}`}
        initialRetryAfterSeconds={getOTPSMSRetryAfterSeconds(setup.phoneCodeSentTs)}
      />
    </PhoneSetupLayout>
  );
}
