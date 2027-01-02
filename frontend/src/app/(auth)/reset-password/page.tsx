import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitFrame } from "@/components/public/AuthAndGallery";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { ResetPasswordForm } from "@/features/auth/components/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Reset Password",
};

export default function ResetPasswordPage() {
  return (
    <AuthSplitFrame
      imageSrc="/images/auth/recovery-support.jpg"
      imageAlt="Illustrative calm photograph representing secure password reset"
      headline="Secure Your Account Access."
      supportingText="Updating your password automatically revokes older sessions across all devices to keep your account protected."
    >
      <Suspense fallback={<AuthLoadingState label="Loading password reset…" />}>
        <div className="space-y-6">
          <header className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink-900">
              Set a new password
            </h1>
            <p className="text-sm text-ink-500">
              Choose a strong password for your SOCIALSYNC account. Existing
              sessions will be revoked automatically.
            </p>
          </header>
          <ResetPasswordForm />
        </div>
      </Suspense>
    </AuthSplitFrame>
  );
}
