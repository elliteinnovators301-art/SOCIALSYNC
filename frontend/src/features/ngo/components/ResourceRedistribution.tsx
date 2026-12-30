"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  ResourceCategory,
  ResourceCondition,
  TenantResourceListingDto,
  TenantResourceRequestDto,
  TenantResourceTransferDto,
} from "../types/ngo.types";

type Tab = "inventory" | "requests" | "transfers";

export function ResourceRedistribution() {
  const { activeNgoId } = useNgoWorkspace();
  const [tab, setTab] = useState<Tab>("inventory");
  const [listings, setListings] = useState<TenantResourceListingDto[]>([]);
  const [requests, setRequests] = useState<TenantResourceRequestDto[]>([]);
  const [transfers, setTransfers] = useState<TenantResourceTransferDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [resourceName, setResourceName] = useState("");
  const [category, setCategory] = useState<ResourceCategory>("FOOD_KITS");
  const [totalQuantity, setTotalQuantity] = useState("50");
  const [unit, setUnit] = useState("units");
  const [condition, setCondition] = useState<ResourceCondition>("NEW");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [country, setCountry] = useState("India");
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const [listRes, reqRes, trRes] = await Promise.all([
        ngoApi.listResourceListings(activeNgoId, { page: 1, limit: 50 }),
        ngoApi.listResourceRequests(activeNgoId, { page: 1, limit: 50 }),
        ngoApi.listResourceTransfers(activeNgoId, { page: 1, limit: 50 }),
      ]);
      setListings(listRes.data?.items ?? []);
      setRequests(reqRes.data?.items ?? []);
      setTransfers(trRes.data?.items ?? []);
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateListing(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await ngoApi.createResourceListing(activeNgoId, {
        category,
        resourceName: resourceName.trim(),
        totalQuantity: Math.max(1, Number(totalQuantity) || 1),
        unit: unit.trim(),
        condition,
        location: {
          city: city.trim(),
          state: stateName.trim(),
          country: country.trim(),
        },
      });
      setShowAdd(false);
      setResourceName("");
      setFeedback("Surplus resource listed successfully.");
      await loadAll();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function decideRequest(id: string, decision: "APPROVED" | "REJECTED") {
    if (!activeNgoId) return;
    setError(null);
    setFeedback(null);
    try {
      await ngoApi.decideResourceRequest(activeNgoId, id, decision);
      setFeedback(`Resource request ${decision.toLowerCase()}.`);
      await loadAll();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    }
  }

  async function advanceTransfer(tr: TenantResourceTransferDto) {
    if (!activeNgoId) return;
    setError(null);
    setFeedback(null);
    try {
      if (tr.receiverNgoProfileId === activeNgoId && tr.status === "DELIVERED") {
        await ngoApi.confirmTransfer(activeNgoId, tr._id, "Confirmed receipt");
        setFeedback("Transfer receipt confirmed.");
      } else if (tr.sourceNgoProfileId === activeNgoId && tr.status === "SCHEDULED") {
        await ngoApi.updateTransferStatus(activeNgoId, tr._id, "IN_TRANSIT");
        setFeedback("Transfer marked IN_TRANSIT.");
      } else if (tr.sourceNgoProfileId === activeNgoId && tr.status === "IN_TRANSIT") {
        await ngoApi.updateTransferStatus(activeNgoId, tr._id, "DELIVERED");
        setFeedback("Transfer marked DELIVERED.");
      }
      await loadAll();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    }
  }

  const listingCols: DataTableColumn<TenantResourceListingDto>[] = [
    {
      key: "name",
      header: "Resource",
      render: (l) => (
        <div>
          <p className="font-semibold text-ink-900">{l.resourceName}</p>
          <p className="text-xs text-ink-500">
            {humanizeLabel(l.category)} · {l.condition}
          </p>
        </div>
      ),
    },
    {
      key: "qty",
      header: "Available / Total",
      render: (l) => (
        <span className="text-sm font-medium">
          <strong>{l.availableQuantity}</strong> / {l.totalQuantity} {l.unit}
        </span>
      ),
    },
    {
      key: "loc",
      header: "Location",
      render: (l) => <span className="text-xs text-ink-600">{l.location.city}</span>,
    },
    { key: "status", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
  ];

  const reqCols: DataTableColumn<TenantResourceRequestDto>[] = [
    {
      key: "id",
      header: "Request / Listing",
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-ink-900">Req #{r._id.slice(-6)}</p>
          <p className="text-ink-500">Listing #{r.resourceListingId.slice(-6)}</p>
        </div>
      ),
    },
    {
      key: "qty",
      header: "Requested Qty",
      render: (r) => <span className="font-bold">{r.requestedQuantity}</span>,
    },
    {
      key: "status",
      header: "Approval",
      render: (r) => <StatusBadge status={r.approvalStatus} />,
    },
  ];

  const trCols: DataTableColumn<TenantResourceTransferDto>[] = [
    {
      key: "id",
      header: "Transfer",
      render: (t) => (
        <span className="text-xs font-semibold">Transfer #{t._id.slice(-6)}</span>
      ),
    },
    {
      key: "qty",
      header: "Quantity",
      render: (t) => <span className="font-bold">{t.quantity}</span>,
    },
    { key: "status", header: "Status", render: (t) => <StatusBadge status={t.status} /> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs<Tab>
          ariaLabel="Resource redistribution tabs"
          value={tab}
          onChange={setTab}
          options={[
            { value: "inventory", label: "Surplus Inventory", count: listings.length },
            { value: "requests", label: "Requests", count: requests.length },
            { value: "transfers", label: "Transfers", count: transfers.length },
          ]}
        />
        {tab === "inventory" && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
          >
            <Plus className="h-4 w-4" />
            <span>{showAdd ? "Close Form" : "List Surplus"}</span>
          </button>
        )}
      </div>

      {feedback && (
        <div role="status" className="rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {feedback}
        </div>
      )}

      {showAdd && tab === "inventory" && (
        <form
          onSubmit={(e) => void handleCreateListing(e)}
          className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
        >
          <h3 className="text-lg font-bold text-ink-900">List Surplus Resource</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              value={resourceName}
              onChange={(e) => setResourceName(e.target.value)}
              placeholder="Resource name *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ResourceCategory)}
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              <option value="FOOD_KITS">Food Kits</option>
              <option value="BLANKETS">Blankets</option>
              <option value="MEDICAL_SUPPLIES">Medical Supplies</option>
              <option value="CLOTHING">Clothing</option>
              <option value="HYGIENE_KITS">Hygiene Kits</option>
              <option value="OTHER">Other</option>
            </select>
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as ResourceCondition)}
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              <option value="NEW">NEW</option>
              <option value="GOOD">GOOD</option>
              <option value="FAIR">FAIR</option>
            </select>
            <input
              type="number"
              min={1}
              required
              value={totalQuantity}
              onChange={(e) => setTotalQuantity(e.target.value)}
              placeholder="Quantity *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Unit (e.g., boxes) *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="State *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Country *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Publish Listing</span>
            </button>
          </div>
        </form>
      )}

      {tab === "inventory" && (
        <DataTable
          caption="Surplus inventory listings"
          columns={listingCols}
          data={listings}
          keyExtractor={(l) => l._id}
          loading={loading}
          error={error}
          onRetry={() => void loadAll()}
          emptyTitle="No surplus listings yet"
          emptyDescription="List available surplus supplies so other verified NGOs can request redistribution."
        />
      )}

      {tab === "requests" && (
        <DataTable
          caption="Inter-NGO resource requests"
          columns={reqCols}
          data={requests}
          keyExtractor={(r) => r._id}
          loading={loading}
          error={error}
          onRetry={() => void loadAll()}
          emptyTitle="No resource requests yet"
          emptyDescription="Incoming and outgoing redistribution requests will appear here."
          renderActions={(r) =>
            r.approvalStatus === "PENDING" && r.sourceNgoProfileId === activeNgoId ? (
              <div className="inline-flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void decideRequest(r._id, "APPROVED")}
                  className="rounded-lg bg-forest-600 px-2.5 py-1 text-xs font-semibold text-white"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => void decideRequest(r._id, "REJECTED")}
                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700"
                >
                  Reject
                </button>
              </div>
            ) : null
          }
        />
      )}

      {tab === "transfers" && (
        <DataTable
          caption="Inter-NGO resource transfers"
          columns={trCols}
          data={transfers}
          keyExtractor={(t) => t._id}
          loading={loading}
          error={error}
          onRetry={() => void loadAll()}
          emptyTitle="No transfers scheduled yet"
          emptyDescription="Approved resource requests generate tracked transfers here."
          renderActions={(t) => {
            const isSource = t.sourceNgoProfileId === activeNgoId;
            const isReceiver = t.receiverNgoProfileId === activeNgoId;
            const label =
              isSource && t.status === "SCHEDULED"
                ? "Dispatch"
                : isSource && t.status === "IN_TRANSIT"
                  ? "Mark Delivered"
                  : isReceiver && t.status === "DELIVERED"
                    ? "Confirm Receipt"
                    : null;
            return label ? (
              <button
                type="button"
                onClick={() => void advanceTransfer(t)}
                className="rounded-lg bg-tealbrand-600 px-2.5 py-1 text-xs font-semibold text-white"
              >
                {label}
              </button>
            ) : null;
          }}
        />
      )}
    </div>
  );
}
