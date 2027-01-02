"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { TenantRequirementDto } from "../types/ngo.types";

const STATUS_TABS = [
  { value: "ALL", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "PARTIALLY_FULFILLED", label: "Partial" },
  { value: "FULFILLED", label: "Fulfilled" },
  { value: "CANCELLED", label: "Cancelled" },
];

export function RequirementsManagement() {
  const { activeNgoId } = useNgoWorkspace();
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [requirements, setRequirements] = useState<TenantRequirementDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ngoApi.listRequirements(activeNgoId, {
        page,
        limit: 10,
        status: status === "ALL" ? undefined : status,
      });
      if (res.data) {
        setRequirements(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, page, status]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const columns: DataTableColumn<TenantRequirementDto>[] = [
    {
      key: "resource",
      header: "Requirement",
      render: (r) => (
        <div>
          <p className="font-semibold text-ink-900">{r.resourceName}</p>
          <p className="text-xs text-ink-500">
            {humanizeLabel(r.category)} · {r.location.city}
          </p>
        </div>
      ),
    },
    {
      key: "shortage",
      header: "Progress & Shortage",
      render: (r) => {
        const covered = r.onHandQuantity + r.fulfilledQuantity;
        const pct =
          r.requiredQuantity > 0
            ? Math.min(100, Math.round((covered / r.requiredQuantity) * 100))
            : 0;
        return (
          <div className="w-40 space-y-1">
            <ProgressBar percent={pct} tone="teal" />
            <p className="text-[11px] text-ink-600">
              Shortage: <strong className="text-coral-600">{r.shortageQuantity}</strong>{" "}
              / {r.requiredQuantity} {r.unit}
            </p>
          </div>
        );
      },
    },
    {
      key: "urgency",
      header: "Urgency",
      render: (r) => <StatusBadge status={r.urgency} showIcon={false} />,
    },
    {
      key: "by",
      header: "Required By",
      render: (r) => (
        <span className="text-xs text-ink-600 whitespace-nowrap">
          {formatShortDate(r.requiredByDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.status} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          ariaLabel="Requirement status filter"
          options={STATUS_TABS}
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />
        <Link
          href="/ngo/requirements/new"
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
        >
          <Plus className="h-4 w-4" />
          <span>Create Requirement</span>
        </Link>
      </div>

      <DataTable
        caption="NGO resource requirements"
        columns={columns}
        data={requirements}
        keyExtractor={(r) => r._id}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        emptyTitle="No requirements tracked yet"
        emptyDescription="Create a requirement so donors and partner NGOs can help close critical supply shortages."
        renderActions={(r) => (
          <div className="inline-flex items-center gap-1.5">
            {(r.status === "OPEN" || r.status === "PARTIALLY_FULFILLED") &&
              r.shortageQuantity > 0 && (
                <Link
                  href={`/ngo/fulfillments?requirementId=${encodeURIComponent(r._id)}`}
                  className="rounded-lg border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-1 text-xs font-semibold text-tealbrand-700 hover:bg-tealbrand-100"
                >
                  Fulfill
                </Link>
              )}
            <Link
              href={`/ngo/requirements/${r._id}/edit`}
              className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-forest-700 hover:border-forest-600"
            >
              Edit
            </Link>
          </div>
        )}
      />

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      )}
    </div>
  );
}
