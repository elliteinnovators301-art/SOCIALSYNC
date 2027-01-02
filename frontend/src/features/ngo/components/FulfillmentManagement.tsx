"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PackageCheck,
  ShieldAlert,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  FulfillmentVerificationStatus,
  EligibleRequirementOptionDto,
  TenantContributionDto,
  TenantFulfillmentDto,
  TenantResourceTransferDto,
} from "../types/ngo.types";

type StatusFilter = "ALL" | FulfillmentVerificationStatus;
type SourceType = "contribution" | "transfer";

const STATUS_TABS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "VERIFIED", label: "Verified" },
  { value: "DISPUTED", label: "Disputed" },
  { value: "REJECTED", label: "Rejected" },
];

const FULFILLMENT_ALLOWED_ROLES = new Set([
  "NGO_OWNER",
  "NGO_ADMIN",
  "COORDINATOR",
  "FINANCE_MANAGER",
]);

const TRANSFER_READ_ROLES = new Set([
  "NGO_OWNER",
  "NGO_ADMIN",
  "COORDINATOR",
]);

function isSafeEvidenceUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/uploads/")) {
    return !trimmed.includes("..");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function FulfillmentManagement() {
  const searchParams = useSearchParams();
  const preselectedReqId = (searchParams.get("requirementId") ?? "").trim();
  const { memberships, activeNgoId } = useNgoWorkspace();

  const activeMembership = memberships.find(
    (m) => m.ngoProfileId === activeNgoId
  );
  const canManage = Boolean(
    activeMembership && FULFILLMENT_ALLOWED_ROLES.has(activeMembership.role)
  );
  const canReadTransfers = Boolean(
    activeMembership && TRANSFER_READ_ROLES.has(activeMembership.role)
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [page, setPage] = useState(1);

  const [fulfillments, setFulfillments] = useState<TenantFulfillmentDto[]>([]);
  const [allUsedFulfillments, setAllUsedFulfillments] = useState<
    TenantFulfillmentDto[]
  >([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [requirements, setRequirements] = useState<EligibleRequirementOptionDto[]>([]);
  const [contributions, setContributions] = useState<TenantContributionDto[]>(
    []
  );
  const [transfers, setTransfers] = useState<TenantResourceTransferDto[]>([]);
  const [loadingSources, setLoadingSources] = useState(true);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  const [selectedReqId, setSelectedReqId] = useState(preselectedReqId);
  const [sourceType, setSourceType] = useState<SourceType>("contribution");
  const [selectedSourceId, setSelectedSourceId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [evidenceInput, setEvidenceInput] = useState("");
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const loadFulfillments = useCallback(async () => {
    if (!activeNgoId || !canManage) {
      setFulfillments([]);
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    setListError(null);
    try {
      const res = await ngoApi.listFulfillments(activeNgoId, {
        page,
        limit: 10,
        verificationStatus: statusFilter === "ALL" ? undefined : statusFilter,
      });
      if (res.data) {
        setFulfillments(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setListError(mapErrorToUserMessage(err));
      setFulfillments([]);
    } finally {
      setLoadingList(false);
    }
  }, [activeNgoId, canManage, page, statusFilter]);

  const loadSources = useCallback(async () => {
    if (!activeNgoId || !canManage) {
      setLoadingSources(false);
      return;
    }
    setLoadingSources(true);
    setSourcesError(null);
    try {
      const [reqRes, contribRes, trRes, usedRes] = await Promise.all([
        ngoApi.listEligibleRequirementOptions(activeNgoId),
        ngoApi.listContributions(activeNgoId, { page: 1, limit: 100 }),
        canReadTransfers
          ? ngoApi.listResourceTransfers(activeNgoId, {
              page: 1,
              limit: 100,
              status: "CONFIRMED",
            })
          : Promise.resolve({ data: { items: [] as TenantResourceTransferDto[] } }),
        ngoApi.listFulfillments(activeNgoId, { page: 1, limit: 100 }),
      ]);
      setRequirements(reqRes.data?.items ?? []);
      setContributions(contribRes.data?.items ?? []);
      setTransfers(trRes.data?.items ?? []);
      setAllUsedFulfillments(usedRes.data?.items ?? []);
    } catch (err) {
      setSourcesError(mapErrorToUserMessage(err));
    } finally {
      setLoadingSources(false);
    }
  }, [activeNgoId, canManage, canReadTransfers]);

  useEffect(() => {
    void loadFulfillments();
  }, [loadFulfillments]);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  const eligibleRequirements = useMemo(
    () =>
      requirements.filter(
        (r) =>
          (r.status === "OPEN" || r.status === "PARTIALLY_FULFILLED") &&
          r.shortageQuantity > 0
      ),
    [requirements]
  );

  useEffect(() => {
    if (
      !selectedReqId &&
      preselectedReqId &&
      eligibleRequirements.some((r) => r._id === preselectedReqId)
    ) {
      setSelectedReqId(preselectedReqId);
    } else if (!selectedReqId && eligibleRequirements.length > 0) {
      setSelectedReqId(eligibleRequirements[0]._id);
    }
  }, [eligibleRequirements, preselectedReqId, selectedReqId]);

  const selectedRequirement = useMemo(
    () => eligibleRequirements.find((r) => r._id === selectedReqId) ?? null,
    [eligibleRequirements, selectedReqId]
  );

  const usedContributionIds = useMemo(
    () =>
      new Set(
        allUsedFulfillments
          .map((f) => f.contributionId)
          .filter((v): v is string => Boolean(v))
      ),
    [allUsedFulfillments]
  );

  const usedTransferIds = useMemo(
    () =>
      new Set(
        allUsedFulfillments
          .map((f) => f.resourceTransferId)
          .filter((v): v is string => Boolean(v))
      ),
    [allUsedFulfillments]
  );

  const eligibleContributions = useMemo(() => {
    if (!selectedRequirement) return [];
    const reqUnit = selectedRequirement.unit.trim().toLowerCase();
    return contributions.filter(
      (c) =>
        c.requirementId === selectedRequirement._id &&
        (c.status === "DELIVERED" || c.status === "VERIFIED") &&
        c.unit.trim().toLowerCase() === reqUnit &&
        !usedContributionIds.has(c.id)
    );
  }, [contributions, selectedRequirement, usedContributionIds]);

  const eligibleTransfers = useMemo(() => {
    if (!selectedRequirement || !activeNgoId) return [];
    const reqUnit = selectedRequirement.unit.trim().toLowerCase();
    return transfers.filter(
      (t) =>
        t.receivingNgoProfileId === activeNgoId &&
        t.status === "CONFIRMED" &&
        t.unit.trim().toLowerCase() === reqUnit &&
        (!t.linkedRequirementId ||
          t.linkedRequirementId === selectedRequirement._id) &&
        !usedTransferIds.has(t._id)
    );
  }, [transfers, selectedRequirement, activeNgoId, usedTransferIds]);

  useEffect(() => {
    const activeList =
      sourceType === "contribution" ? eligibleContributions : eligibleTransfers;
    const exists = activeList.some((item) =>
      sourceType === "contribution"
        ? (item as TenantContributionDto).id === selectedSourceId
        : (item as TenantResourceTransferDto)._id === selectedSourceId
    );
    if (!exists) {
      const first = activeList[0];
      if (!first) {
        setSelectedSourceId("");
        setQuantity("");
        return;
      }
      const nextId =
        sourceType === "contribution"
          ? (first as TenantContributionDto).id
          : (first as TenantResourceTransferDto)._id;
      const sourceQty =
        sourceType === "contribution"
          ? (first as TenantContributionDto).quantity
          : (first as TenantResourceTransferDto).quantityTransferred;
      setSelectedSourceId(nextId);
      setQuantity(
        String(
          selectedRequirement
            ? Math.min(sourceQty, selectedRequirement.shortageQuantity)
            : sourceQty
        )
      );
    }
  }, [
    sourceType,
    eligibleContributions,
    eligibleTransfers,
    selectedSourceId,
    selectedRequirement,
  ]);

  const selectedSourceMax = useMemo(() => {
    if (!selectedSourceId) return 0;
    if (sourceType === "contribution") {
      return (
        eligibleContributions.find((c) => c.id === selectedSourceId)?.quantity ??
        0
      );
    }
    return (
      eligibleTransfers.find((t) => t._id === selectedSourceId)
        ?.quantityTransferred ?? 0
    );
  }, [sourceType, selectedSourceId, eligibleContributions, eligibleTransfers]);

  if (!canManage) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-3xl border border-amber-200 bg-amber-50 p-8 text-center"
      >
        <ShieldAlert className="h-9 w-9 text-amber-700" aria-hidden="true" />
        <h2 className="text-lg font-bold text-ink-900">
          Fulfillment access restricted
        </h2>
        <p className="max-w-md text-sm text-amber-900">
          Only active NGO Owners, Admins, Coordinators, and Finance Managers can
          view or submit requirement fulfillments.
        </p>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || submitLockRef.current || submitting) return;

    setFormError(null);
    setSuccessMessage(null);

    if (!selectedRequirement) {
      setFormError("Please select an eligible requirement.");
      return;
    }
    if (!selectedSourceId) {
      setFormError(
        sourceType === "contribution"
          ? "Select an eligible delivered or verified contribution."
          : "Select a confirmed incoming resource transfer."
      );
      return;
    }

    const parsedQty = Number(quantity);
    if (!Number.isSafeInteger(parsedQty) || parsedQty < 1) {
      setFormError("Fulfilled quantity must be a positive whole number.");
      return;
    }
    if (parsedQty > selectedSourceMax) {
      setFormError(
        `Fulfilled quantity cannot exceed the selected source quantity (${selectedSourceMax} ${selectedRequirement.unit}).`
      );
      return;
    }
    if (parsedQty > selectedRequirement.shortageQuantity) {
      setFormError(
        `Fulfilled quantity cannot exceed the remaining shortage (${selectedRequirement.shortageQuantity} ${selectedRequirement.unit}).`
      );
      return;
    }

    const evidenceUrls = evidenceInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (evidenceUrls.length > 10) {
      setFormError("You may attach up to 10 evidence URLs.");
      return;
    }
    for (const url of evidenceUrls) {
      if (!isSafeEvidenceUrl(url)) {
        setFormError(
          `Invalid evidence URL "${url}". Use an http(s):// URL or /uploads/ path.`
        );
        return;
      }
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      await ngoApi.createFulfillment(activeNgoId, selectedRequirement._id, {
        ...(sourceType === "contribution"
          ? { contributionId: selectedSourceId }
          : { resourceTransferId: selectedSourceId }),
        fulfilledQuantity: parsedQty,
        unit: selectedRequirement.unit,
        evidenceUrls,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setSuccessMessage(
        `Fulfillment submitted for "${selectedRequirement.resourceName}" (${parsedQty} ${selectedRequirement.unit}) and is now pending moderation verification.`
      );
      setEvidenceInput("");
      setNotes("");
      setSelectedSourceId("");
      setQuantity("");
      setPage(1);
      await Promise.all([loadFulfillments(), loadSources()]);
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  const columns: DataTableColumn<TenantFulfillmentDto>[] = [
    {
      key: "requirement",
      header: "Requirement",
      cellClassName: "min-w-[200px]",
      render: (f) => (
        <div className="space-y-0.5">
          <p className="font-semibold text-ink-900">
            {f.requirement?.resourceName ?? "Requirement unavailable"}
          </p>
          {f.requirement && (
            <p className="text-xs text-ink-500">
              {humanizeLabel(f.requirement.category)} ·{" "}
              {f.requirement.fulfilledQuantity}/{f.requirement.requiredQuantity}{" "}
              {f.requirement.unit} fulfilled
            </p>
          )}
        </div>
      ),
    },
    {
      key: "source",
      header: "Source",
      render: (f) => (
        <span className="inline-flex rounded-lg border border-surface-line bg-surface-soft px-2 py-0.5 text-xs font-medium text-ink-700">
          {f.contributionId ? "Contribution" : "Resource Transfer"}
        </span>
      ),
    },
    {
      key: "quantity",
      header: "Quantity",
      render: (f) => (
        <span className="whitespace-nowrap font-semibold text-ink-900">
          {f.fulfilledQuantity} {f.unit}
        </span>
      ),
    },
    {
      key: "evidence",
      header: "Evidence & Notes",
      cellClassName: "min-w-[180px]",
      render: (f) => (
        <div className="space-y-1 text-xs">
          {f.evidenceUrls.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {f.evidenceUrls.map((url, idx) =>
                isSafeEvidenceUrl(url) ? (
                  <a
                    key={`${f.id}-ev-${idx}`}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-forest-700 hover:underline"
                  >
                    <span>Evidence {idx + 1}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span key={`${f.id}-ev-${idx}`} className="text-red-700">
                    Blocked link
                  </span>
                )
              )}
            </div>
          ) : (
            <span className="text-ink-400">No evidence links</span>
          )}
          {f.notes && <p className="text-ink-600 line-clamp-2">{f.notes}</p>}
        </div>
      ),
    },
    {
      key: "status",
      header: "Verification",
      render: (f) => (
        <div className="space-y-0.5">
          <StatusBadge status={f.verificationStatus} />
          {f.verifiedAt && (
            <p className="text-[11px] text-ink-500">
              Reviewed {formatShortDate(f.verifiedAt)}
            </p>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="rounded-3xl border border-surface-line bg-white p-6 space-y-5"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-forest-50 text-forest-700">
            <PackageCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-ink-900">
              Submit Requirement Fulfillment
            </h2>
            <p className="text-xs leading-relaxed text-ink-500">
              Submit a delivered/verified contribution or confirmed incoming
              resource transfer against an open requirement. Submissions start
              as <strong>Pending</strong> and require independent platform
              moderation verification.
            </p>
          </div>
        </div>

        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-forest-600"
              aria-hidden="true"
            />
            <span>{successMessage}</span>
          </div>
        )}

        {(formError || sourcesError) && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            <span>{formError ?? sourcesError}</span>
          </div>
        )}

        {loadingSources ? (
          <div className="flex items-center gap-2 text-sm text-ink-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading eligible requirements and sources…</span>
          </div>
        ) : eligibleRequirements.length === 0 ? (
          <p className="rounded-xl border border-surface-line bg-surface-soft px-4 py-3 text-sm text-ink-600">
            No open requirements with remaining shortage are available to
            fulfill right now.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="fulfillment-requirement"
                className="text-xs font-medium text-ink-700"
              >
                Eligible requirement
              </label>
              <select
                id="fulfillment-requirement"
                value={selectedReqId}
                onChange={(e) => {
                  setSelectedReqId(e.target.value);
                  setSelectedSourceId("");
                  setFormError(null);
                }}
                disabled={submitting}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none"
              >
                {eligibleRequirements.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.resourceName} — Shortage: {r.shortageQuantity} {r.unit} (
                    {humanizeLabel(r.status)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="fulfillment-source-type"
                className="text-xs font-medium text-ink-700"
              >
                Fulfillment source type
              </label>
              <select
                id="fulfillment-source-type"
                value={sourceType}
                onChange={(e) => {
                  setSourceType(e.target.value as SourceType);
                  setSelectedSourceId("");
                  setFormError(null);
                }}
                disabled={submitting}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none"
              >
                <option value="contribution">
                  Delivered / Verified Contribution
                </option>
                <option value="transfer">
                  Confirmed Incoming Resource Transfer
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="fulfillment-source"
                className="text-xs font-medium text-ink-700"
              >
                {sourceType === "contribution"
                  ? "Eligible contribution"
                  : "Eligible confirmed transfer"}
              </label>
              <select
                id="fulfillment-source"
                value={selectedSourceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedSourceId(nextId);
                  setFormError(null);
                  const maxForSource =
                    sourceType === "contribution"
                      ? eligibleContributions.find((c) => c.id === nextId)
                          ?.quantity
                      : eligibleTransfers.find((t) => t._id === nextId)
                          ?.quantityTransferred;
                  if (maxForSource && selectedRequirement) {
                    setQuantity(
                      String(
                        Math.min(
                          maxForSource,
                          selectedRequirement.shortageQuantity
                        )
                      )
                    );
                  }
                }}
                disabled={
                  submitting ||
                  (sourceType === "contribution"
                    ? eligibleContributions.length === 0
                    : eligibleTransfers.length === 0)
                }
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none disabled:opacity-60"
              >
                {sourceType === "contribution" ? (
                  eligibleContributions.length === 0 ? (
                    <option value="">
                      No unsubmitted delivered/verified contributions
                    </option>
                  ) : (
                    eligibleContributions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.quantity} {c.unit} · {humanizeLabel(c.status)} ·{" "}
                        {humanizeLabel(c.contributionType)}
                      </option>
                    ))
                  )
                ) : eligibleTransfers.length === 0 ? (
                  <option value="">
                    No unsubmitted confirmed incoming transfers
                  </option>
                ) : (
                  eligibleTransfers.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.quantityTransferred} {t.unit} · Transfer …
                      {t._id.slice(-6)}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="fulfillment-quantity"
                className="text-xs font-medium text-ink-700"
              >
                Fulfilled quantity
                {selectedRequirement ? ` (${selectedRequirement.unit})` : ""}
              </label>
              <input
                id="fulfillment-quantity"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                disabled={submitting || !selectedSourceId}
                placeholder="Enter whole number quantity"
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="fulfillment-evidence"
                className="text-xs font-medium text-ink-700"
              >
                Evidence URLs (optional, comma or newline separated)
              </label>
              <input
                id="fulfillment-evidence"
                type="text"
                value={evidenceInput}
                onChange={(e) => setEvidenceInput(e.target.value)}
                disabled={submitting}
                placeholder="https://example.org/receipt.pdf"
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="fulfillment-notes"
                className="text-xs font-medium text-ink-700"
              >
                Delivery notes (optional)
              </label>
              <textarea
                id="fulfillment-notes"
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={submitting}
                placeholder="Describe handover date, location, or batch details…"
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting || !selectedSourceId}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>
                  {submitting ? "Submitting…" : "Submit Fulfillment"}
                </span>
              </button>
            </div>
          </div>
        )}
      </form>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink-900">
            Submitted Fulfillments
          </h2>
          <FilterTabs<StatusFilter>
            ariaLabel="Filter fulfillments by verification status"
            options={STATUS_TABS}
            value={statusFilter}
            onChange={(next) => {
              setStatusFilter(next);
              setPage(1);
            }}
          />
        </div>

        <DataTable
          caption="Submitted NGO requirement fulfillments"
          columns={columns}
          data={fulfillments}
          keyExtractor={(f) => f.id}
          loading={loadingList}
          error={listError}
          onRetry={() => void loadFulfillments()}
          emptyTitle="No fulfillments submitted yet"
          emptyDescription="Fulfillment submissions linked to your requirements will appear here with their moderation verification status."
          minWidthClassName="min-w-[760px]"
        />

        {totalPages > 1 && (
          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        )}
      </section>
    </div>
  );
}
