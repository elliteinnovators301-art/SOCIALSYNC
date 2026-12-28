"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import {
  FilterTabs,
  type FilterTabOption,
} from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatShortDate } from "@/lib/format";
import type { VerificationStatus } from "@/types/public.types";
import { moderatorApi } from "../services/moderator.api";
import { classifyModerationError } from "../services/moderator.errors";
import type { ModerationNgoListItem } from "../types/moderator.types";

type StatusFilterValue = "ALL" | VerificationStatus;

const STATUS_TABS: readonly FilterTabOption<StatusFilterValue>[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "VERIFIED", label: "Verified" },
  { value: "REJECTED", label: "Rejected" },
  { value: "SUSPENDED", label: "Suspended" },
];

const PAGE_SIZE = 10;

export function NgoVerificationQueue() {
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>("PENDING");
  const [cityInput, setCityInput] = useState("");
  const [appliedCity, setAppliedCity] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ModerationNgoListItem[]>([]);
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
      const res = await moderatorApi.listNgos({
        page,
        limit: PAGE_SIZE,
        verificationStatus: statusFilter === "ALL" ? undefined : statusFilter,
        city: appliedCity || undefined,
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
        setError("Unexpected response format from NGO moderation queue.");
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
  }, [page, statusFilter, appliedCity]);

  useEffect(() => {
    void loadQueue();
    return () => {
      reqIdRef.current += 1;
    };
  }, [loadQueue]);

  function handleStatusChange(next: StatusFilterValue) {
    setStatusFilter(next);
    setPage(1);
  }

  function handleCitySubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedCity(cityInput.trim());
    setPage(1);
  }

  function handleClearCity() {
    setCityInput("");
    setAppliedCity("");
    setPage(1);
  }

  const columns: DataTableColumn<ModerationNgoListItem>[] = [
    {
      key: "organization",
      header: "NGO",
      render: (item) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-900">{item.organizationName}</p>
          <p className="font-mono text-xs text-ink-500">
            {item.registrationNumber}
          </p>
        </div>
      ),
    },
    {
      key: "location",
      header: "Location",
      render: (item) => (
        <span className="whitespace-nowrap text-sm text-ink-700">
          {item.address.city}, {item.address.state}, {item.address.country}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <StatusBadge status={item.verificationStatus} />,
    },
    {
      key: "createdAt",
      header: "Created",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(item.createdAt)}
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
          This queue lists all matching NGOs, including any you created. Opening
          a self-created NGO allows viewing its record, but attempting a
          verification decision will be blocked by the server.
        </p>
      </div>

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-surface-line bg-white p-4 space-y-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterTabs
            options={STATUS_TABS}
            value={statusFilter}
            onChange={handleStatusChange}
            ariaLabel="Filter NGOs by verification status"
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

        <form
          onSubmit={handleCitySubmit}
          className="flex flex-col gap-2.5 border-t border-surface-line pt-4 sm:flex-row sm:items-center"
        >
          <label
            htmlFor="ngo-city-filter"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>City</span>
          </label>
          <input
            id="ngo-city-filter"
            type="text"
            value={cityInput}
            onChange={(e) => setCityInput(e.target.value)}
            maxLength={80}
            placeholder="Exact city name (e.g., Pune)"
            className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20 sm:max-w-xs"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-700"
            >
              Apply filter
            </button>
            {appliedCity && (
              <button
                type="button"
                onClick={handleClearCity}
                className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft"
              >
                Clear
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Table */}
      <DataTable
        caption="NGO verification moderation queue"
        columns={columns}
        data={items}
        keyExtractor={(item) => item.id}
        loading={loading}
        loadingRows={6}
        error={error}
        onRetry={() => void loadQueue()}
        emptyTitle="No matching NGOs found"
        emptyDescription="No NGO profiles match the selected verification status and city filters."
        renderActions={(item) => (
          <Link
            href={`/moderator/ngos/${encodeURIComponent(item.id)}`}
            className="inline-flex items-center justify-center rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-1.5 text-xs font-semibold text-forest-700 transition hover:bg-forest-100"
          >
            Review
          </Link>
        )}
      />

      {/* Pagination */}
      {!error && total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-surface-line bg-white px-4 py-3 text-xs text-ink-600 sm:flex-row sm:px-5">
          <p>
            Page <span className="font-semibold text-ink-900">{page}</span> of{" "}
            <span className="font-semibold text-ink-900">
              {Math.max(1, totalPages)}
            </span>{" "}
            · <span className="font-semibold text-ink-900">{total}</span>{" "}
            {total === 1 ? "record" : "records"}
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
