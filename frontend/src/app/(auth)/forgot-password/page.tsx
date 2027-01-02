import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitFrame } from "@/components/public/AuthAndGallery";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { ForgotPasswordForm } from "@/features/auth/components/ForgotPasswordForm";
import { GuestOnlyGuard } from "@/features/auth/components/GuestOnlyGuard";

export const metadata: Metadata = {
  title: "Forgot Password",
};

export default function ForgotPasswordPage() {
  return (
    <AuthSplitFrame
      imageSrc="/images/auth/recovery-support.jpg"
      imageAlt="Illustrative calm photograph representing account recovery support"
      headline="Here When You Need a Fresh Start."
      supportingText="We protect your account with expiring single-use reset links while keeping your NGO memberships and history intact."
    >
      <Suspense fallback={<AuthLoadingState />}>
        <GuestOnlyGuard>
          <div className="space-y-6">
            <header className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-ink-900">
                Forgot your password?
              </h1>
              <p className="text-sm text-ink-500">
                Enter your email address and we will queue reset instructions if
                an eligible account exists.
              </p>
            </header>
            <ForgotPasswordForm />
          </div>
        </GuestOnlyGuard>
      </Suspense>
    </AuthSplitFrame>
  );
}
