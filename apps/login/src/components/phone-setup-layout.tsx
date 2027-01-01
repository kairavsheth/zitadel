import { Alert } from "@/components/alert";
import { BackButton } from "@/components/back-button";
import { DynamicTheme } from "@/components/dynamic-theme";
import { RestartSignIn } from "@/components/restart-sign-in";
import { Translated } from "@/components/translated";
import { UserAvatar } from "@/components/user-avatar";
import { setupErrorTranslationKey } from "@/lib/server/enrollment-guard";
import { PhoneSetup } from "@/lib/server/phone";
import { BrandingSettings } from "@zitadel/proto/zitadel/settings/v2/branding_settings_pb";
import { ReactNode } from "react";

type Props = {
  step: "set" | "verify";
  branding?: BrandingSettings;
  setup: PhoneSetup;
  searchParams: Record<string | number | symbol, string | undefined>;
  children: ReactNode;
};

/** Frame of the phone setup pages. The children are only shown if the session may set up OTP SMS. */
export function PhoneSetupLayout({ step, branding, setup, searchParams, children }: Props) {
  const { session, setupError } = setup;
  const { loginName, sessionId, organization, requestId } = searchParams;

  return (
    <DynamicTheme branding={branding}>
      <div className="flex flex-col space-y-4">
        <h1>
          <Translated i18nKey={`${step}.title`} namespace="phone" />
        </h1>
        <p className="ztdl-p">
          <Translated i18nKey={`${step}.description`} namespace="phone" />
        </p>

        {!session && (
          <div className="py-4">
            <Alert>
              <Translated i18nKey={loginName || sessionId ? "sessionExpired" : "unknownContext"} namespace="error" />
            </Alert>
            <RestartSignIn loginName={loginName} organization={organization} requestId={requestId} />
          </div>
        )}

        {setupError && (
          <div className="py-4">
            <Alert>
              <Translated i18nKey={setupErrorTranslationKey(setupError)} namespace="error" />
            </Alert>
            <RestartSignIn loginName={loginName} organization={organization} requestId={requestId} />
          </div>
        )}

        {session && (
          <UserAvatar
            loginName={loginName ?? session.factors?.user?.loginName}
            displayName={session.factors?.user?.displayName}
            showDropdown
            searchParams={searchParams}
          />
        )}
      </div>

      <div className="w-full">
        {session && !setupError ? (
          children
        ) : (
          <div className="mt-8 flex w-full flex-row items-center">
            <BackButton />
          </div>
        )}
      </div>
    </DynamicTheme>
  );
}
