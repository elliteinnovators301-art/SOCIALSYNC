"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useAuth } from "../hooks/useAuth";
import { resetPasswordFormSchema } from "../validators/auth.validators";
import { PasswordInput } from "./PasswordInput";
import { PasswordStrengthIndicator } from "./PasswordStrengthIndicator";

export function ResetPasswordForm() {
  const { resetPassword } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialToken = (searchParams.get("token") ?? "").trim();

  const [token] = useState(initialToken);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  if (!token) {
    return (
      <div className="space-y-5" role="alert">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-center">
          <AlertCircle className="h-8 w-8 text-red-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Reset link is incomplete
          </h2>
          <p className="text-sm text-red-800">
            The password reset token is missing from this link. Please request a
            new password reset email.
          </p>
        </div>
        <Link
          href="/forgot-password"
          className="flex w-full items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
        >
          Request new reset link
        </Link>
      </div>
    );
  }

  if (successMessage) {
    return (
      <div className="space-y-5" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-5 text-center">
          <CheckCircle2 className="h-8 w-8 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Password updated
          </h2>
          <p className="text-sm text-slate-700">{successMessage}</p>
        </div>
        <Link
          href="/login"
          className="flex w-full items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
        >
          Continue to sign in
        </Link>
      </div>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current) return;

    setFieldErrors({});
    setFormError(null);

    const parsed = resetPasswordFormSchema.safeParse({
      token,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      const nextErrors: { newPassword?: string; confirmPassword?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "token") {
          setFormError("This reset link is invalid or malformed. Please request a new one.");
          return;
        }
        if (key === "newPassword" && !nextErrors.newPassword) {
          nextErrors.newPassword = issue.message;
        }
        if (key === "confirmPassword" && !nextErrors.confirmPassword) {
          nextErrors.confirmPassword = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const msg = await resetPassword({
        token: parsed.data.token,
        newPassword: parsed.data.newPassword,
      });
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage(msg);
      // Clear token from URL without logging or persisting it.
      router.replace("/login");
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="space-y-2">
        <PasswordInput
          id="reset-newPassword"
          name="newPassword"
          label="New password"
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
          placeholder="Minimum 8 characters"
          error={fieldErrors.newPassword}
          disabled={isSubmitting}
        />
        <PasswordStrengthIndicator password={newPassword} />
      </div>

      <PasswordInput
        id="reset-confirmPassword"
        name="confirmPassword"
        label="Confirm new password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        autoComplete="new-password"
        placeholder="Re-enter your new password"
        error={fieldErrors.confirmPassword}
        disabled={isSubmitting}
      />

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-65"
      >
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isSubmitting ? "Updating password…" : "Reset password"}</span>
      </button>

      <p className="pt-1 text-center text-sm text-slate-600">
        Need a fresh link?{" "}
        <Link href="/forgot-password" className="font-semibold text-brand-700 hover:underline">
          Request reset
        </Link>
      </p>
    </form>
  );
}
