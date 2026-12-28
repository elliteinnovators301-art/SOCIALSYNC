"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useAuth } from "../hooks/useAuth";
import {
  forgotPasswordFormSchema,
  tokenSchema,
} from "../validators/auth.validators";

type VerifyState = "idle" | "verifying" | "success" | "error";

export function VerifyEmailStatus() {
  const { verifyEmail, resendVerification } = useAuth();
  const searchParams = useSearchParams();
  const urlToken = (searchParams.get("token") ?? "").trim();
  const deliveryHint = searchParams.get("delivery");

  const [state, setState] = useState<VerifyState>(urlToken ? "verifying" : "idle");
  const [message, setMessage] = useState<string>("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!urlToken || startedRef.current) return;
    startedRef.current = true;

    const parsed = tokenSchema.safeParse(urlToken);
    if (!parsed.success) {
      setState("error");
      setMessage("This verification link is invalid or malformed.");
      return;
    }

    let cancelled = false;
    verifyEmail(parsed.data)
      .then((msg) => {
        if (!cancelled) {
          setState("success");
          setMessage(msg);
          // Scrub token from address bar to prevent accidental leakage/copying.
          if (typeof window !== "undefined") {
            window.history.replaceState(null, "", "/verify-email");
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setState("error");
          setMessage(mapErrorToUserMessage(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [urlToken, verifyEmail]);

  async function handleResend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResendError(null);
    setResendStatus(null);

    const parsed = forgotPasswordFormSchema.safeParse({ email: resendEmail });
    if (!parsed.success) {
      setResendError(parsed.error.issues[0]?.message ?? "Please enter a valid email");
      return;
    }

    setIsResending(true);
    try {
      const msg = await resendVerification(parsed.data.email);
      setResendStatus(msg);
    } catch (err) {
      setResendError(mapErrorToUserMessage(err));
    } finally {
      setIsResending(false);
    }
  }

  return (
    <div className="space-y-6">
      {state === "verifying" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center"
        >
          <Loader2 className="h-8 w-8 animate-spin text-brand-600" aria-hidden="true" />
          <p className="text-sm font-medium text-navy-900">
            Verifying your email address…
          </p>
        </div>
      )}

      {state === "success" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-6 text-center"
        >
          <CheckCircle2 className="h-9 w-9 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Email verified
          </h2>
          <p className="text-sm text-slate-700">{message}</p>
          <Link
            href="/login"
            className="mt-2 inline-flex w-full items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            Continue to sign in
          </Link>
        </div>
      )}

      {state === "error" && (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-6 text-center"
        >
          <AlertCircle className="h-9 w-9 text-red-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Verification failed
          </h2>
          <p className="text-sm text-red-800">{message}</p>
        </div>
      )}

      {state === "idle" && deliveryHint === "unavailable" && (
        <div
          role="alert"
          className="flex flex-col items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center"
        >
          <AlertCircle className="h-8 w-8 text-amber-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Verification email was not delivered
          </h2>
          <p className="text-sm text-amber-900">
            Email delivery is currently unavailable or disabled in this
            environment. Once outbound email is configured, request a new
            verification message below.
          </p>
        </div>
      )}

      {state === "idle" && deliveryHint !== "unavailable" && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
          <MailCheck className="h-8 w-8 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-navy-950">
            Verify your email address
          </h2>
          <p className="text-sm text-slate-600">
            If a verification email was delivered to your inbox, open the link
            inside it. Otherwise, request a new verification message below.
          </p>
        </div>
      )}

      {state !== "success" && (
        <form onSubmit={handleResend} noValidate className="space-y-3 border-t border-slate-200 pt-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Resend verification email
          </p>
          {resendStatus && (
            <p role="status" className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">
              {resendStatus}
            </p>
          )}
          {resendError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {resendError}
            </p>
          )}
          <div className="flex gap-2">
            <label htmlFor="resend-email" className="sr-only">
              Email address
            </label>
            <input
              id="resend-email"
              name="email"
              type="email"
              autoComplete="email"
              value={resendEmail}
              disabled={isResending}
              onChange={(e) => setResendEmail(e.target.value)}
              placeholder="you@organization.org"
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            <button
              type="submit"
              disabled={isResending}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-navy-800 disabled:opacity-60"
            >
              {isResending ? "Sending…" : "Resend"}
            </button>
          </div>
          <p className="pt-2 text-center text-sm text-slate-600">
            <Link href="/login" className="font-semibold text-brand-700 hover:underline">
              Back to sign in
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
