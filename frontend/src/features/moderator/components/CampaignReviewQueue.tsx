"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import {
  FilterTabs,
  type FilterTabOption,
} from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import {
  CATEGORY_LABELS,
  formatMinorCurrency,
  formatShortDate,
} from "@/lib/format";
import type { CampaignStatus } from "@/types/public.types";
import { moderatorApi } from "../services/moderator.api";
import { classifyModerationError } from "../services/moderator.errors";
import type { ModerationCampaignListItem } from "../types/moderator.types";

type CampaignFilterValue = "ALL" | CampaignStatus;

const STATUS_TABS: readonly FilterTabOption<CampaignFilterValue>[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING_APPROVAL", label: "Pending Approval" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ACTIVE", label: "Active" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "DRAFT", label: "Draft" },
];

const PAGE_SIZE = 10;

function shortIdSuffix(id: string): string {
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export function CampaignReviewQueue() {
  const [statusFilter, setStatusFilter] =
    useState<CampaignFilterValue>("PENDING_APPROVAL");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ModerationCampaignListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reqIdRef = useRef(0);

  const loadQueue = useCallback(async () => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);
    setError(null);

    try {
      const res = await moderatorApi.listCampaigns({
        page,
        limit: PAGE_SIZE,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        sortBy: "createdAt",
        sortOrder: "desc",
      });

      if (reqIdRef.current !== reqId) return;

      if (!res.data) {
        setItems([]);
        setTotal(0);
        setTotalPages(0);
        setHasNextPage(false);
        setHasPrevPage(false);
        setError("Unexpected response format from campaign moderation queue.");
        return;
      }

      setItems(res.data.items);
      setTotal(res.data.pagination.total);
      setTotalPages(res.data.pagination.totalPages);
      setHasNextPage(res.data.pagination.hasNextPage);
      setHasPrevPage(res.data.pagination.hasPrevPage);
    } catch (err) {
      if (reqIdRef.current !== reqId) return;
      const classified = classifyModerationError(err);
      setError(classified.message);
      setItems([]);
    } finally {
      if (reqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [page, statusFilter]);

  useEffect(() => {
    void loadQueue();
    return () => {
      reqIdRef.current += 1;
    };
  }, [loadQueue]);

  function handleStatusChange(next: CampaignFilterValue) {
    setStatusFilter(next);
    setPage(1);
  }

  const columns: DataTableColumn<ModerationCampaignListItem>[] = [
    {
      key: "campaign",
      header: "Campaign",
      render: (item) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-900 line-clamp-1">
            {item.title}
          </p>
          <p className="text-xs text-ink-500">
            NGO{" "}
            <Link
              href={`/moderator/ngos/${encodeURIComponent(item.ngoProfileId)}`}
              className="font-mono font-medium text-forest-700 hover:underline"
            >
              {shortIdSuffix(item.ngoProfileId)}
            </Link>
          </p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (item) => (
        <span className="whitespace-nowrap text-sm text-ink-700">
          {CATEGORY_LABELS[item.category] ?? item.category}
        </span>
      ),
    },
    {
      key: "goal",
      header: "Goal",
      render: (item) => (
        <span className="whitespace-nowrap font-semibold text-ink-900">
          {formatMinorCurrency(item.goalAmountMinor, item.currency)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <StatusBadge status={item.status} />,
    },
    {
      key: "submitted",
      header: "Submitted / Created",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(item.submittedAt ?? item.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 sm:text-sm"
      >
        <ShieldAlert
          className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
          aria-hidden="true"
        />
        <p>
          <span className="font-semibold">Separation of Duties notice:</span>{" "}
          Campaigns you created may appear in this queue, but backend rules
          prevent you from viewing or deciding your own campaigns.
        </p>
      </div>

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-surface-line bg-white p-4 space-y-3 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterTabs
            options={STATUS_TABS}
            value={statusFilter}
            onChange={handleStatusChange}
            ariaLabel="Filter campaigns by status"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadQueue()}
            className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft disabled:opacity-50 lg:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>
        <p className="text-xs text-ink-500">
          Category filtering is omitted because the current moderation campaign
          controller forwards only the status filter.
        </p>
      </div>

      <DataTable
        caption="Campaign moderation review queue"
        columns={columns}
        data={items}
        keyExtractor={(item) => item.id}
        loading={loading}
        loadingRows={6}
        error={error}
        onRetry={() => void loadQueue()}
        emptyTitle="No matching campaigns found"
        emptyDescription="No campaigns match the selected moderation status filter."
        renderActions={(item) => (
          <Link
            href={`/moderator/campaigns/${encodeURIComponent(item.id)}`}
            className="inline-flex items-center justify-center rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-1.5 text-xs font-semibold text-forest-700 transition hover:bg-forest-100"
          >
            Review
          </Link>
        )}
      />

      {!error && total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-surface-line bg-white px-4 py-3 text-xs text-ink-600 sm:flex-row sm:px-5">
          <p>
            Page <span className="font-semibold text-ink-900">{page}</span> of{" "}
            <span className="font-semibold text-ink-900">
              {Math.max(1, totalPages)}
            </span>{" "}
            · <span className="font-semibold text-ink-900">{total}</span>{" "}
            {total === 1 ? "campaign" : "campaigns"}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hasPrevPage || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3 py-1.5 font-semibold text-ink-800 transition hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={!hasNextPage || loading}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3 py-1.5 font-semibold text-ink-800 transition hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
