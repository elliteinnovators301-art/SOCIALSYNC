"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs, type FilterTabOption } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import {
  formatMinorCurrency,
  formatShortDate,
  humanizeLabel,
} from "@/lib/format";
import type { PublicCampaignDto } from "@/types/public.types";
import { donorApi } from "../services/donor.api";
import type { DonationStatus, DonorDonationDto } from "../types/donor.types";
import { SandboxNoticeBanner } from "./SandboxNoticeBanner";

type StatusFilter = "" | DonationStatus;

const STATUS_TABS: readonly FilterTabOption<StatusFilter>[] = [
  { value: "", label: "All Donations" },
  { value: "SUCCEEDED", label: "Successful" },
  { value: "PENDING", label: "Pending" },
  { value: "FAILED", label: "Failed" },
  { value: "REVERSED", label: "Reversed" },
];

export function DonationHistory() {
  const [status, setStatus] = useState<StatusFilter>("");
  const [campaignId, setCampaignId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [campaigns, setCampaigns] = useState<PublicCampaignDto[]>([]);
  const [donations, setDonations] = useState<DonorDonationDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    publicApi
      .listCampaigns({ limit: 100 })
      .then((res) => {
        if (active && res.data) setCampaigns(res.data.items);
      })
      .catch(() => {
        // Non-blocking: campaign dropdown simply stays empty.
      });
    return () => {
      active = false;
    };
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (fromDate && toDate && toDate < fromDate) {
      setError("End date must be on or after the start date.");
      setLoading(false);
      return;
    }

    try {
      const res = await donorApi.listMyDonations({
        page,
        limit: 10,
        status,
        campaignId: campaignId || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate ? `${toDate}T23:59:59.999Z` : undefined,
        sortBy: "donationDate",
        sortOrder: "desc",
      });
      if (res.data) {
        setDonations(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
        setTotalCount(res.data.pagination.total);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, status, campaignId, fromDate, toDate]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function handleReset() {
    setStatus("");
    setCampaignId("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  const columns: DataTableColumn<DonorDonationDto>[] = [
    {
      key: "campaign",
      header: "Campaign / NGO",
      render: (item) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-900 line-clamp-1">
            {item.campaign?.title ?? "Campaign"}
          </p>
          <p className="text-xs text-ink-500 line-clamp-1">
            {item.ngo?.organizationName ?? "Verified NGO"}
            {item.isAnonymous && " · Anonymous"}
          </p>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (item) => (
        <span className="text-xs font-medium text-ink-700 whitespace-nowrap">
          {humanizeLabel(item.donationType)}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (item) => (
        <span className="text-xs text-ink-600 whitespace-nowrap">
          {formatShortDate(item.donationDate)}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (item) => (
        <span className="font-bold text-ink-900 whitespace-nowrap">
          {formatMinorCurrency(item.amountMinor, item.currency)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <StatusBadge status={item.status} />,
    },
  ];

  return (
    <div className="space-y-6">
      <SandboxNoticeBanner compact />

      <section className="rounded-2xl border border-surface-line bg-white p-5 space-y-4">
        <FilterTabs
          ariaLabel="Filter donations by status"
          options={STATUS_TABS}
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label
              htmlFor="history-campaign"
              className="text-xs font-semibold text-ink-500"
            >
              Campaign
            </label>
            <select
              id="history-campaign"
              value={campaignId}
              onChange={(e) => {
                setCampaignId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
            >
              <option value="">All Campaigns</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="history-from"
              className="text-xs font-semibold text-ink-500"
            >
              From Date
            </label>
            <input
              id="history-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="history-to"
              className="text-xs font-semibold text-ink-500"
            >
              To Date
            </label>
            <input
              id="history-to"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm font-semibold text-ink-700 transition hover:bg-surface-line/60"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          </div>
        </div>

        <p className="border-t border-surface-line pt-3 text-xs text-ink-500">
          {loading
            ? "Loading donations…"
            : `${totalCount} donation${totalCount === 1 ? "" : "s"} found`}
        </p>
      </section>

      <DataTable
        caption="Your sandbox donation history"
        columns={columns}
        data={donations}
        keyExtractor={(item) => item.id}
        loading={loading}
        error={error}
        onRetry={() => void loadHistory()}
        emptyTitle="No donations match your filters"
        emptyDescription="Try adjusting your status, campaign, or date range filters — or explore active campaigns to make a simulated donation."
        emptyAction={
          <button
            type="button"
            onClick={handleReset}
            className="rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
          >
            Clear Filters
          </button>
        }
        renderActions={(item) => (
          <Link
            href={`/donor/donations/${item.id}`}
            className="inline-flex items-center rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-forest-700 transition hover:border-forest-600 hover:bg-forest-50"
          >
            View Receipt
          </Link>
        )}
      />

      {!loading && !error && (
        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={(next) => {
            setPage(next);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
    </div>
  );
}
