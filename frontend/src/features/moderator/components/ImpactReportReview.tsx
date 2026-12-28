"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  ConfirmDecisionModal,
  type ConfirmDecisionTone,
} from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import {
  FilterTabs,
  type FilterTabOption,
} from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatMinorCurrency, formatShortDate } from "@/lib/format";
import { moderatorApi } from "../services/moderator.api";
import {
  classifyModerationError,
  isSafeDocumentUrl,
} from "../services/moderator.errors";
import type {
  ImpactReportDecision,
  ImpactReportModerationStatus,
  ModerationImpactReportListItem,
} from "../types/moderator.types";

type StatusFilterValue = "ALL" | ImpactReportModerationStatus;

// Private NGO `DRAFT` impact reports are excluded server-side and intentionally omitted here.
const STATUS_TABS: readonly FilterTabOption<StatusFilterValue>[] = [
  { value: "ALL", label: "All Submitted" },
  { value: "PENDING", label: "Pending" },
  { value: "VERIFIED", label: "Verified" },
  { value: "REJECTED", label: "Rejected" },
];

const DECISION_CONFIGS: Readonly<
  Record<
    ImpactReportDecision,
    { title: string; description: string; actionLabel: string; tone: ConfirmDecisionTone }
  >
> = {
  VERIFIED: {
    title: "Verify impact report",
    description:
      "Confirm this submitted impact report for public transparency display. The backend automatically records publication timestamp, writes an audit entry, and notifies the author. Notes are not accepted on this endpoint.",
    actionLabel: "Confirm Verification",
    tone: "forest",
  },
  REJECTED: {
    title: "Reject impact report",
    description:
      "Reject this submitted impact report. It will not be published publicly and the author will be notified. Notes are not accepted on this endpoint.",
    actionLabel: "Confirm Rejection",
    tone: "danger",
  },
};

const PAGE_SIZE = 10;

function shortIdSuffix(id: string): string {
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export function ImpactReportReview() {
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>("PENDING");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ModerationImpactReportListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingTarget, setPendingTarget] = useState<{
    item: ModerationImpactReportListItem;
    decision: ImpactReportDecision;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const submitLockRef = useRef(false);

  const loadQueue = useCallback(async () => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);
    setError(null);

    try {
      const res = await moderatorApi.listImpactReports({
        page,
        limit: PAGE_SIZE,
        verificationStatus: statusFilter === "ALL" ? undefined : statusFilter,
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
        setError(
          "Unexpected response format from impact report moderation queue."
        );
        return;
      }

      setItems(res.data.items);
      setTotal(res.data.pagination.total);
      setTotalPages(res.data.pagination.totalPages);
      setHasNextPage(res.data.pagination.hasNextPage);
      setHasPrevPage(res.data.pagination.hasPrevPage);
    } catch (err) {
      if (reqIdRef.current !== reqId) return;
      setError(classifyModerationError(err).message);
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

  function handleStatusChange(next: StatusFilterValue) {
    setStatusFilter(next);
    setPage(1);
    setSuccessMessage(null);
  }

  async function handleConfirmDecision() {
    if (!pendingTarget || submitting || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setDecisionError(null);
    setSuccessMessage(null);

    try {
      await moderatorApi.verifyImpactReport(pendingTarget.item.id, {
        decision: pendingTarget.decision,
      });
      setSuccessMessage(
        `Impact report "${pendingTarget.item.title}" marked as ${pendingTarget.decision}.`
      );
      setPendingTarget(null);
      await loadQueue();
    } catch (err) {
      setDecisionError(classifyModerationError(err).message);
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }

  const columns: DataTableColumn<ModerationImpactReportListItem>[] = [
    {
      key: "report",
      header: "Impact Report",
      render: (item) => (
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-ink-900">{item.title}</p>
          <p className="text-xs text-ink-600 line-clamp-2">
            {item.outcomesAchieved}
          </p>
          <p className="font-mono text-[11px] text-ink-400">
            ID {shortIdSuffix(item.id)} · Beneficiaries:{" "}
            {item.beneficiariesReached.toLocaleString("en-IN")}
          </p>
          {item.supportingEvidenceUrls.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {item.supportingEvidenceUrls.map((url, idx) =>
                isSafeDocumentUrl(url) ? (
                  <a
                    key={`${item.id}-ev-${idx}`}
                    href={url.trim()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline"
                  >
                    <span>Evidence {idx + 1}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span
                    key={`${item.id}-ev-${idx}`}
                    className="text-xs text-status-error"
                  >
                    Unsafe link blocked
                  </span>
                )
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "ngo",
      header: "NGO & Campaign",
      render: (item) => (
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-ink-900">
            {item.ngo?.organizationName ?? `NGO ${shortIdSuffix(item.ngoProfileId)}`}
          </p>
          <p className="text-xs text-ink-500 line-clamp-1">
            {item.campaign?.title ?? `Campaign ${shortIdSuffix(item.campaignId)}`}
          </p>
        </div>
      ),
    },
    {
      key: "period",
      header: "Reporting Period",
      render: (item) => (
        <div className="whitespace-nowrap text-xs text-ink-700 space-y-0.5">
          <p>{formatShortDate(item.reportingPeriodStart)}</p>
          <p className="text-ink-400">
            to {formatShortDate(item.reportingPeriodEnd)}
          </p>
        </div>
      ),
    },
    {
      key: "funds",
      header: "Funds Summary",
      render: (item) => (
        <div className="whitespace-nowrap text-xs space-y-0.5">
          <p className="font-semibold text-ink-900">
            In: {formatMinorCurrency(item.fundsReceivedMinor, item.currency)}
          </p>
          <p className="text-ink-600">
            Out: {formatMinorCurrency(item.fundsSpentMinor, item.currency)}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => (
        <div className="space-y-1">
          <StatusBadge status={item.verificationStatus} />
          {item.publishedAt && (
            <p className="text-[11px] text-ink-500 whitespace-nowrap">
              Pub. {formatShortDate(item.publishedAt)}
            </p>
          )}
        </div>
      ),
    },
  ];

  const modalConfig = pendingTarget
    ? DECISION_CONFIGS[pendingTarget.decision]
    : null;

  return (
    <div className="space-y-6">
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs leading-relaxed text-tealbrand-700 sm:text-sm"
      >
        <ShieldAlert
          className="mt-0.5 h-4 w-4 shrink-0 text-tealbrand-600"
          aria-hidden="true"
        />
        <p>
          <span className="font-semibold">Privacy & SoD enforced:</span>{" "}
          Private NGO drafts and reports you created are excluded server-side.
          Verifying a report automatically records its publication timestamp on
          the server.
        </p>
      </div>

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

      <div className="rounded-2xl border border-surface-line bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterTabs
            options={STATUS_TABS}
            value={statusFilter}
            onChange={handleStatusChange}
            ariaLabel="Filter impact reports by verification status"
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
      </div>

      <DataTable
        caption="Submitted impact report moderation queue"
        columns={columns}
        data={items}
        keyExtractor={(item) => item.id}
        loading={loading}
        loadingRows={5}
        error={error}
        onRetry={() => void loadQueue()}
        emptyTitle="No submitted impact reports found"
        emptyDescription="No non-draft impact reports match the selected verification status."
        minWidthClassName="min-w-[860px]"
        renderActions={(item) => {
          if (item.verificationStatus !== "PENDING") {
            return (
              <span className="text-xs font-medium text-ink-400">
                Finalized
              </span>
            );
          }
          return (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setDecisionError(null);
                  setPendingTarget({ item, decision: "VERIFIED" });
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-forest-200 bg-forest-50 px-2.5 py-1.5 text-xs font-semibold text-forest-700 transition hover:bg-forest-100 disabled:opacity-45"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Verify</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setDecisionError(null);
                  setPendingTarget({ item, decision: "REJECTED" });
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-45"
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reject</span>
              </button>
            </div>
          );
        }}
      />

      {!error && total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-surface-line bg-white px-4 py-3 text-xs text-ink-600 sm:flex-row sm:px-5">
          <p>
            Page <span className="font-semibold text-ink-900">{page}</span> of{" "}
            <span className="font-semibold text-ink-900">
              {Math.max(1, totalPages)}
            </span>{" "}
            · <span className="font-semibold text-ink-900">{total}</span>{" "}
            {total === 1 ? "report" : "reports"}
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

      {modalConfig && pendingTarget && (
        <ConfirmDecisionModal
          open={true}
          title={modalConfig.title}
          description={modalConfig.description}
          actionLabel={modalConfig.actionLabel}
          tone={modalConfig.tone}
          showNotes={false}
          isSubmitting={submitting}
          error={decisionError}
          onConfirm={handleConfirmDecision}
          onClose={() => {
            if (!submitting) {
              setPendingTarget(null);
              setDecisionError(null);
            }
          }}
        />
      )}
    </div>
  );
}
