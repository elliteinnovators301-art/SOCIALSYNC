"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Loader2, Send } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { CampaignConsentsPanel } from "@/features/consents/components/CampaignConsentsPanel";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import {
  computeProgressPercent,
  formatMinorCurrency,
  formatShortDate,
} from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  SafeCampaignUpdateDto,
  TenantCampaignDto,
} from "../types/ngo.types";

export function CampaignUpdatesManager({ campaignId }: { campaignId: string }) {
  const { activeNgoId, memberships } = useNgoWorkspace();
  const activeRole =
    memberships.find((m) => m.ngoProfileId === activeNgoId)?.role ?? null;
  const canManageConsents =
    activeRole === "NGO_OWNER" ||
    activeRole === "NGO_ADMIN" ||
    activeRole === "CAMPAIGN_MANAGER";
  const [campaign, setCampaign] = useState<TenantCampaignDto | null>(null);
  const [updates, setUpdates] = useState<SafeCampaignUpdateDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [milestoneLabel, setMilestoneLabel] = useState("");
  const [description, setDescription] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [selectedConsentIds, setSelectedConsentIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ngoApi.getCampaign(activeNgoId, campaignId);
      if (res.data) {
        setCampaign(res.data.campaign);
        setUpdates(res.data.updates ?? []);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, campaignId]);

  useEffect(() => {
    setSelectedConsentIds([]);
    void loadData();
  }, [loadData]);

  async function handlePublishUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId) return;
    setFormErr(null);
    setFormMsg(null);
    setSubmitting(true);
    try {
      const res = await ngoApi.createCampaignUpdate(activeNgoId, campaignId, {
        title: title.trim(),
        description: description.trim(),
        ...(milestoneLabel.trim() ? { milestoneLabel: milestoneLabel.trim() } : {}),
        ...(mediaUrl.trim() ? { mediaUrls: [mediaUrl.trim()] } : {}),
        ...(canManageConsents && selectedConsentIds.length > 0
          ? { consentRecordIds: selectedConsentIds }
          : {}),
      });
      if (res.data?.update) {
        setUpdates((prev) => [res.data!.update, ...prev]);
      }
      setTitle("");
      setMilestoneLabel("");
      setDescription("");
      setMediaUrl("");
      setSelectedConsentIds([]);
      setFormMsg("Progress update published.");
    } catch (err) {
      setFormErr(mapErrorToUserMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="h-64 animate-pulse rounded-3xl border border-surface-line bg-white" />;
  }

  if (error || !campaign) {
    return (
      <ErrorState
        title="Unable to load campaign updates"
        description={error ?? "Campaign not found."}
        onRetry={() => void loadData()}
      />
    );
  }

  const pct = computeProgressPercent(campaign.totalRaisedMinor, campaign.goalAmountMinor);

  return (
    <div className="space-y-6">
      <Link
        href="/ngo/campaigns"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Campaigns</span>
      </Link>

      <section className="rounded-3xl border border-surface-line bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-ink-900">{campaign.title}</h2>
            <p className="text-xs text-ink-500">
              Raised {formatMinorCurrency(campaign.totalRaisedMinor, campaign.currency)} of{" "}
              {formatMinorCurrency(campaign.goalAmountMinor, campaign.currency)} ({pct}%)
            </p>
          </div>
          <StatusBadge status={campaign.status} />
        </div>
        <ProgressBar percent={pct} tone="forest" />
      </section>

      <form
        onSubmit={(e) => void handlePublishUpdate(e)}
        className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
      >
        <h3 className="text-lg font-bold text-ink-900">Publish New Progress Update</h3>
        {formMsg && (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-forest-200 bg-forest-50 p-3 text-sm text-forest-900">
            <CheckCircle2 className="h-4 w-4 text-forest-600" />
            <span>{formMsg}</span>
          </div>
        )}
        {formErr && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {formErr}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <input
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Update title (e.g., Phase 1 Distribution Completed)"
            aria-label="Update title"
            className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
          />
          <input
            value={milestoneLabel}
            onChange={(e) => setMilestoneLabel(e.target.value)}
            placeholder="Milestone label (optional, e.g., 50% Goal)"
            aria-label="Milestone label"
            className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
          />
        </div>
        <textarea
          required
          minLength={5}
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Share progress, beneficiaries reached, and next steps…"
          aria-label="Update description"
          className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
        />
        <input
          type="url"
          value={mediaUrl}
          onChange={(e) => setMediaUrl(e.target.value)}
          placeholder="Supporting image URL (optional, https://...)"
          aria-label="Supporting media URL"
          className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
        />
        {canManageConsents && selectedConsentIds.length > 0 && (
          <p className="text-xs font-medium text-forest-800" role="status">
            {selectedConsentIds.length} active beneficiary consent record(s) linked to this update.
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>Publish Update</span>
          </button>
        </div>
      </form>

      {canManageConsents && activeNgoId && (
        <CampaignConsentsPanel
          campaignId={campaignId}
          ngoId={activeNgoId}
          allowRecord={true}
          selectedConsentIds={selectedConsentIds}
          onToggleSelectConsentId={(id) =>
            setSelectedConsentIds((prev) =>
              prev.includes(id)
                ? prev.filter((item) => item !== id)
                : [...prev, id]
            )
          }
          title="Beneficiary Consents for Campaign Updates"
        />
      )}

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-ink-900">
          Published Updates ({updates.length})
        </h3>
        {updates.length === 0 ? (
          <EmptyState
            title="No progress updates yet"
            description="Post your first milestone update above to keep donors and volunteers informed."
          />
        ) : (
          <div className="space-y-3">
            {updates.map((u) => (
              <article
                key={u.id}
                className="rounded-2xl border border-surface-line bg-white p-5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-ink-900">{u.title}</h4>
                  <span className="text-xs text-ink-500">
                    {formatShortDate(u.updateDate)}
                  </span>
                </div>
                {u.milestoneLabel && (
                  <span className="inline-block rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-0.5 text-[11px] font-semibold text-tealbrand-700">
                    {u.milestoneLabel}
                  </span>
                )}
                <p className="text-sm text-ink-700 whitespace-pre-line">{u.description}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
