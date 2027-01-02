"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Lock,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge, type StatusTone } from "@/components/common/StatusBadge";
import { humanizeLabel } from "@/lib/format";
import { moderatorApi } from "../services/moderator.api";
import { classifyModerationError } from "../services/moderator.errors";
import type { PlatformAuditLogItem } from "../types/moderator.types";

const KNOWN_ACTIONS: readonly string[] = [
  "NGO_VERIFICATION_VERIFIED",
  "NGO_VERIFICATION_REJECTED",
  "NGO_VERIFICATION_SUSPENDED",
  "NGO_VERIFICATION_SUBMITTED",
  "NGO_CREATED",
  "NGO_PROFILE_UPDATED",
  "NGO_ARCHIVED",
  "CAMPAIGN_MODERATED_APPROVED",
  "CAMPAIGN_MODERATED_REJECTED",
  "CAMPAIGN_CREATED",
  "CAMPAIGN_SUBMITTED",
  "CAMPAIGN_PUBLISHED",
  "FULFILLMENT_VERIFIED",
  "FULFILLMENT_DISPUTED",
  "FULFILLMENT_REJECTED",
  "CAMPAIGN_EXPENSE_VERIFIED",
  "CAMPAIGN_EXPENSE_REJECTED",
  "CAMPAIGN_EXPENSE_VOIDED",
  "EXPENSE_RECEIPT_ACCESSED",
  "IMPACT_REPORT_VERIFIED",
  "IMPACT_REPORT_REJECTED",
  "IMPACT_REPORT_SUBMITTED",
  "DONATION_REVERSED",
  "DONATION_IDENTITY_UNMASKED",
  "USER_ACCOUNT_STATUS_UPDATED",
  "USER_PLATFORM_ROLE_UPDATED",
];

const KNOWN_ENTITY_TYPES: readonly string[] = [
  "NGOProfile",
  "Campaign",
  "RequirementFulfillment",
  "CampaignExpense",
  "ImpactReport",
  "Donation",
  "User",
  "NGORequirement",
  "NGOMembership",
  "ConsentRecord",
];

const PAGE_SIZE = 20;
const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

/** Strictly allow-listed safe metadata keys rendered as read-only summaries. */
const SAFE_METADATA_KEYS: readonly string[] = [
  "previousStatus",
  "newStatus",
  "previousRole",
  "newRole",
  "decision",
  "accessScope",
  "reason",
  "fulfilledQuantity",
  "documentCount",
  "currency",
  "ngoProfileId",
  "campaignId",
  "requirementId",
];

const METADATA_LABELS: Readonly<Record<string, string>> = {
  previousStatus: "Previous Status",
  newStatus: "New Status",
  previousRole: "Previous Role",
  newRole: "New Role",
  decision: "Decision",
  accessScope: "Access Scope",
  reason: "Reason",
  fulfilledQuantity: "Fulfilled Quantity",
  documentCount: "Documents",
  currency: "Currency",
  ngoProfileId: "NGO",
  campaignId: "Campaign",
  requirementId: "Requirement",
};

const ID_METADATA_KEYS = new Set(["ngoProfileId", "campaignId", "requirementId"]);

function shortIdSuffix(id: string | undefined): string | null {
  if (!id) return null;
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

function resolveAuditTone(action: string): StatusTone {
  const upper = action.toUpperCase();
  if (
    upper.includes("VERIFIED") ||
    upper.includes("APPROVED") ||
    upper.includes("CONFIRMED")
  ) {
    return "success";
  }
  if (
    upper.includes("REJECTED") ||
    upper.includes("SUSPENDED") ||
    upper.includes("REVERSED") ||
    upper.includes("VOIDED") ||
    upper.includes("ARCHIVED")
  ) {
    return "error";
  }
  if (upper.includes("DISPUTED") || upper.includes("UNMASKED")) {
    return "warning";
  }
  if (
    upper.includes("ACCESSED") ||
    upper.includes("SUBMITTED") ||
    upper.includes("UPDATED")
  ) {
    return "info";
  }
  return "neutral";
}

function formatAuditTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function summarizeSafeMetadata(metadata: Record<string, unknown>): string[] {
  const parts: string[] = [];
  for (const key of SAFE_METADATA_KEYS) {
    const val = metadata[key];
    if (val === undefined || val === null || val === "") continue;
    if (typeof val !== "string" && typeof val !== "number" && typeof val !== "boolean") {
      continue;
    }
    const str = String(val);
    // Double defense: never surface pre-redacted placeholders or overly long strings
    if (str === "[REDACTED]" || str === "[MAX_DEPTH]") continue;
    // Privacy-by-default: never render free-text user-supplied `reason` content
    if (key === "reason") {
      if (str.trim().length > 0) {
        parts.push("Reason: Recorded");
      }
      continue;
    }
    const formatted = ID_METADATA_KEYS.has(key)
      ? shortIdSuffix(str) ?? str
      : str.length > 80
        ? `${str.slice(0, 80)}…`
        : str;
    const label = METADATA_LABELS[key] ?? humanizeLabel(key);
    parts.push(`${label}: ${formatted}`);
  }
  return parts;
}

export function AuditLogExplorer() {
  const [actionInput, setActionInput] = useState("");
  const [entityInput, setEntityInput] = useState("");
  const [ngoIdInput, setNgoIdInput] = useState("");
  const [actorIdInput, setActorIdInput] = useState("");
  const [entityIdInput, setEntityIdInput] = useState("");
  const [fromDateInput, setFromDateInput] = useState("");
  const [toDateInput, setToDateInput] = useState("");
  const [filterError, setFilterError] = useState<string | null>(null);

  const [appliedAction, setAppliedAction] = useState("");
  const [appliedEntityType, setAppliedEntityType] = useState("");
  const [appliedNgoProfileId, setAppliedNgoProfileId] = useState("");
  const [appliedActorUserId, setAppliedActorUserId] = useState("");
  const [appliedEntityId, setAppliedEntityId] = useState("");
  const [appliedFromDate, setAppliedFromDate] = useState("");
  const [appliedToDate, setAppliedToDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<PlatformAuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reqIdRef = useRef(0);

  const loadLogs = useCallback(async () => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);
    setError(null);

    try {
      const res = await moderatorApi.listAuditLogs({
        page,
        limit: PAGE_SIZE,
        sortBy: "timestamp",
        sortOrder,
        action: appliedAction || undefined,
        entityType: appliedEntityType || undefined,
        ngoProfileId: appliedNgoProfileId || undefined,
        actorUserId: appliedActorUserId || undefined,
        entityId: appliedEntityId || undefined,
        fromDate: appliedFromDate ? new Date(`${appliedFromDate}T00:00:00.000Z`).toISOString() : undefined,
        toDate: appliedToDate ? new Date(`${appliedToDate}T23:59:59.999Z`).toISOString() : undefined,
      });

      if (reqIdRef.current !== reqId) return;

      if (!res.data) {
        setItems([]);
        setTotal(0);
        setTotalPages(0);
        setHasNextPage(false);
        setHasPrevPage(false);
        setError("Unexpected response format from platform audit log API.");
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
  }, [page, sortOrder, appliedAction, appliedEntityType, appliedNgoProfileId]);

  useEffect(() => {
    void loadLogs();
    return () => {
      reqIdRef.current += 1;
    };
  }, [loadLogs]);

  function handleApplyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedNgo = ngoIdInput.trim();
    const trimmedActor = actorIdInput.trim();
    const trimmedEntityId = entityIdInput.trim();
    if (trimmedNgo && !OBJECT_ID_REGEX.test(trimmedNgo)) {
      setFilterError("NGO Profile ID must be a valid 24-character hex ObjectId.");
      return;
    }
    if (trimmedActor && !OBJECT_ID_REGEX.test(trimmedActor)) {
      setFilterError("Actor User ID must be a valid 24-character hex ObjectId.");
      return;
    }
    if (trimmedEntityId && !OBJECT_ID_REGEX.test(trimmedEntityId)) {
      setFilterError("Entity ID must be a valid 24-character hex ObjectId.");
      return;
    }
    if (fromDateInput && toDateInput && toDateInput < fromDateInput) {
      setFilterError("To date must be on or after From date.");
      return;
    }
    setFilterError(null);
    setAppliedAction(actionInput.trim());
    setAppliedEntityType(entityInput.trim());
    setAppliedNgoProfileId(trimmedNgo);
    setAppliedActorUserId(trimmedActor);
    setAppliedEntityId(trimmedEntityId);
    setAppliedFromDate(fromDateInput);
    setAppliedToDate(toDateInput);
    setPage(1);
  }

  function handleClearFilters() {
    setActionInput("");
    setEntityInput("");
    setNgoIdInput("");
    setActorIdInput("");
    setEntityIdInput("");
    setFromDateInput("");
    setToDateInput("");
    setFilterError(null);
    setAppliedAction("");
    setAppliedEntityType("");
    setAppliedNgoProfileId("");
    setAppliedActorUserId("");
    setAppliedEntityId("");
    setAppliedFromDate("");
    setAppliedToDate("");
    setSortOrder("desc");
    setPage(1);
  }

  const hasActiveFilters = Boolean(
    appliedAction ||
      appliedEntityType ||
      appliedNgoProfileId ||
      appliedActorUserId ||
      appliedEntityId ||
      appliedFromDate ||
      appliedToDate ||
      sortOrder !== "desc"
  );

  const columns: DataTableColumn<PlatformAuditLogItem>[] = [
    {
      key: "action",
      header: "Action",
      render: (item) => (
        <StatusBadge
          status={item.action}
          label={humanizeLabel(item.action)}
          tone={resolveAuditTone(item.action)}
        />
      ),
    },
    {
      key: "entity",
      header: "Entity",
      render: (item) => {
        const suffix = shortIdSuffix(item.entityId);
        return (
          <div className="min-w-0">
            <p className="font-semibold text-ink-900 whitespace-nowrap">
              {item.entityType}
            </p>
            {suffix && (
              <p className="font-mono text-[11px] text-ink-400">{suffix}</p>
            )}
          </div>
        );
      },
    },
    {
      key: "actor",
      header: "Actor",
      render: (item) => {
        const roleLabel = item.actorRole
          ? humanizeLabel(item.actorRole)
          : "System";
        const suffix = shortIdSuffix(item.actorUserId);
        return (
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-900 whitespace-nowrap">
              {item.actorName ?? roleLabel}
            </p>
            <p className="text-[11px] text-ink-500 whitespace-nowrap">
              {item.actorName ? roleLabel : ""}
              {item.actorName && suffix ? " · " : ""}
              {suffix && <span className="font-mono text-ink-400">{suffix}</span>}
            </p>
          </div>
        );
      },
    },
    {
      key: "timestamp",
      header: "Timestamp",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatAuditTimestamp(item.timestamp)}
        </span>
      ),
    },
    {
      key: "metadata",
      header: "Summary",
      render: (item) => {
        const summaryParts = summarizeSafeMetadata(item.metadata);
        if (summaryParts.length === 0) {
          return <span className="text-xs text-ink-400">—</span>;
        }
        return (
          <p className="max-w-xs text-xs leading-relaxed text-ink-600">
            {summaryParts.join(" · ")}
          </p>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs leading-relaxed text-tealbrand-700 sm:text-sm"
      >
        <Lock
          className="mt-0.5 h-4 w-4 shrink-0 text-tealbrand-600"
          aria-hidden="true"
        />
        <p>
          <span className="font-semibold">
            Read-only Platform Audit Logs:
          </span>{" "}
          This log records platform-wide immutable events (including NGO,
          campaign, donation, user-management, and moderation actions). IP
          addresses and raw metadata objects are intentionally hidden from this
          view.
        </p>
      </div>

      {/* Filters toolbar */}
      <form
        onSubmit={handleApplyFilters}
        className="rounded-2xl border border-surface-line bg-white p-4 space-y-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exact Filters</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"));
                setPage(1);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft"
            >
              <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sortOrder === "desc" ? "Newest first" : "Oldest first"}</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor="audit-action-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              Action
            </label>
            <input
              id="audit-action-filter"
              type="text"
              list="known-audit-actions"
              value={actionInput}
              onChange={(e) => setActionInput(e.target.value)}
              maxLength={100}
              placeholder="e.g., NGO_VERIFICATION_VERIFIED"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
            <datalist id="known-audit-actions">
              {KNOWN_ACTIONS.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="audit-entity-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              Entity Type
            </label>
            <input
              id="audit-entity-filter"
              type="text"
              list="known-audit-entities"
              value={entityInput}
              onChange={(e) => setEntityInput(e.target.value)}
              maxLength={80}
              placeholder="e.g., NGOProfile"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
            <datalist id="known-audit-entities">
              {KNOWN_ENTITY_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="audit-ngo-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              NGO Profile ID
            </label>
            <input
              id="audit-ngo-filter"
              type="text"
              value={ngoIdInput}
              onChange={(e) => {
                setNgoIdInput(e.target.value);
                if (filterError) setFilterError(null);
              }}
              maxLength={24}
              placeholder="24-char ObjectId"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 font-mono text-xs text-ink-900 placeholder:font-sans placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="audit-actor-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              Actor User ID
            </label>
            <input
              id="audit-actor-filter"
              type="text"
              value={actorIdInput}
              onChange={(e) => {
                setActorIdInput(e.target.value);
                if (filterError) setFilterError(null);
              }}
              maxLength={24}
              placeholder="24-char ObjectId"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 font-mono text-xs text-ink-900 placeholder:font-sans placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="audit-entity-id-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              Entity ID
            </label>
            <input
              id="audit-entity-id-filter"
              type="text"
              value={entityIdInput}
              onChange={(e) => {
                setEntityIdInput(e.target.value);
                if (filterError) setFilterError(null);
              }}
              maxLength={24}
              placeholder="24-char ObjectId"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 font-mono text-xs text-ink-900 placeholder:font-sans placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="audit-from-date"
              className="block text-xs font-semibold text-ink-700"
            >
              From Date
            </label>
            <input
              id="audit-from-date"
              type="date"
              value={fromDateInput}
              onChange={(e) => {
                setFromDateInput(e.target.value);
                if (filterError) setFilterError(null);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="audit-to-date"
              className="block text-xs font-semibold text-ink-700"
            >
              To Date
            </label>
            <input
              id="audit-to-date"
              type="date"
              value={toDateInput}
              onChange={(e) => {
                setToDateInput(e.target.value);
                if (filterError) setFilterError(null);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
        </div>

        {filterError && (
          <p role="alert" className="text-xs font-medium text-status-error">
            {filterError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-700"
          >
            Apply filters
          </button>
          {(hasActiveFilters ||
            actionInput ||
            entityInput ||
            ngoIdInput ||
            actorIdInput ||
            entityIdInput ||
            fromDateInput ||
            toDateInput) && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft"
            >
              Clear filters
            </button>
          )}
        </div>
      </form>

      <DataTable
        caption="Platform audit log records"
        columns={columns}
        data={items}
        keyExtractor={(item) => item.id}
        loading={loading}
        loadingRows={8}
        error={error}
        onRetry={() => void loadLogs()}
        emptyTitle="No platform audit logs found"
        emptyDescription="No audit events match the selected filters."
        minWidthClassName="min-w-[820px]"
      />

      {!error && total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-surface-line bg-white px-4 py-3 text-xs text-ink-600 sm:flex-row sm:px-5">
          <p>
            Page <span className="font-semibold text-ink-900">{page}</span> of{" "}
            <span className="font-semibold text-ink-900">
              {Math.max(1, totalPages)}
            </span>{" "}
            · <span className="font-semibold text-ink-900">{total}</span>{" "}
            {total === 1 ? "event" : "events"}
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
