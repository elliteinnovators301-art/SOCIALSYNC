"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import type { RegisterResponseData } from "../types/auth.types";
import { useAuth } from "../hooks/useAuth";
import { registerFormSchema } from "../validators/auth.validators";
import { PasswordInput } from "./PasswordInput";
import { PasswordStrengthIndicator } from "./PasswordStrengthIndicator";

type FieldErrors = Partial<
  Record<
    "fullName" | "email" | "phone" | "password" | "confirmPassword" | "acceptTerms",
    string
  >
>;

export function RegisterForm() {
  const { register } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<RegisterResponseData | null>(null);
  const submitLockRef = useRef(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current) return;

    setFieldErrors({});
    setFormError(null);

    const parsed = registerFormSchema.safeParse({
      fullName,
      email,
      phone: phone.trim() ? phone.trim() : undefined,
      password,
      confirmPassword,
      acceptTerms,
    });

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors | undefined;
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      // Strictly send only backend-accepted registration fields (no role assignment).
      const data = await register({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        password: parsed.data.password,
        acceptTerms: parsed.data.acceptTerms,
        ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
      });
      setResult(data);
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  if (result) {
    const emailDelivered = result.emailDelivery?.delivered === true;
    return (
      <div className="space-y-5" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-5 text-center">
          <CheckCircle2 className="h-9 w-9 text-brand-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-navy-950">
            Account created
          </h2>
          <p className="text-sm text-slate-700">
            Welcome, <span className="font-medium">{result.user.fullName}</span>.
            {emailDelivered
              ? " We sent a verification link to your email address. Please verify before signing in."
              : " Your account requires email verification before signing in."}
          </p>
        </div>

        {!emailDelivered && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>
              Outbound email delivery is currently disabled in this environment
              ({result.emailDelivery?.provider || "disabled"}). Contact an
              administrator or use a verification token on the verification page.
            </span>
          </div>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Link
            href={emailDelivered ? "/verify-email" : "/verify-email?delivery=unavailable"}
            className="flex flex-1 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 transition hover:bg-slate-50"
          >
            Verify email
          </Link>
          <Link
            href="/login"
            className="flex flex-1 items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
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

      <div className="space-y-1.5">
        <label htmlFor="register-fullName" className="block text-sm font-medium text-navy-900">
          Full name
        </label>
        <input
          id="register-fullName"
          name="fullName"
          type="text"
          autoComplete="name"
          required
          disabled={isSubmitting}
          value={fullName}
          placeholder="Priya Sharma"
          aria-invalid={Boolean(fieldErrors.fullName)}
          aria-describedby={fieldErrors.fullName ? "register-fullName-error" : undefined}
          onChange={(e) => setFullName(e.target.value)}
          className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-navy-950 placeholder:text-slate-400 transition focus:outline-none focus:ring-2 disabled:bg-slate-50 ${
            fieldErrors.fullName
              ? "border-red-400 focus:border-red-500 focus:ring-red-200"
              : "border-slate-300 focus:border-brand-600 focus:ring-brand-100"
          }`}
        />
        {fieldErrors.fullName && (
          <p id="register-fullName-error" role="alert" className="text-xs font-medium text-red-600">
            {fieldErrors.fullName}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="register-email" className="block text-sm font-medium text-navy-900">
          Email address
        </label>
        <input
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          disabled={isSubmitting}
          value={email}
          placeholder="you@example.org"
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? "register-email-error" : undefined}
          onChange={(e) => setEmail(e.target.value)}
          className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-navy-950 placeholder:text-slate-400 transition focus:outline-none focus:ring-2 disabled:bg-slate-50 ${
            fieldErrors.email
              ? "border-red-400 focus:border-red-500 focus:ring-red-200"
              : "border-slate-300 focus:border-brand-600 focus:ring-brand-100"
          }`}
        />
        {fieldErrors.email && (
          <p id="register-email-error" role="alert" className="text-xs font-medium text-red-600">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="register-phone" className="block text-sm font-medium text-navy-900">
          Phone number <span className="font-normal text-slate-500">(optional)</span>
        </label>
        <input
          id="register-phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          disabled={isSubmitting}
          value={phone}
          placeholder="+91 98765 43210"
          aria-invalid={Boolean(fieldErrors.phone)}
          aria-describedby={fieldErrors.phone ? "register-phone-error" : undefined}
          onChange={(e) => setPhone(e.target.value)}
          className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-navy-950 placeholder:text-slate-400 transition focus:outline-none focus:ring-2 disabled:bg-slate-50 ${
            fieldErrors.phone
              ? "border-red-400 focus:border-red-500 focus:ring-red-200"
              : "border-slate-300 focus:border-brand-600 focus:ring-brand-100"
          }`}
        />
        {fieldErrors.phone && (
          <p id="register-phone-error" role="alert" className="text-xs font-medium text-red-600">
            {fieldErrors.phone}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <PasswordInput
          id="register-password"
          name="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder="Minimum 8 characters"
          error={fieldErrors.password}
          disabled={isSubmitting}
        />
        <PasswordStrengthIndicator password={password} />
      </div>

      <PasswordInput
        id="register-confirmPassword"
        name="confirmPassword"
        label="Confirm password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        autoComplete="new-password"
        placeholder="Re-enter your password"
        error={fieldErrors.confirmPassword}
        disabled={isSubmitting}
      />

      <div className="space-y-1">
        <label className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-600 cursor-pointer">
          <input
            id="register-acceptTerms"
            name="acceptTerms"
            type="checkbox"
            checked={acceptTerms}
            disabled={isSubmitting}
            onChange={(e) => setAcceptTerms(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span>
            I acknowledge that my account will be created with standard platform
            access and agree to responsible use of SOCIALSYNC.
          </span>
        </label>
        {fieldErrors.acceptTerms && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {fieldErrors.acceptTerms}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-65"
      >
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isSubmitting ? "Creating account…" : "Create account"}</span>
      </button>

      <p className="pt-1 text-center text-sm text-slate-600">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-semibold text-brand-700 hover:text-brand-600 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
