"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useAuth } from "../hooks/useAuth";
import { forgotPasswordFormSchema } from "../validators/auth.validators";

export function ForgotPasswordForm() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current) return;

    setEmailError(null);
    setFormError(null);

    const parsed = forgotPasswordFormSchema.safeParse({ email });
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? "Please enter a valid email");
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const msg = await requestPasswordReset(parsed.data.email);
      // Preserve neutral, non-enumerating backend response.
      setSuccessMessage(msg);
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  if (successMessage) {
    return (
      <div className="space-y-5" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-5 text-center">
          <CheckCircle2 className="h-8 w-8 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Request received
          </h2>
          <p className="text-sm text-slate-700">{successMessage}</p>
        </div>
        <Link
          href="/login"
          className="flex w-full items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="forgot-email" className="block text-sm font-medium text-navy-900">
          Email address
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          disabled={isSubmitting}
          value={email}
          placeholder="you@organization.org"
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError ? "forgot-email-error" : undefined}
          onChange={(e) => setEmail(e.target.value)}
          className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-navy-950 placeholder:text-slate-400 transition focus:outline-none focus:ring-2 disabled:bg-slate-50 ${
            emailError
              ? "border-red-400 focus:border-red-500 focus:ring-red-200"
              : "border-slate-300 focus:border-brand-600 focus:ring-brand-100"
          }`}
        />
        {emailError && (
          <p id="forgot-email-error" role="alert" className="text-xs font-medium text-red-600">
            {emailError}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-65"
      >
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isSubmitting ? "Sending request…" : "Send reset instructions"}</span>
      </button>

      <p className="text-center text-sm text-slate-600">
        Remembered your password?{" "}
        <Link href="/login" className="font-semibold text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
