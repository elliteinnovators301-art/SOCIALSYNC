"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import {
  CATEGORY_LABELS,
  computeProgressPercent,
  formatMinorCurrency,
  formatShortDate,
} from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { TenantCampaignDto } from "../types/ngo.types";

const STATUS_TABS = [
  { value: "ALL", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "PENDING_APPROVAL", label: "Pending Approval" },
  { value: "APPROVED", label: "Approved" },
  { value: "ACTIVE", label: "Active" },
  { value: "COMPLETED", label: "Completed" },
  { value: "REJECTED", label: "Rejected" },
];

export function CampaignManagement() {
  const { activeNgoId } = useNgoWorkspace();
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [campaigns, setCampaigns] = useState<TenantCampaignDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [closeTarget, setCloseTarget] = useState<{
    campaign: TenantCampaignDto;
    status: "COMPLETED" | "CANCELLED";
  } | null>(null);
  const [closing, setClosing] = useState(false);

  const loadCampaigns = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ngoApi.listCampaigns(activeNgoId, {
        page,
        limit: 10,
        status: status === "ALL" ? undefined : status,
      });
      if (res.data) {
        setCampaigns(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, page, status]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setActionError(null);
    setActionFeedback(null);
    try {
      await fn();
      setActionFeedback(`${label} succeeded.`);
      await loadCampaigns();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    }
  }

  async function handleCloseCampaign() {
    if (!activeNgoId || !closeTarget || closing) return;
    setClosing(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      await ngoApi.closeCampaign(
        activeNgoId,
        closeTarget.campaign.id,
        closeTarget.status
      );
      setActionFeedback(
        `"${closeTarget.campaign.title}" marked as ${closeTarget.status.toLowerCase()}.`
      );
      setCloseTarget(null);
      await loadCampaigns();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setClosing(false);
    }
  }

  const columns: DataTableColumn<TenantCampaignDto>[] = [
    {
      key: "title",
      header: "Campaign",
      render: (c) => (
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold text-ink-900 line-clamp-1">{c.title}</p>
          <p className="text-xs text-ink-500">
            {CATEGORY_LABELS[c.category] ?? c.category} · {c.location.city}
          </p>
        </div>
      ),
    },
    {
      key: "funding",
      header: "Funding",
      render: (c) => {
        const pct = computeProgressPercent(c.totalRaisedMinor, c.goalAmountMinor);
        return (
          <div className="w-40 space-y-1">
            <ProgressBar percent={pct} tone="forest" />
            <p className="text-[11px] text-ink-500">
              {formatMinorCurrency(c.totalRaisedMinor, c.currency)} /{" "}
              {formatMinorCurrency(c.goalAmountMinor, c.currency)}
            </p>
          </div>
        );
      },
    },
    {
      key: "dates",
      header: "Window",
      render: (c) => (
        <span className="text-xs text-ink-600 whitespace-nowrap">
          {formatShortDate(c.startDate)} – {formatShortDate(c.endDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (c) => <StatusBadge status={c.status} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          ariaLabel="Campaign status filter"
          options={STATUS_TABS}
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />
        <Link
          href="/ngo/campaigns/new"
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Create Campaign</span>
        </Link>
      </div>

      {actionFeedback && (
        <div role="status" className="rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {actionFeedback}
        </div>
      )}
      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError}
        </div>
      )}

      <DataTable
        caption="NGO campaigns"
        columns={columns}
        data={campaigns}
        keyExtractor={(c) => c.id}
        loading={loading}
        error={error}
        onRetry={() => void loadCampaigns()}
        emptyTitle="No campaigns match this filter"
        emptyDescription="Draft a new campaign or switch status filters to see other records."
        emptyAction={
          <Link
            href="/ngo/campaigns/new"
            className="rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
          >
            Create Campaign
          </Link>
        }
        renderActions={(c) => (
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            <Link
              href={`/ngo/campaigns/${c.id}/edit`}
              className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:border-forest-600"
            >
              Edit
            </Link>
            <Link
              href={`/ngo/campaigns/${c.id}/updates`}
              className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-forest-700 hover:border-forest-600"
            >
              Updates
            </Link>
            {activeNgoId && (c.status === "DRAFT" || c.status === "REJECTED") && (
              <button
                type="button"
                onClick={() =>
                  void runAction("Submit for moderation", () =>
                    ngoApi.submitCampaign(activeNgoId, c.id)
                  )
                }
                className="rounded-lg bg-tealbrand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-tealbrand-700"
              >
                Submit
              </button>
            )}
            {activeNgoId && c.status === "APPROVED" && (
              <button
                type="button"
                onClick={() =>
                  void runAction("Publish campaign", () =>
                    ngoApi.publishCampaign(activeNgoId, c.id)
                  )
                }
                className="rounded-lg bg-forest-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-forest-700"
              >
                Publish
              </button>
            )}
            {(c.status === "ACTIVE" || c.status === "APPROVED") && (
              <button
                type="button"
                onClick={() =>
                  setCloseTarget({ campaign: c, status: "COMPLETED" })
                }
                className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Complete
              </button>
            )}
            {(c.status === "DRAFT" ||
              c.status === "PENDING_APPROVAL" ||
              c.status === "APPROVED" ||
              c.status === "ACTIVE" ||
              c.status === "REJECTED") && (
              <button
                type="button"
                onClick={() =>
                  setCloseTarget({ campaign: c, status: "CANCELLED" })
                }
                className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                Cancel
              </button>
            )}
          </div>
        )}
      />

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      )}

      {closeTarget && (
        <ConfirmDecisionModal
          open={Boolean(closeTarget)}
          title={
            closeTarget.status === "COMPLETED"
              ? "Mark Campaign as Completed"
              : "Cancel Campaign"
          }
          description={
            closeTarget.status === "COMPLETED"
              ? `Close "${closeTarget.campaign.title}" and mark it COMPLETED? Donors will no longer be able to submit new sandbox donations.`
              : `Cancel "${closeTarget.campaign.title}"? This terminal status stops fundraising and preserves historical donations and audit records.`
          }
          actionLabel={
            closeTarget.status === "COMPLETED"
              ? "Mark Completed"
              : "Cancel Campaign"
          }
          tone={closeTarget.status === "COMPLETED" ? "warning" : "danger"}
          showNotes={false}
          isSubmitting={closing}
          onConfirm={() => void handleCloseCampaign()}
          onClose={() => !closing && setCloseTarget(null)}
        />
      )}
    </div>
  );
}
