"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatMinorCurrency, formatShortDate } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { TenantDonationDto } from "../types/ngo.types";

const STATUS_TABS = [
  { value: "ALL", label: "All" },
  { value: "SUCCEEDED", label: "Succeeded" },
  { value: "PENDING", label: "Pending" },
  { value: "FAILED", label: "Failed" },
  { value: "REVERSED", label: "Reversed" },
];

export function DonationManagement() {
  const { activeNgoId } = useNgoWorkspace();
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [donations, setDonations] = useState<TenantDonationDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDonations = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ngoApi.listDonations(activeNgoId, {
        page,
        limit: 10,
        status: status === "ALL" ? undefined : status,
      });
      if (res.data) {
        setDonations(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, page, status]);

  useEffect(() => {
    void loadDonations();
  }, [loadDonations]);

  const succeededTotalMinor = donations
    .filter((d) => d.status === "SUCCEEDED")
    .reduce((sum, d) => sum + d.amountMinor, 0);

  const columns: DataTableColumn<TenantDonationDto>[] = [
    {
      key: "donor",
      header: "Donor",
      render: (d) => (
        <div>
          <p className="font-semibold text-ink-900">
            {d.isAnonymous ? "Anonymous Donor" : d.donorDisplayName ?? "Supporter"}
          </p>
          {d.isAnonymous && (
            <p className="text-[11px] text-ink-500">Identity masked by policy</p>
          )}
        </div>
      ),
    },
    {
      key: "campaign",
      header: "Campaign",
      render: (d) => (
        <span className="text-sm text-ink-700">
          {d.campaign?.title ?? `Campaign #${d.campaignId.slice(-6)}`}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (d) => (
        <span className="font-bold text-ink-900">
          {formatMinorCurrency(d.amountMinor, d.currency)}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (d) => (
        <span className="text-xs text-ink-500 whitespace-nowrap">
          {formatShortDate(d.donationDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (d) => <StatusBadge status={d.status} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs text-tealbrand-700">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <strong>Sandbox Ledger &amp; Privacy Guarantee:</strong> Totals exclude
          failed and reversed payments. Donors who selected anonymity are masked
          automatically across tenant views.
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          ariaLabel="Donation status filter"
          options={STATUS_TABS}
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />
        <div className="rounded-xl border border-surface-line bg-white px-4 py-2 text-xs text-ink-600">
          Succeeded (this page):{" "}
          <strong className="text-forest-700">
            {formatMinorCurrency(succeededTotalMinor, "INR")}
          </strong>
        </div>
      </div>

      <DataTable
        caption="NGO sandbox donations ledger"
        columns={columns}
        data={donations}
        keyExtractor={(d, i) => d.id ?? d._id ?? String(i)}
        loading={loading}
        error={error}
        onRetry={() => void loadDonations()}
        emptyTitle="No donations found"
        emptyDescription="No sandbox donations match the current filter."
      />

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      )}
    </div>
  );
}
