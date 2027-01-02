"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Pencil, X } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useAuth } from "../hooks/useAuth";
import type { SafeUserDto, UpdateProfilePayload } from "../types/auth.types";
import { profileFormSchema } from "../validators/auth.validators";

export interface ProfileEditFormProps {
  user: SafeUserDto;
  onUpdated?: (updated: SafeUserDto) => void;
  onCancel?: () => void;
}

export function ProfileEditForm({
  user,
  onUpdated,
  onCancel,
}: ProfileEditFormProps) {
  const { updateProfile } = useAuth();
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? "");
  const [city, setCity] = useState(user.location?.city ?? "");
  const [stateName, setStateName] = useState(user.location?.state ?? "");
  const [country, setCountry] = useState(user.location?.country ?? "");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    setFullName(user.fullName);
    setPhone(user.phone ?? "");
    setAvatarUrl(user.avatarUrl ?? "");
    setCity(user.location?.city ?? "");
    setStateName(user.location?.state ?? "");
    setCountry(user.location?.country ?? "");
  }, [user]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current || !updateProfile) return;

    setFieldErrors({});
    setFormError(null);
    setSuccessMessage(null);

    const parsed = profileFormSchema.safeParse({
      fullName,
      phone,
      avatarUrl,
      city,
      state: stateName,
      country,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    const payload: UpdateProfilePayload = {
      fullName: parsed.data.fullName,
      phone: parsed.data.phone ? parsed.data.phone : null,
      avatarUrl: parsed.data.avatarUrl ? parsed.data.avatarUrl : null,
      location: {
        city: parsed.data.city,
        state: parsed.data.state,
        country: parsed.data.country,
      },
    };

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const updated = await updateProfile(payload);
      setSuccessMessage("Your profile has been updated.");
      onUpdated?.(updated);
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 border-t border-surface-line pt-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Pencil className="h-4 w-4 text-forest-700" aria-hidden="true" />
          <h3 className="text-sm font-bold text-ink-900">Edit Profile Details</h3>
        </div>
        {onCancel && (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-ink-600 hover:bg-surface-soft"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        )}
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

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="profile-fullName" className="block text-sm font-medium text-ink-900">
            Full name
          </label>
          <input
            id="profile-fullName"
            name="fullName"
            type="text"
            required
            disabled={isSubmitting}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            aria-invalid={Boolean(fieldErrors.fullName)}
            className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink-900 focus:outline-none focus:ring-2 ${
              fieldErrors.fullName
                ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                : "border-surface-line focus:border-forest-600 focus:ring-forest-100"
            }`}
          />
          {fieldErrors.fullName && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {fieldErrors.fullName}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="profile-phone" className="block text-sm font-medium text-ink-900">
            Phone number <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="profile-phone"
            name="phone"
            type="tel"
            disabled={isSubmitting}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
            aria-invalid={Boolean(fieldErrors.phone)}
            className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink-900 focus:outline-none focus:ring-2 ${
              fieldErrors.phone
                ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                : "border-surface-line focus:border-forest-600 focus:ring-forest-100"
            }`}
          />
          {fieldErrors.phone && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {fieldErrors.phone}
            </p>
          )}
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="profile-avatarUrl" className="block text-sm font-medium text-ink-900">
            Avatar URL <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="profile-avatarUrl"
            name="avatarUrl"
            type="text"
            disabled={isSubmitting}
            value={avatarUrl}
            onChange={(e) => setAvatarUrl(e.target.value)}
            placeholder="https://example.org/avatar.png or /uploads/avatar.png"
            aria-invalid={Boolean(fieldErrors.avatarUrl)}
            className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink-900 focus:outline-none focus:ring-2 ${
              fieldErrors.avatarUrl
                ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                : "border-surface-line focus:border-forest-600 focus:ring-forest-100"
            }`}
          />
          {fieldErrors.avatarUrl && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {fieldErrors.avatarUrl}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="profile-city" className="block text-sm font-medium text-ink-900">
            City <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="profile-city"
            name="city"
            type="text"
            disabled={isSubmitting}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-invalid={Boolean(fieldErrors.city)}
            className="block w-full rounded-xl border border-surface-line bg-white px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
          />
          {fieldErrors.city && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {fieldErrors.city}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="profile-state" className="block text-sm font-medium text-ink-900">
            State <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="profile-state"
            name="state"
            type="text"
            disabled={isSubmitting}
            value={stateName}
            onChange={(e) => setStateName(e.target.value)}
            aria-invalid={Boolean(fieldErrors.state)}
            className="block w-full rounded-xl border border-surface-line bg-white px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
          />
          {fieldErrors.state && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {fieldErrors.state}
            </p>
          )}
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="profile-country" className="block text-sm font-medium text-ink-900">
            Country <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="profile-country"
            name="country"
            type="text"
            disabled={isSubmitting}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            aria-invalid={Boolean(fieldErrors.country)}
            className="block w-full rounded-xl border border-surface-line bg-white px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
          />
          {fieldErrors.country && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {fieldErrors.country}
            </p>
          )}
        </div>
      </div>

      <p className="text-[11px] text-ink-400">
        Email address, verification status, and global role cannot be modified here.
      </p>

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 transition hover:bg-surface-soft disabled:opacity-60"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{isSubmitting ? "Saving…" : "Save Changes"}</span>
        </button>
      </div>
    </form>
  );
}
