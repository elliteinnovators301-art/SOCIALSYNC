"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import { useDialogFocus } from "@/hooks/useDialogFocus";

export type ConfirmDecisionTone = "forest" | "teal" | "warning" | "danger";

export interface ConfirmDecisionModalProps {
  open: boolean;
  title: string;
  description: string;
  actionLabel: string;
  cancelLabel?: string;
  tone?: ConfirmDecisionTone;
  /** Shows a notes textarea for moderator justification/feedback. */
  showNotes?: boolean;
  requireNotes?: boolean;
  minNotesLength?: number;
  maxNotesLength?: number;
  notesLabel?: string;
  notesPlaceholder?: string;
  initialNotes?: string;
  isSubmitting?: boolean;
  error?: string | null;
  onConfirm: (notes: string) => void | Promise<void>;
  onClose: () => void;
}

const CONFIRM_BUTTON_CLASSES: Readonly<Record<ConfirmDecisionTone, string>> = {
  forest: "bg-forest-600 text-white hover:bg-forest-700 focus-visible:ring-forest-600/40",
  teal: "bg-tealbrand-600 text-white hover:bg-tealbrand-700 focus-visible:ring-tealbrand-600/40",
  warning: "bg-amber-600 text-white hover:bg-amber-700 focus-visible:ring-amber-500/40",
  danger: "bg-status-error text-white hover:bg-red-700 focus-visible:ring-red-500/40",
};

/**
 * Reusable confirmation modal for sensitive moderation/platform decisions.
 * Prevents duplicate submissions, validates required notes, and handles loading/errors.
 */
export function ConfirmDecisionModal({
  open,
  title,
  description,
  actionLabel,
  cancelLabel = "Cancel",
  tone = "forest",
  showNotes = true,
  requireNotes = false,
  minNotesLength = 3,
  maxNotesLength = 1000,
  notesLabel = "Decision notes",
  notesPlaceholder = "Provide concise reasoning for audit history…",
  initialNotes = "",
  isSubmitting = false,
  error = null,
  onConfirm,
  onClose,
}: ConfirmDecisionModalProps) {
  const titleId = useId();
  const descId = useId();
  const notesId = useId();
  const notesErrorId = useId();

  const [notes, setNotes] = useState(initialNotes);
  const [notesError, setNotesError] = useState<string | null>(null);
  const lockRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  useDialogFocus(dialogRef, {
    open,
    initialFocusRef: showNotes && !isSubmitting ? notesRef : undefined,
  });

  useEffect(() => {
    if (open) {
      setNotes(initialNotes);
      setNotesError(null);
      lockRef.current = false;
    }
  }, [open, initialNotes]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting && !lockRef.current) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isSubmitting, onClose]);

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || lockRef.current) return;

    const trimmed = notes.trim();
    if (showNotes && requireNotes && trimmed.length < minNotesLength) {
      setNotesError(
        `Please enter at least ${minNotesLength} characters before confirming.`
      );
      return;
    }
    if (showNotes && trimmed.length > maxNotesLength) {
      setNotesError(`Notes must not exceed ${maxNotesLength} characters.`);
      return;
    }

    setNotesError(null);
    lockRef.current = true;
    try {
      await onConfirm(trimmed);
    } finally {
      lockRef.current = false;
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-busy={isSubmitting || undefined}
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div
        className="fixed inset-0 bg-ink-950/50 backdrop-blur-[1px]"
        aria-hidden="true"
        onClick={() => {
          if (!isSubmitting && !lockRef.current) onClose();
        }}
      />

      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative z-10 w-full max-w-lg rounded-2xl border border-surface-line bg-white p-6 shadow-elevated space-y-5 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h2 id={titleId} className="text-lg font-bold text-ink-900">
              {title}
            </h2>
            <p id={descId} className="text-sm leading-relaxed text-ink-500">
              {description}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 transition hover:bg-surface-soft hover:text-ink-900 disabled:opacity-45"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-status-error"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          {showNotes && (
            <div className="space-y-1.5">
              <label
                htmlFor={notesId}
                className="block text-sm font-medium text-ink-900"
              >
                {notesLabel}{" "}
                {requireNotes ? (
                  <span className="text-status-error">*</span>
                ) : (
                  <span className="font-normal text-ink-400">(optional)</span>
                )}
              </label>
              <textarea
                ref={notesRef}
                id={notesId}
                rows={4}
                value={notes}
                disabled={isSubmitting}
                maxLength={maxNotesLength}
                placeholder={notesPlaceholder}
                aria-invalid={Boolean(notesError)}
                aria-describedby={notesError ? notesErrorId : undefined}
                onChange={(e) => {
                  setNotes(e.target.value);
                  if (notesError) setNotesError(null);
                }}
                className={`block w-full rounded-xl border bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition focus:bg-white focus:outline-none focus:ring-2 disabled:opacity-60 ${
                  notesError
                    ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                    : "border-surface-line focus:border-forest-600 focus:ring-forest-100"
                }`}
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                {notesError ? (
                  <p id={notesErrorId} role="alert" className="font-medium text-red-600">
                    {notesError}
                  </p>
                ) : (
                  <span className="text-ink-400">
                    Recorded in immutable audit history
                  </span>
                )}
                <span className="shrink-0 text-ink-400">
                  {notes.length}/{maxNotesLength}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${CONFIRM_BUTTON_CLASSES[tone]}`}
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>{isSubmitting ? "Processing…" : actionLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
