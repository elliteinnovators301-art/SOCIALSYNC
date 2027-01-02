"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  MapPin,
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
import { CampaignConsentsPanel } from "@/features/consents/components/CampaignConsentsPanel";
import {
  CATEGORY_LABELS,
  formatMinorCurrency,
  formatShortDate,
} from "@/lib/format";
import { moderatorApi } from "../services/moderator.api";
import {
  classifyModerationError,
  type ClassifiedModerationError,
} from "../services/moderator.errors";
import type {
  CampaignModerationDecision,
  ModerationCampaignListItem,
  ModerationCampaignNgoSummary,
} from "../types/moderator.types";

interface CampaignDecisionConfig {
  decision: CampaignModerationDecision;
  title: string;
  description: string;
  actionLabel: string;
  tone: ConfirmDecisionTone;
}

const DECISION_CONFIGS: Readonly<
  Record<CampaignModerationDecision, CampaignDecisionConfig>
> = {
  APPROVED: {
    decision: "APPROVED",
    title: "Approve campaign",
    description:
      "Approve this submitted campaign so the NGO can publish it to donors. This action is audited and notifies the campaign creator.",
    actionLabel: "Confirm Approval",
    tone: "forest",
  },
  REJECTED: {
    decision: "REJECTED",
    title: "Reject campaign",
    description:
      "Reject this submitted campaign and provide clear review feedback for the campaign creator. This action is audited.",
    actionLabel: "Confirm Rejection",
    tone: "danger",
  },
};

function shortIdSuffix(id: string | undefined): string {
  if (!id) return "—";
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export function CampaignReviewDetails({ campaignId }: { campaignId: string }) {
  const [campaign, setCampaign] = useState<ModerationCampaignListItem | null>(
    null
  );
  const [ngo, setNgo] = useState<ModerationCampaignNgoSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ClassifiedModerationError | null>(
    null
  );

  const [activeDecision, setActiveDecision] =
    useState<CampaignModerationDecision | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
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
        const res = await moderatorApi.getCampaign(campaignId);
        if (res.data?.campaign) {
          setCampaign(res.data.campaign);
          setNgo(res.data.ngo ?? null);
          if (clearConflictBanner) {
            setConflictMessage(null);
          }
        }
      } catch (err) {
        const classified = classifyModerationError(err);
        setRefreshError(
          `Could not refresh the latest campaign status: ${classified.message}`
        );
      } finally {
        setRefreshing(false);
        refreshLockRef.current = false;
      }
    },
    [campaignId]
  );

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setRefreshError(null);
    setConflictMessage(null);
    try {
      const res = await moderatorApi.getCampaign(campaignId);
      if (!res.data?.campaign) {
        setCampaign(null);
        setNgo(null);
        setLoadError({
          statusCode: 404,
          code: "NOT_FOUND",
          isSodViolation: false,
          isNotFound: true,
          isConflict: false,
          isNetworkError: false,
          title: "Record not found",
          message: "Campaign record was not found.",
        });
        return;
      }
      setCampaign(res.data.campaign);
      setNgo(res.data.ngo ?? null);
    } catch (err) {
      setCampaign(null);
      setNgo(null);
      setLoadError(classifyModerationError(err));
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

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
      const res = await moderatorApi.decideCampaign(campaignId, {
        decision: activeDecision,
        notes,
      });
      if (res.data?.campaign) {
        setCampaign(res.data.campaign);
      } else {
        await refreshRecordSilently(true);
      }
      setConflictMessage(null);
      setRefreshError(null);
      setSuccessMessage(`Campaign decision recorded as ${activeDecision}.`);
      setActiveDecision(null);
    } catch (err) {
      const classified = classifyModerationError(err);
      setDecisionError(classified.message);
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
      href="/moderator/campaigns"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 transition hover:text-forest-800"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      <span>Back to Campaign Queue</span>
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
          <div className="h-7 w-1/2 animate-pulse rounded bg-surface-line/80" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-surface-line/70" />
          <div className="h-28 w-full animate-pulse rounded-xl bg-surface-line/50" />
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
                href="/moderator/campaigns"
                className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-700"
              >
                Return to Campaign Queue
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

  if (!campaign) {
    return (
      <div className="space-y-6">
        {backLink}
        <EmptyState
          title="Campaign not found"
          description="The requested campaign record is not available."
        />
      </div>
    );
  }

  const modalConfig = activeDecision
    ? DECISION_CONFIGS[activeDecision]
    : null;
  const isPendingApproval = campaign.status === "PENDING_APPROVAL";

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

      {/* Campaign header & narrative */}
      <section className="rounded-2xl border border-surface-line bg-white p-6 shadow-card space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              {CATEGORY_LABELS[campaign.category] ?? campaign.category}
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900">
              {campaign.title}
            </h2>
            <p className="text-sm text-ink-500">{campaign.summary}</p>
          </div>
          <StatusBadge status={campaign.status} />
        </div>

        <div className="flex flex-wrap gap-4 border-y border-surface-line py-4 text-xs text-ink-600">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
            <span>
              {campaign.location.city}, {campaign.location.state},{" "}
              {campaign.location.country}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Calendar
              className="h-3.5 w-3.5 text-forest-700"
              aria-hidden="true"
            />
            <span>
              {formatShortDate(campaign.startDate)} —{" "}
              {formatShortDate(campaign.endDate)}
            </span>
          </span>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink-500">
            Campaign Description
          </h3>
          <p className="text-sm leading-relaxed text-ink-800 whitespace-pre-wrap">
            {campaign.description}
          </p>
        </div>

        <dl className="grid gap-4 border-t border-surface-line pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Funding Goal
            </dt>
            <dd className="mt-1 text-lg font-bold text-ink-900">
              {formatMinorCurrency(campaign.goalAmountMinor, campaign.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Total Raised
            </dt>
            <dd className="mt-1 text-lg font-bold text-forest-700">
              {formatMinorCurrency(campaign.totalRaisedMinor, campaign.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Submitted At
            </dt>
            <dd className="mt-1 text-sm font-medium text-ink-900">
              {formatShortDate(campaign.submittedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Created At
            </dt>
            <dd className="mt-1 text-sm font-medium text-ink-900">
              {formatShortDate(campaign.createdAt)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Associated NGO summary (masked — no verification docs) */}
      {ngo && (
        <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Associated NGO
              </p>
              <h3 className="text-lg font-bold text-ink-900">
                {ngo.organizationName}
              </h3>
              <p className="font-mono text-xs text-ink-500">
                {ngo.registrationNumber} · {ngo.location.city},{" "}
                {ngo.location.state}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <StatusBadge status={ngo.verificationStatus} />
              <Link
                href={`/moderator/ngos/${encodeURIComponent(ngo.id)}`}
                className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-forest-700 transition hover:bg-forest-50"
              >
                Inspect NGO
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Moderation history */}
      <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-4">
        <h3 className="text-lg font-bold text-ink-900">Moderation History</h3>
        {campaign.moderationHistory.length === 0 ? (
          <EmptyState
            title="No moderation decisions recorded"
            description="Past approval or rejection decisions for this campaign will appear here."
          />
        ) : (
          <ul className="divide-y divide-surface-line rounded-xl border border-surface-line">
            {campaign.moderationHistory.map((entry, idx) => (
              <li
                key={`${entry.decidedAt}-${idx}`}
                className="p-4 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge status={entry.decision} />
                  <span className="text-xs text-ink-500">
                    {formatShortDate(entry.decidedAt)} · Moderator{" "}
                    <span className="font-mono">
                      {shortIdSuffix(entry.moderatorId)}
                    </span>
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-ink-700">
                  {entry.notes}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Moderation Decision Actions */}
      <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-ink-900">Campaign Decision</h3>
          <p className="text-sm text-ink-500">
            {isPendingApproval
              ? "Decisions require justification notes (3–1,000 characters), are audited, and notify the campaign creator."
              : "Backend moderation decisions apply only while a campaign is in Pending Approval status."}
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!isPendingApproval || submitting}
            onClick={() => {
              setDecisionError(null);
              setActiveDecision("APPROVED");
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>Approve Campaign</span>
          </button>
          <button
            type="button"
            disabled={!isPendingApproval || submitting}
            onClick={() => {
              setDecisionError(null);
              setActiveDecision("REJECTED");
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-status-error px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            <span>Reject Campaign</span>
          </button>
        </div>
      </section>

      <CampaignConsentsPanel
        campaignId={campaignId}
        allowRecord={false}
        title="Campaign Consent Audit"
      />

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
          notesLabel="Moderation notes (required)"
          notesPlaceholder="Explain why this campaign is being approved or rejected…"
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
