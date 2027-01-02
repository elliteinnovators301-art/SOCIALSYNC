import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitFrame } from "@/components/public/AuthAndGallery";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { GuestOnlyGuard } from "@/features/auth/components/GuestOnlyGuard";
import { LoginForm } from "@/features/auth/components/LoginForm";

export const metadata: Metadata = {
  title: "Sign In",
};

export default function LoginPage() {
  return (
    <AuthSplitFrame
      imageSrc="/images/auth/login-community.jpg"
      imageAlt="Illustrative photograph of community members supporting each other in neighborhood work"
      headline="Every Action Creates an Impact."
      supportingText="Sign in to track verified campaigns, coordinate volunteer shifts, and stay connected with accountable community initiatives."
    >
      <Suspense fallback={<AuthLoadingState />}>
        <GuestOnlyGuard>
          <div className="space-y-6">
            <header className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-ink-900">
                Welcome back
              </h1>
              <p className="text-sm text-ink-500">
                Sign in with your SOCIALSYNC account to continue.
              </p>
            </header>
            <LoginForm />
          </div>
        </GuestOnlyGuard>
      </Suspense>
    </AuthSplitFrame>
  );
}
