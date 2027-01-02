import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthSplitFrame } from "@/components/public/AuthAndGallery";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { GuestOnlyGuard } from "@/features/auth/components/GuestOnlyGuard";
import { RegisterForm } from "@/features/auth/components/RegisterForm";

export const metadata: Metadata = {
  title: "Create Account",
};

export default function RegisterPage() {
  return (
    <AuthSplitFrame
      imageSrc="/images/auth/register-volunteers.jpg"
      imageAlt="Illustrative photograph of smiling community volunteers organizing relief materials"
      headline="Be Part of Something Bigger."
      supportingText="Create your account to explore verified NGOs, join volunteer drives, and participate in transparent sandbox impact workflows."
    >
      <Suspense fallback={<AuthLoadingState />}>
        <GuestOnlyGuard>
          <div className="space-y-6">
            <header className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-ink-900">
                Create your account
              </h1>
              <p className="text-sm text-ink-500">
                New accounts start with standard platform access. You can create
                or join NGO and volunteer workflows after verifying your email.
              </p>
            </header>
            <RegisterForm />
          </div>
        </GuestOnlyGuard>
      </Suspense>
    </AuthSplitFrame>
  );
}
