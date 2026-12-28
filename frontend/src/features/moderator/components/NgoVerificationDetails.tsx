"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ExternalLink,
  FileText,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  ConfirmDecisionModal,
  type ConfirmDecisionTone,
} from "@/components/common/ConfirmDecisionModal";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { formatShortDate } from "@/lib/format";
import { moderatorApi } from "../services/moderator.api";
import {
  classifyModerationError,
  isSafeDocumentUrl,
  type ClassifiedModerationError,
} from "../services/moderator.errors";
import type {
  NgoVerificationDecision,
  NgoVerificationDetailsDto,
} from "../types/moderator.types";

interface DecisionModalConfig {
  decision: NgoVerificationDecision;
  title: string;
  description: string;
  actionLabel: string;
  tone: ConfirmDecisionTone;
}

const DECISION_CONFIGS: Readonly<
  Record<NgoVerificationDecision, DecisionModalConfig>
> = {
  VERIFIED: {
    decision: "VERIFIED",
    title: "Verify NGO profile",
    description:
      "Confirm this NGO's registration and submitted verification documents. This decision is audited and notifies active NGO owners.",
    actionLabel: "Confirm Verification",
    tone: "forest",
  },
  REJECTED: {
    decision: "REJECTED",
    title: "Reject NGO verification",
    description:
      "Reject verification for this NGO and record clear notes explaining what requires correction. This decision is audited.",
    actionLabel: "Confirm Rejection",
    tone: "danger",
  },
  SUSPENDED: {
    decision: "SUSPENDED",
    title: "Suspend NGO verification",
    description:
      "Suspend this NGO's verification status on the platform. Provide clear audit reasoning below.",
    actionLabel: "Confirm Suspension",
    tone: "warning",
  },
};

function shortIdSuffix(id: string | undefined): string {
  if (!id) return "—";
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export function NgoVerificationDetails({ ngoId }: { ngoId: string }) {
  const [verification, setVerification] =
    useState<NgoVerificationDetailsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ClassifiedModerationError | null>(
    null
  );

  const [activeDecision, setActiveDecision] =
    useState<NgoVerificationDecision | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [decisionSodBlocked, setDecisionSodBlocked] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const submitLockRef = useRef(false);
  const refreshLockRef = useRef(false);

  const refreshRecordSilently = useCallback(
    async (clearConflictBanner: boolean) => {
      if (refreshLockRef.current) return;
      refreshLockRef.current = true;
      setRefreshing(true);
      setRefreshError(null);
      try {
        const res = await moderatorApi.getNgo(ngoId);
        if (res.data?.verification) {
          setVerification(res.data.verification);
          if (clearConflictBanner) {
            setConflictMessage(null);
          }
        }
      } catch (err) {
        const classified = classifyModerationError(err);
        setRefreshError(
          `Could not refresh the latest NGO status: ${classified.message}`
        );
      } finally {
        setRefreshing(false);
        refreshLockRef.current = false;
      }
    },
    [ngoId]
  );

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setRefreshError(null);
    setConflictMessage(null);
    try {
      const res = await moderatorApi.getNgo(ngoId);
      if (!res.data?.verification) {
        setVerification(null);
        setLoadError({
          statusCode: 404,
          code: "NOT_FOUND",
          isSodViolation: false,
          isNotFound: true,
          isConflict: false,
          isNetworkError: false,
          title: "Record not found",
          message: "NGO verification record was not found.",
        });
        return;
      }
      setVerification(res.data.verification);
    } catch (err) {
      setVerification(null);
      setLoadError(classifyModerationError(err));
    } finally {
      setLoading(false);
    }
  }, [ngoId]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  async function handleConfirmDecision(notes: string) {
    if (!activeDecision || submitting || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setDecisionError(null);
    setSuccessMessage(null);

    try {
      const res = await moderatorApi.decideNgoVerification(ngoId, {
        decision: activeDecision,
        notes,
      });
      if (res.data?.verification) {
        setVerification(res.data.verification);
      } else {
        await refreshRecordSilently(true);
      }
      setConflictMessage(null);
      setRefreshError(null);
      setSuccessMessage(
        `NGO verification decision recorded as ${activeDecision}.`
      );
      setActiveDecision(null);
    } catch (err) {
      const classified = classifyModerationError(err);
      setDecisionError(classified.message);
      if (classified.isSodViolation) {
        setDecisionSodBlocked(true);
      }
      if (classified.isConflict) {
        setConflictMessage(classified.message);
        await refreshRecordSilently(false);
      }
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }

  const backLink = (
    <Link
      href="/moderator/ngos"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 transition hover:text-forest-800"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      <span>Back to NGO Queue</span>
    </Link>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        {backLink}
        <div
          aria-busy="true"
          className="rounded-2xl border border-surface-line bg-white p-8 space-y-4"
        >
          <div className="h-7 w-1/3 animate-pulse rounded bg-surface-line/80" />
          <div className="h-4 w-1/4 animate-pulse rounded bg-surface-line/70" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-surface-line/50" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        {backLink}
        {loadError.isSodViolation ? (
          <div
            role="alert"
            className="rounded-2xl border border-amber-200 bg-amber-50 p-6 space-y-3"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-amber-900">
                  {loadError.title}
                </h2>
                <p className="text-sm text-amber-800">{loadError.message}</p>
              </div>
            </div>
            <div>
              <Link
                href="/moderator/ngos"
                className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-700"
              >
                Return to NGO Queue
              </Link>
            </div>
          </div>
        ) : (
          <ErrorState
            title={loadError.title}
            description={loadError.message}
            onRetry={loadError.isNotFound ? undefined : () => void loadDetails()}
          />
        )}
      </div>
    );
  }

  if (!verification) {
    return (
      <div className="space-y-6">
        {backLink}
        <EmptyState
          title="NGO record not found"
          description="The requested NGO verification record is not available."
        />
      </div>
    );
  }

  const modalConfig = activeDecision
    ? DECISION_CONFIGS[activeDecision]
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {backLink}
        <button
          type="button"
          disabled={refreshing || loading}
          onClick={() => void refreshRecordSilently(true)}
          className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{refreshing ? "Refreshing…" : "Refresh"}</span>
        </button>
      </div>

      {conflictMessage && (
        <div
          role="alert"
          className="space-y-1 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <span>{conflictMessage}</span>
          </div>
          {refreshError && (
            <p className="pl-6 text-xs text-amber-800">{refreshError}</p>
          )}
        </div>
      )}

      {!conflictMessage && refreshError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-error"
            aria-hidden="true"
          />
          <span>{refreshError}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-forest-700"
            aria-hidden="true"
          />
          <span>{successMessage}</span>
        </div>
      )}

      {decisionSodBlocked && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
            aria-hidden="true"
          />
          <span>
            Separation of Duties prevented this action: you cannot verify or
            moderate an NGO that you created.
          </span>
        </div>
      )}

      {/* Identity & Verification Metadata */}
      <section className="rounded-2xl border border-surface-line bg-white p-6 shadow-card space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              NGO Verification Record
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900">
              {verification.organizationName}
            </h2>
            <p className="font-mono text-xs text-ink-500">
              Registration: {verification.registrationNumber}
            </p>
          </div>
          <StatusBadge status={verification.verificationStatus} />
        </div>

        <dl className="grid gap-4 border-t border-surface-line pt-5 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Last Verified At
            </dt>
            <dd className="mt-1 text-sm font-medium text-ink-900">
              {formatShortDate(verification.verifiedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Verified By
            </dt>
            <dd className="mt-1 font-mono text-sm text-ink-900">
              {shortIdSuffix(verification.verifiedBy)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Submitted Documents
            </dt>
            <dd className="mt-1 text-sm font-medium text-ink-900">
              {verification.verificationDocuments.length}
            </dd>
          </div>
        </dl>

        {verification.verificationNotes && (
          <div className="rounded-xl border border-surface-line bg-surface-soft p-4 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Latest Moderation Notes
            </p>
            <p className="text-sm leading-relaxed text-ink-800 whitespace-pre-wrap">
              {verification.verificationNotes}
            </p>
          </div>
        )}

        <p className="text-xs text-ink-500">
          Note: Address, description, and contact fields are not included in the
          authorized verification-details response contract. Refer to the NGO
          queue list for location metadata.
        </p>
      </section>

      {/* Authorized Verification Documents */}
      <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-ink-900">
            Verification Documents
          </h3>
          <span className="text-xs font-medium text-ink-500">
            Authorized moderator view
          </span>
        </div>

        {verification.verificationDocuments.length === 0 ? (
          <EmptyState
            title="No verification documents uploaded"
            description="This NGO has not attached any verification documents yet."
          />
        ) : (
          <ul className="divide-y divide-surface-line rounded-xl border border-surface-line">
            {verification.verificationDocuments.map((doc, idx) => {
              const safeUrl = isSafeDocumentUrl(doc.fileUrl);
              return (
                <li
                  key={`${doc.docType}-${idx}`}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-900 truncate">
                        {doc.docType}
                      </p>
                      <p className="text-xs text-ink-500">
                        Uploaded {formatShortDate(doc.uploadedAt)}
                      </p>
                    </div>
                  </div>

                  {safeUrl ? (
                    <a
                      href={doc.fileUrl.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-forest-700 transition hover:bg-forest-50"
                    >
                      <span>Open document</span>
                      <ExternalLink
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-status-error">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unsafe document URL blocked</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Moderation Decision Actions */}
      <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-ink-900">
            Moderation Decision
          </h3>
          <p className="text-sm text-ink-500">
            All decisions require written justification (3–1,000 characters),
            are enforced server-side, and are recorded permanently in the audit
            log.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={
              submitting || verification.verificationStatus === "VERIFIED"
            }
            onClick={() => {
              setDecisionError(null);
              setActiveDecision("VERIFIED");
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {verification.verificationStatus === "VERIFIED"
                ? "Verified (current)"
                : "Verify NGO"}
            </span>
          </button>
          <button
            type="button"
            disabled={
              submitting || verification.verificationStatus === "REJECTED"
            }
            onClick={() => {
              setDecisionError(null);
              setActiveDecision("REJECTED");
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-status-error px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            <span>
              {verification.verificationStatus === "REJECTED"
                ? "Rejected (current)"
                : "Reject NGO"}
            </span>
          </button>
          <button
            type="button"
            disabled={
              submitting || verification.verificationStatus === "SUSPENDED"
            }
            onClick={() => {
              setDecisionError(null);
              setActiveDecision("SUSPENDED");
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Ban className="h-4 w-4" aria-hidden="true" />
            <span>
              {verification.verificationStatus === "SUSPENDED"
                ? "Suspended (current)"
                : "Suspend NGO"}
            </span>
          </button>
        </div>
      </section>

      {modalConfig && (
        <ConfirmDecisionModal
          open={activeDecision !== null}
          title={modalConfig.title}
          description={modalConfig.description}
          actionLabel={modalConfig.actionLabel}
          tone={modalConfig.tone}
          showNotes={true}
          requireNotes={true}
          minNotesLength={3}
          maxNotesLength={1000}
          notesLabel="Verification notes (required)"
          notesPlaceholder="Document findings and clear justification for this decision…"
          isSubmitting={submitting}
          error={decisionError}
          onConfirm={handleConfirmDecision}
          onClose={() => {
            if (!submitting) {
              setActiveDecision(null);
              setDecisionError(null);
            }
          }}
        />
      )}
    </div>
  );
}
