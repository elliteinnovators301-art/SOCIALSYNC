"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSearch,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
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
import {
  formatMinorCurrency,
  formatShortDate,
  humanizeLabel,
} from "@/lib/format";
import { moderatorApi } from "../services/moderator.api";
import {
  classifyModerationError,
  isSafeDocumentUrl,
} from "../services/moderator.errors";
import type {
  ExpenseDecision,
  ExpenseVerificationStatus,
  ModerationExpenseListItem,
} from "../types/moderator.types";

type StatusFilterValue = "ALL" | ExpenseVerificationStatus;

const STATUS_TABS: readonly FilterTabOption<StatusFilterValue>[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "VERIFIED", label: "Verified" },
  { value: "REJECTED", label: "Rejected" },
];

const DECISION_CONFIGS: Readonly<
  Record<
    ExpenseDecision,
    { title: string; description: string; actionLabel: string; tone: ConfirmDecisionTone }
  >
> = {
  VERIFIED: {
    title: "Verify campaign expense",
    description:
      "Confirm this active campaign expense submission. This action is audited and notifies the submitter. The backend does not accept notes on this endpoint.",
    actionLabel: "Confirm Verification",
    tone: "forest",
  },
  REJECTED: {
    title: "Reject campaign expense",
    description:
      "Reject this active campaign expense submission. This action is audited and notifies the submitter. The backend does not accept notes on this endpoint.",
    actionLabel: "Confirm Rejection",
    tone: "danger",
  },
};

const PAGE_SIZE = 10;

interface ReceiptState {
  expenseId: string;
  loading: boolean;
  receiptUrl: string | null;
  loaded: boolean;
  error: string | null;
}

function shortIdSuffix(id: string): string {
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export function ExpenseVerification() {
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>("PENDING");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ModerationExpenseListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [receiptState, setReceiptState] = useState<ReceiptState | null>(null);

  const [pendingTarget, setPendingTarget] = useState<{
    item: ModerationExpenseListItem;
    decision: ExpenseDecision;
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
      const res = await moderatorApi.listExpenses({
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
        setError("Unexpected response format from expense verification queue.");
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

  /**
   * Audited on-demand receipt fetch: triggered strictly by explicit user click.
   * Never preloaded in list requests and never logged to console.
   */
  async function handleViewReceipt(expenseId: string) {
    setReceiptState({
      expenseId,
      loading: true,
      receiptUrl: null,
      loaded: false,
      error: null,
    });
    try {
      const res = await moderatorApi.getExpenseReceipt(expenseId);
      setReceiptState({
        expenseId,
        loading: false,
        receiptUrl: res.data?.receiptUrl ?? null,
        loaded: true,
        error: null,
      });
    } catch (err) {
      setReceiptState({
        expenseId,
        loading: false,
        receiptUrl: null,
        loaded: false,
        error: classifyModerationError(err).message,
      });
    }
  }

  async function handleConfirmDecision() {
    if (!pendingTarget || submitting || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setDecisionError(null);
    setSuccessMessage(null);

    try {
      await moderatorApi.verifyExpense(pendingTarget.item.id, {
        decision: pendingTarget.decision,
      });
      setSuccessMessage(
        `Expense ${shortIdSuffix(pendingTarget.item.id)} marked as ${pendingTarget.decision}.`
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

  const columns: DataTableColumn<ModerationExpenseListItem>[] = [
    {
      key: "expense",
      header: "Expense & Campaign",
      render: (item) => (
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold text-ink-900">
            {item.campaign?.title ?? `Campaign ${shortIdSuffix(item.campaignId)}`}
          </p>
          <p className="text-xs text-ink-600 line-clamp-2">
            {humanizeLabel(item.category)} — {item.description}
          </p>
          <p className="font-mono text-[11px] text-ink-400">
            ID {shortIdSuffix(item.id)}
            {item.vendorName ? ` · Vendor: ${item.vendorName}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "ngo",
      header: "NGO",
      render: (item) => (
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-ink-900">
            {item.ngo?.organizationName ?? `NGO ${shortIdSuffix(item.ngoProfileId)}`}
          </p>
          {item.ngo && <StatusBadge status={item.ngo.verificationStatus} />}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (item) => (
        <span className="whitespace-nowrap font-bold text-ink-900">
          {formatMinorCurrency(item.amountMinor, item.currency)}
        </span>
      ),
    },
    {
      key: "expenseDate",
      header: "Date",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(item.expenseDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <StatusBadge status={item.verificationStatus} />,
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
          <span className="font-semibold">Audited privacy notice:</span>{" "}
          Expenses you submitted and voided records are excluded from this queue.
          Receipt URLs and submitter IDs are masked in list responses — click{" "}
          <span className="font-semibold">View receipt</span> to perform an
          audited on-demand fetch.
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

      {/* Audited on-demand receipt panel */}
      {receiptState && (
        <div
          role="region"
          aria-label="Expense receipt viewer"
          className="flex flex-col gap-3 rounded-2xl border border-surface-line bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Audited Receipt Access · Expense {shortIdSuffix(receiptState.expenseId)}
            </p>
            {receiptState.loading ? (
              <p className="flex items-center gap-2 text-sm text-ink-600">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Requesting authorized receipt…</span>
              </p>
            ) : receiptState.error ? (
              <p
                role="alert"
                className="flex items-center gap-2 text-sm text-status-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{receiptState.error}</span>
              </p>
            ) : receiptState.loaded && !receiptState.receiptUrl ? (
              <p className="text-sm text-ink-600">
                No receipt was uploaded for this expense.
              </p>
            ) : receiptState.receiptUrl &&
              isSafeDocumentUrl(receiptState.receiptUrl) ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium text-ink-900">
                  Receipt retrieved (access recorded in platform audit log).
                </span>
                <a
                  href={receiptState.receiptUrl.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-forest-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-700"
                >
                  <span>Open receipt</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            ) : (
              <p className="text-sm text-status-error">
                Unsafe receipt URL was blocked.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setReceiptState(null)}
            aria-label="Close receipt viewer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center self-end rounded-lg text-ink-500 transition hover:bg-surface-soft hover:text-ink-900 sm:self-center"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-surface-line bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterTabs
            options={STATUS_TABS}
            value={statusFilter}
            onChange={handleStatusChange}
            ariaLabel="Filter expenses by verification status"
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
        caption="Campaign expense verification queue"
        columns={columns}
        data={items}
        keyExtractor={(item) => item.id}
        loading={loading}
        loadingRows={5}
        error={error}
        onRetry={() => void loadQueue()}
        emptyTitle="No expenses found"
        emptyDescription="No active campaign expenses match the selected verification status."
        minWidthClassName="min-w-[840px]"
        renderActions={(item) => (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleViewReceipt(item.id)}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft"
            >
              <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View receipt</span>
            </button>
            {item.verificationStatus === "PENDING" && (
              <>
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
              </>
            )}
          </div>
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
            {total === 1 ? "expense" : "expenses"}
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
