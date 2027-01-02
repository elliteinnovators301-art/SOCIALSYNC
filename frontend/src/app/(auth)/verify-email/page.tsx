import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitFrame } from "@/components/public/AuthAndGallery";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { VerifyEmailStatus } from "@/features/auth/components/VerifyEmailStatus";

export const metadata: Metadata = {
  title: "Verify Email",
};

export default function VerifyEmailPage() {
  return (
    <AuthSplitFrame
      imageSrc="/images/auth/recovery-support.jpg"
      imageAlt="Illustrative calm photograph representing trusted account verification support"
      headline="Verify Your Identity Securely."
      supportingText="Email verification ensures every campaign supporter, volunteer, and NGO member operates with a confirmed identity."
    >
      <Suspense fallback={<AuthLoadingState label="Preparing verification…" />}>
        <div className="space-y-6">
          <header className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink-900">
              Email verification
            </h1>
            <p className="text-sm text-ink-500">
              Confirm your email address to activate sign-in for your account.
            </p>
          </header>
          <VerifyEmailStatus />
        </div>
      </Suspense>
    </AuthSplitFrame>
  );
}
