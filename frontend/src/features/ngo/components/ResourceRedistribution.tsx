"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Plus, X } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  ResourceCategory,
  ResourceCondition,
  TenantRequirementDto,
  TenantResourceListingDto,
  TenantResourceRequestDto,
  TenantResourceTransferDto,
} from "../types/ngo.types";
import { PartnerSurplusTab } from "./PartnerSurplusTab";

type Tab = "inventory" | "partner" | "requests" | "transfers";
type RequestDirection = "ALL" | "INCOMING" | "OUTGOING";

export function ResourceRedistribution() {
  const { activeNgoId } = useNgoWorkspace();
  const [tab, setTab] = useState<Tab>("inventory");
  const [requestDir, setRequestDir] = useState<RequestDirection>("ALL");

  const [listings, setListings] = useState<TenantResourceListingDto[]>([]);
  const [listingsTotal, setListingsTotal] = useState(0);
  const [listingsPage, setListingsPage] = useState(1);
  const [listingsTotalPages, setListingsTotalPages] = useState(1);
  const [requests, setRequests] = useState<TenantResourceRequestDto[]>([]);
  const [requestsTotal, setRequestsTotal] = useState(0);
  const [requestsPage, setRequestsPage] = useState(1);
  const [requestsTotalPages, setRequestsTotalPages] = useState(1);
  const [transfers, setTransfers] = useState<TenantResourceTransferDto[]>([]);
  const [transfersTotal, setTransfersTotal] = useState(0);
  const [transfersPage, setTransfersPage] = useState(1);
  const [transfersTotalPages, setTransfersTotalPages] = useState(1);
  const [requirements, setRequirements] = useState<TenantRequirementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create own surplus listing state
  const [showAdd, setShowAdd] = useState(false);
  const [resourceName, setResourceName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ResourceCategory>("FOOD_KITS");
  const [totalQuantity, setTotalQuantity] = useState("50");
  const [unit, setUnit] = useState("units");
  const [condition, setCondition] = useState<ResourceCondition>("NEW");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [country, setCountry] = useState("India");
  const [expiryDate, setExpiryDate] = useState("");
  const [saving, setSaving] = useState(false);

  // Edit own listing modal state
  const [editListing, setEditListing] = useState<TenantResourceListingDto | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editTotalQty, setEditTotalQty] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const editDialogRef = useRef<HTMLDivElement>(null);
  const editTitleId = useId();
  useDialogFocus(editDialogRef, { open: Boolean(editListing) });

  // Confirmation modal targets (withdraw listing, reject request, cancel request, cancel transfer)
  const [withdrawTarget, setWithdrawTarget] = useState<TenantResourceListingDto | null>(null);
  const [rejectRequestTarget, setRejectRequestTarget] = useState<TenantResourceRequestDto | null>(null);
  const [cancelRequestTarget, setCancelRequestTarget] = useState<TenantResourceRequestDto | null>(null);
  const [cancelTransferTarget, setCancelTransferTarget] = useState<TenantResourceTransferDto | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [listRes, reqRes, trRes, ngoReqRes] = await Promise.all([
        ngoApi.listResourceListings(activeNgoId, { page: listingsPage, limit: 20 }),
        ngoApi.listResourceRequests(activeNgoId, { page: requestsPage, limit: 20 }),
        ngoApi.listResourceTransfers(activeNgoId, { page: transfersPage, limit: 20 }),
        ngoApi
          .listRequirements(activeNgoId, { page: 1, limit: 100 })
          .catch(() => ({ data: { items: [] as TenantRequirementDto[] } })),
      ]);
      setListings(listRes.data?.items ?? []);
      setListingsTotal(listRes.data?.pagination?.total ?? listRes.data?.items?.length ?? 0);
      setListingsTotalPages(Math.max(1, listRes.data?.pagination?.totalPages ?? 1));
      setRequests(reqRes.data?.items ?? []);
      setRequestsTotal(reqRes.data?.pagination?.total ?? reqRes.data?.items?.length ?? 0);
      setRequestsTotalPages(Math.max(1, reqRes.data?.pagination?.totalPages ?? 1));
      setTransfers(trRes.data?.items ?? []);
      setTransfersTotal(trRes.data?.pagination?.total ?? trRes.data?.items?.length ?? 0);
      setTransfersTotalPages(Math.max(1, trRes.data?.pagination?.totalPages ?? 1));
      setRequirements(ngoReqRes.data?.items ?? []);
    } catch (err) {
      setLoadError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, listingsPage, requestsPage, transfersPage]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!editListing) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !editSaving) {
        setEditListing(null);
        setEditError(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editListing, editSaving]);

  async function handleCreateListing(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || saving) return;
    setSaving(true);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.createResourceListing(activeNgoId, {
        category,
        resourceName: resourceName.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        totalQuantity: Math.max(1, Number(totalQuantity) || 1),
        unit: unit.trim(),
        condition,
        location: {
          city: city.trim(),
          state: stateName.trim(),
          country: country.trim(),
        },
        ...(expiryDate ? { expiryDate: new Date(expiryDate).toISOString() } : {}),
      });
      setShowAdd(false);
      setResourceName("");
      setDescription("");
      setExpiryDate("");
      setFeedback("Surplus resource listed successfully.");
      await loadAll();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function openEditListing(listing: TenantResourceListingDto) {
    setEditListing(listing);
    setEditDescription(listing.description ?? "");
    setEditTotalQty(String(listing.totalQuantity));
    setEditError(null);
  }

  async function handleSaveListingEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || !editListing || editSaving) return;
    const nextQty = Number(editTotalQty);
    if (!Number.isInteger(nextQty) || nextQty < 1) {
      setEditError("Total quantity must be a positive whole number.");
      return;
    }
    if (nextQty < editListing.allocatedQuantity) {
      setEditError(
        `Total quantity cannot be less than allocated quantity (${editListing.allocatedQuantity} ${editListing.unit}).`
      );
      return;
    }
    setEditSaving(true);
    setEditError(null);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.updateResourceListing(activeNgoId, editListing._id, {
        description: editDescription.trim(),
        totalQuantity: nextQty,
      });
      setEditListing(null);
      setFeedback(`Updated "${editListing.resourceName}".`);
      await loadAll();
    } catch (err) {
      setEditError(mapErrorToUserMessage(err));
    } finally {
      setEditSaving(false);
    }
  }

  async function handleConfirmWithdraw() {
    if (!activeNgoId || !withdrawTarget || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError(null);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.updateResourceListing(activeNgoId, withdrawTarget._id, {
        status: "WITHDRAWN",
      });
      setFeedback(`Listing "${withdrawTarget.resourceName}" withdrawn.`);
      setWithdrawTarget(null);
      await loadAll();
    } catch (err) {
      setConfirmError(mapErrorToUserMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  async function decideRequest(id: string, decision: "APPROVED" | "REJECTED") {
    if (!activeNgoId || busyActionId) return;
    setBusyActionId(id);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.decideResourceRequest(activeNgoId, id, decision);
      setFeedback(`Resource request ${decision.toLowerCase()}.`);
      await loadAll();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleConfirmRejectRequest(notes?: string) {
    if (!activeNgoId || !rejectRequestTarget || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError(null);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.decideResourceRequest(
        activeNgoId,
        rejectRequestTarget._id,
        "REJECTED",
        notes?.trim() || undefined
      );
      setFeedback("Resource request rejected.");
      setRejectRequestTarget(null);
      await loadAll();
    } catch (err) {
      setConfirmError(mapErrorToUserMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleConfirmCancelRequest() {
    if (!activeNgoId || !cancelRequestTarget || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError(null);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.cancelResourceRequest(activeNgoId, cancelRequestTarget._id);
      setFeedback("Outgoing resource request cancelled.");
      setCancelRequestTarget(null);
      await loadAll();
    } catch (err) {
      setConfirmError(mapErrorToUserMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  async function advanceTransfer(tr: TenantResourceTransferDto) {
    if (!activeNgoId || busyActionId) return;
    setBusyActionId(tr._id);
    setActionError(null);
    setFeedback(null);
    try {
      if (tr.receivingNgoProfileId === activeNgoId && tr.status === "DELIVERED") {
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
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleConfirmCancelTransfer(notes?: string) {
    if (!activeNgoId || !cancelTransferTarget || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError(null);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.updateTransferStatus(
        activeNgoId,
        cancelTransferTarget._id,
        "CANCELLED",
        notes?.trim() || undefined
      );
      setFeedback(
        "Transfer cancelled and reserved surplus inventory restored by the server."
      );
      setCancelTransferTarget(null);
      await loadAll();
    } catch (err) {
      setConfirmError(mapErrorToUserMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  const incomingRequests = requests.filter(
    (r) => r.ownerNgoProfileId === activeNgoId
  );
  const outgoingRequests = requests.filter(
    (r) => r.requestingNgoProfileId === activeNgoId
  );
  const visibleRequests =
    requestDir === "INCOMING"
      ? incomingRequests
      : requestDir === "OUTGOING"
        ? outgoingRequests
        : requests;

  const listingCols: DataTableColumn<TenantResourceListingDto>[] = [
    {
      key: "name",
      header: "Resource",
      render: (l) => (
        <div className="space-y-0.5">
          <p className="font-semibold text-ink-900">{l.resourceName}</p>
          <p className="text-xs text-ink-500">
            {humanizeLabel(l.category)} · {l.condition}
          </p>
          {l.description && (
            <p className="text-[11px] text-ink-500 line-clamp-1">{l.description}</p>
          )}
        </div>
      ),
    },
    {
      key: "qty",
      header: "Available / Total",
      render: (l) => (
        <div className="text-sm font-medium">
          <span>
            <strong>{l.availableQuantity}</strong> / {l.totalQuantity} {l.unit}
          </span>
          {l.allocatedQuantity > 0 && (
            <p className="text-[11px] text-ink-500">
              {l.allocatedQuantity} allocated
            </p>
          )}
        </div>
      ),
    },
    {
      key: "loc",
      header: "Location & Expiry",
      render: (l) => (
        <div className="text-xs text-ink-600">
          <p>{l.location.city}</p>
          {l.expiryDate && (
            <p className="text-ink-500">Exp: {formatShortDate(l.expiryDate)}</p>
          )}
        </div>
      ),
    },
    { key: "status", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
  ];

  const reqCols: DataTableColumn<TenantResourceRequestDto>[] = [
    {
      key: "id",
      header: "Request & Partner",
      render: (r) => {
        const isIncoming = r.ownerNgoProfileId === activeNgoId;
        const partnerName = isIncoming
          ? (r.requestingNgoName ?? "Partner NGO")
          : (r.ownerNgoName ?? "Partner NGO");
        return (
          <div className="text-xs space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-semibold text-ink-900">
                {r.resourceName ?? "Surplus resource"}
              </p>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  isIncoming
                    ? "bg-forest-50 text-forest-700"
                    : "bg-tealbrand-50 text-tealbrand-700"
                }`}
              >
                {isIncoming ? "Incoming" : "Outgoing"}
              </span>
            </div>
            <p className="text-ink-500">
              {isIncoming ? "From" : "To"}: {partnerName}
              {r.linkedRequirementName ? ` · For: ${r.linkedRequirementName}` : ""}
            </p>
            {(r.requestDate || r.createdAt) && (
              <p className="text-[11px] text-ink-400">
                Requested {formatShortDate((r.requestDate ?? r.createdAt)!)}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: "qty",
      header: "Requested Qty",
      render: (r) => (
        <span className="font-bold">
          {r.requestedQuantity}
          {r.unit ? ` ${r.unit}` : ""}
        </span>
      ),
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
      header: "Transfer & Route",
      render: (t) => (
        <div className="text-xs space-y-0.5">
          <p className="font-semibold text-ink-900">
            {t.resourceName ?? "Resource transfer"}
          </p>
          <p className="text-ink-500">
            {t.sourceNgoName ?? "Source NGO"} →{" "}
            {t.receivingNgoName ?? "Receiving NGO"}
            {t.linkedRequirementName ? ` · For: ${t.linkedRequirementName}` : ""}
          </p>
          {(t.transferDate || t.createdAt) && (
            <p className="text-[11px] text-ink-400">
              {formatShortDate((t.transferDate ?? t.createdAt)!)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "qty",
      header: "Quantity",
      render: (t) => (
        <span className="font-bold">
          {t.quantityTransferred} {t.unit}
        </span>
      ),
    },
    { key: "status", header: "Status", render: (t) => <StatusBadge status={t.status} /> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs<Tab>
          ariaLabel="Resource redistribution tabs"
          value={tab}
          onChange={(next) => {
            setTab(next);
            setActionError(null);
          }}
          options={[
            { value: "inventory", label: "Surplus Inventory", count: listingsTotal },
            { value: "partner", label: "Partner Surplus" },
            { value: "requests", label: "Requests", count: requestsTotal },
            { value: "transfers", label: "Transfers", count: transfersTotal },
          ]}
        />
        {tab === "inventory" && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{showAdd ? "Close Form" : "List Surplus"}</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-forest-600"
            aria-hidden="true"
          />
          <span>{feedback}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <span>{actionError}</span>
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
              aria-label="Resource name"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ResourceCategory)}
              aria-label="Resource category"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              <option value="FOOD_KITS">Food Kits</option>
              <option value="BLANKETS">Blankets</option>
              <option value="MEDICAL_SUPPLIES">Medical Supplies</option>
              <option value="CLOTHING">Clothing</option>
              <option value="HYGIENE_KITS">Hygiene Kits</option>
              <option value="ESSENTIAL_SUPPLIES">Essential Supplies</option>
              <option value="SHELTER_MATERIALS">Shelter Materials</option>
              <option value="EDUCATIONAL_MATERIALS">Educational Materials</option>
              <option value="OTHER">Other</option>
            </select>
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as ResourceCondition)}
              aria-label="Resource condition"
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
              aria-label="Total quantity"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Unit (e.g., boxes) *"
              aria-label="Unit"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              aria-label="Expiry date (optional)"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City *"
              aria-label="City"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="State *"
              aria-label="State"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Country *"
              aria-label="Country"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <textarea
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or pickup instructions…"
              aria-label="Resource description"
              className="sm:col-span-3 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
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
          error={loadError}
          onRetry={() => void loadAll()}
          emptyTitle="No surplus listings yet"
          emptyDescription="List available surplus supplies so other verified NGOs can request redistribution."
          renderActions={(l) => (
            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => openEditListing(l)}
                className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:border-forest-600"
              >
                Edit
              </button>
              {l.status !== "WITHDRAWN" && l.status !== "EXPIRED" && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmError(null);
                    setWithdrawTarget(l);
                  }}
                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  Withdraw
                </button>
              )}
            </div>
          )}
        />
      )}
      {tab === "inventory" && listingsTotalPages > 1 && (
        <Pagination
          page={listingsPage}
          totalPages={listingsTotalPages}
          onPageChange={setListingsPage}
        />
      )}

      {tab === "partner" && activeNgoId && (
        <PartnerSurplusTab
          activeNgoId={activeNgoId}
          requirements={requirements}
          onRequestCreated={async () => {
            setFeedback("Outgoing resource request submitted.");
            setTab("requests");
            setRequestDir("OUTGOING");
            await loadAll();
          }}
        />
      )}

      {tab === "requests" && (
        <div className="space-y-4">
          <FilterTabs<RequestDirection>
            ariaLabel="Resource request direction filter"
            value={requestDir}
            onChange={setRequestDir}
            options={[
              { value: "ALL", label: "All Requests", count: requests.length },
              { value: "INCOMING", label: "Incoming", count: incomingRequests.length },
              { value: "OUTGOING", label: "Outgoing", count: outgoingRequests.length },
            ]}
          />
          <DataTable
            caption="Inter-NGO resource requests"
            columns={reqCols}
            data={visibleRequests}
            keyExtractor={(r) => r._id}
            loading={loading}
            error={loadError}
            onRetry={() => void loadAll()}
            emptyTitle={
              requestDir === "OUTGOING"
                ? "No outgoing requests yet"
                : requestDir === "INCOMING"
                  ? "No incoming requests yet"
                  : "No resource requests yet"
            }
            emptyDescription="Browse Partner Surplus to submit outgoing requests, or manage incoming requests here."
            renderActions={(r) => {
              const isIncoming = r.ownerNgoProfileId === activeNgoId;
              const isOutgoing = r.requestingNgoProfileId === activeNgoId;
              if (r.approvalStatus !== "PENDING") return null;

              if (isIncoming) {
                return (
                  <div className="inline-flex gap-1.5">
                    <button
                      type="button"
                      disabled={busyActionId === r._id}
                      onClick={() => void decideRequest(r._id, "APPROVED")}
                      className="rounded-lg bg-forest-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyActionId === r._id}
                      onClick={() => {
                        setConfirmError(null);
                        setRejectRequestTarget(r);
                      }}
                      className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                      Reject
                    </button>
                  </div>
                );
              }

              if (isOutgoing) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmError(null);
                      setCancelRequestTarget(r);
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    Cancel
                  </button>
                );
              }

              return null;
            }}
          />
          {requestsTotalPages > 1 && (
            <Pagination
              page={requestsPage}
              totalPages={requestsTotalPages}
              onPageChange={setRequestsPage}
            />
          )}
        </div>
      )}

      {tab === "transfers" && (
        <DataTable
          caption="Inter-NGO resource transfers"
          columns={trCols}
          data={transfers}
          keyExtractor={(t) => t._id}
          loading={loading}
          error={loadError}
          onRetry={() => void loadAll()}
          emptyTitle="No transfers scheduled yet"
          emptyDescription="Approved resource requests generate tracked transfers here."
          renderActions={(t) => {
            const isSource = t.sourceNgoProfileId === activeNgoId;
            const isReceiver = t.receivingNgoProfileId === activeNgoId;
            const primaryLabel =
              isSource && t.status === "SCHEDULED"
                ? "Dispatch"
                : isSource && t.status === "IN_TRANSIT"
                  ? "Mark Delivered"
                  : isReceiver && t.status === "DELIVERED"
                    ? "Confirm Receipt"
                    : null;
            const canCancel = isSource && t.status === "SCHEDULED";

            if (!primaryLabel && !canCancel) return null;
            return (
              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                {primaryLabel && (
                  <button
                    type="button"
                    disabled={busyActionId === t._id}
                    onClick={() => void advanceTransfer(t)}
                    className="rounded-lg bg-tealbrand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-tealbrand-700 disabled:opacity-60"
                  >
                    {primaryLabel}
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    disabled={busyActionId === t._id}
                    onClick={() => {
                      setConfirmError(null);
                      setCancelTransferTarget(t);
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                  >
                    Cancel Transfer
                  </button>
                )}
              </div>
            );
          }}
        />
      )}
      {tab === "transfers" && transfersTotalPages > 1 && (
        <Pagination
          page={transfersPage}
          totalPages={transfersTotalPages}
          onPageChange={setTransfersPage}
        />
      )}

      {/* Edit Own Listing Modal */}
      {editListing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={editTitleId}
        >
          <div
            className="fixed inset-0 bg-ink-950/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => !editSaving && setEditListing(null)}
          />
          <div
            ref={editDialogRef}
            tabIndex={-1}
            className="relative z-10 w-full max-w-md rounded-2xl border border-surface-line bg-white p-6 shadow-elevated space-y-4 focus:outline-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id={editTitleId} className="text-lg font-bold text-ink-900">
                  Edit Surplus Listing
                </h2>
                <p className="text-xs text-ink-500">{editListing.resourceName}</p>
              </div>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditListing(null)}
                aria-label="Close edit listing modal"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-soft"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {editError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                  aria-hidden="true"
                />
                <span>{editError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => void handleSaveListingEdit(e)}
              noValidate
              className="space-y-4"
            >
              <div className="space-y-1">
                <label
                  htmlFor="edit-listing-qty"
                  className="block text-xs font-semibold text-ink-800"
                >
                  Total Quantity ({editListing.unit}) *
                </label>
                <input
                  id="edit-listing-qty"
                  type="number"
                  min={Math.max(1, editListing.allocatedQuantity)}
                  step={1}
                  required
                  disabled={editSaving}
                  value={editTotalQty}
                  onChange={(e) => setEditTotalQty(e.target.value)}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900"
                />
                <p className="text-[11px] text-ink-500">
                  Minimum allowed: {Math.max(1, editListing.allocatedQuantity)}{" "}
                  {editListing.unit} ({editListing.allocatedQuantity} currently
                  allocated).
                </p>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-listing-desc"
                  className="block text-xs font-semibold text-ink-800"
                >
                  Description
                </label>
                <textarea
                  id="edit-listing-desc"
                  rows={3}
                  maxLength={2000}
                  disabled={editSaving}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900"
                />
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditListing(null)}
                  className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-surface-soft disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
                >
                  {editSaving && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>{editSaving ? "Saving…" : "Save Changes"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {withdrawTarget && (
        <ConfirmDecisionModal
          open={true}
          title="Withdraw Surplus Listing"
          description={`Withdraw "${withdrawTarget.resourceName}" from public partner browsing? Existing scheduled transfers remain preserved and unaffected.`}
          actionLabel="Withdraw Listing"
          tone="danger"
          showNotes={false}
          isSubmitting={confirmBusy}
          error={confirmError}
          onConfirm={() => void handleConfirmWithdraw()}
          onClose={() => {
            if (!confirmBusy) {
              setWithdrawTarget(null);
              setConfirmError(null);
            }
          }}
        />
      )}

      {cancelRequestTarget && (
        <ConfirmDecisionModal
          open={true}
          title="Cancel Outgoing Request"
          description={`Cancel your pending request for ${cancelRequestTarget.requestedQuantity}${cancelRequestTarget.unit ? ` ${cancelRequestTarget.unit}` : ""} of "${cancelRequestTarget.resourceName ?? "surplus resource"}"?`}
          actionLabel="Cancel Request"
          tone="danger"
          showNotes={false}
          isSubmitting={confirmBusy}
          error={confirmError}
          onConfirm={() => void handleConfirmCancelRequest()}
          onClose={() => {
            if (!confirmBusy) {
              setCancelRequestTarget(null);
              setConfirmError(null);
            }
          }}
        />
      )}

      {rejectRequestTarget && (
        <ConfirmDecisionModal
          open={true}
          title="Reject Incoming Request"
          description={`Reject the request for ${rejectRequestTarget.requestedQuantity}${rejectRequestTarget.unit ? ` ${rejectRequestTarget.unit}` : ""} of "${rejectRequestTarget.resourceName ?? "surplus resource"}"? You may include optional notes explaining why.`}
          actionLabel="Reject Request"
          tone="danger"
          showNotes={true}
          requireNotes={false}
          notesLabel="Rejection Notes (optional)"
          isSubmitting={confirmBusy}
          error={confirmError}
          onConfirm={(notes) => void handleConfirmRejectRequest(notes)}
          onClose={() => {
            if (!confirmBusy) {
              setRejectRequestTarget(null);
              setConfirmError(null);
            }
          }}
        />
      )}

      {cancelTransferTarget && (
        <ConfirmDecisionModal
          open={true}
          title="Cancel Scheduled Transfer"
          description={`Cancel the scheduled transfer of ${cancelTransferTarget.quantityTransferred} ${cancelTransferTarget.unit} of "${cancelTransferTarget.resourceName ?? "surplus resource"}"? Reserved inventory will be released on the server.`}
          actionLabel="Cancel Transfer"
          tone="danger"
          showNotes={true}
          requireNotes={false}
          notesLabel="Cancellation Notes (optional)"
          isSubmitting={confirmBusy}
          error={confirmError}
          onConfirm={(notes) => void handleConfirmCancelTransfer(notes)}
          onClose={() => {
            if (!confirmBusy) {
              setCancelTransferTarget(null);
              setConfirmError(null);
            }
          }}
        />
      )}
    </div>
  );
}
