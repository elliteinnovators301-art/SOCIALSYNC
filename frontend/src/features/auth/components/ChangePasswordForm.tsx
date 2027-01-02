"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useAuth } from "../hooks/useAuth";
import { changePasswordFormSchema } from "../validators/auth.validators";
import { PasswordInput } from "./PasswordInput";
import { PasswordStrengthIndicator } from "./PasswordStrengthIndicator";

export function ChangePasswordForm() {
  const { changePassword } = useAuth();
  const router = useRouter();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [fieldErrors, setFieldErrors] = useState<{
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current || !changePassword) return;

    setFieldErrors({});
    setFormError(null);
    setSuccessMessage(null);

    const parsed = changePasswordFormSchema.safeParse({
      currentPassword,
      newPassword,
      confirmPassword,
    });

    if (!parsed.success) {
      const nextErrors: {
        currentPassword?: string;
        newPassword?: string;
        confirmPassword?: string;
      } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "currentPassword" && !nextErrors.currentPassword) {
          nextErrors.currentPassword = issue.message;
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
      const message = await changePassword({
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
      });
      setSuccessMessage(message);
      router.replace("/login");
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      // Clear password inputs after completion (success or failure).
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 border-t border-surface-line pt-5">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-tealbrand-700" aria-hidden="true" />
        <h3 className="text-sm font-bold text-ink-900">Change Password</h3>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2.5 text-sm text-forest-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <PasswordInput
        id="change-currentPassword"
        name="currentPassword"
        label="Current password"
        value={currentPassword}
        onChange={setCurrentPassword}
        autoComplete="current-password"
        placeholder="Enter your current password"
        error={fieldErrors.currentPassword}
        disabled={isSubmitting}
      />

      <div className="space-y-2">
        <PasswordInput
          id="change-newPassword"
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
        id="change-confirmPassword"
        name="confirmPassword"
        label="Confirm new password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        autoComplete="new-password"
        placeholder="Re-enter your new password"
        error={fieldErrors.confirmPassword}
        disabled={isSubmitting}
      />

      <p className="text-[11px] text-ink-400">
        Changing your password revokes all active sessions across devices and
        requires signing in again.
      </p>

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-tealbrand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-tealbrand-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isSubmitting ? "Updating password…" : "Update Password"}</span>
      </button>
    </form>
  );
}
