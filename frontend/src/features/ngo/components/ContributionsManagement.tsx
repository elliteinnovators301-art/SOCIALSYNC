"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatMinorCurrency, formatShortDate } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  ContributionStatus,
  ContributionType,
  EligibleDonationOptionDto,
  EligibleRequirementOptionDto,
  TenantContributionDto,
} from "../types/ngo.types";

type StatusFilter = "ALL" | ContributionStatus;

const STATUS_TABS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "PLEDGED", label: "Pledged" },
  { value: "IN_TRANSIT", label: "In Transit" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "VERIFIED", label: "Verified" },
  { value: "CANCELLED", label: "Cancelled" },
];

const CONTRIBUTION_ALLOWED_ROLES = new Set([
  "NGO_OWNER",
  "NGO_ADMIN",
  "COORDINATOR",
  "FINANCE_MANAGER",
]);

export function ContributionsManagement() {
  const { memberships, activeNgoId } = useNgoWorkspace();
  const activeMembership = memberships.find(
    (m) => m.ngoProfileId === activeNgoId
  );
  const canManage = Boolean(
    activeMembership && CONTRIBUTION_ALLOWED_ROLES.has(activeMembership.role)
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [typeFilter, setTypeFilter] = useState<"" | ContributionType>("");
  const [page, setPage] = useState(1);

  const [contributions, setContributions] = useState<TenantContributionDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [requirements, setRequirements] = useState<EligibleRequirementOptionDto[]>([]);
  const [donations, setDonations] = useState<EligibleDonationOptionDto[]>([]);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Cancellation confirmation modal
  const [cancelTarget, setCancelTarget] = useState<TenantContributionDto | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Create contribution form state
  const [showCreate, setShowCreate] = useState(false);
  const [requirementId, setRequirementId] = useState("");
  const [contributionType, setContributionType] = useState<ContributionType>("IN_KIND");
  const [donationId, setDonationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const createLockRef = useRef(false);

  const loadContributions = useCallback(async () => {
    if (!activeNgoId || !canManage) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await ngoApi.listContributions(activeNgoId, {
        page,
        limit: 10,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        contributionType: typeFilter || undefined,
      });
      if (res.data) {
        setContributions(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setLoadError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, canManage, page, statusFilter, typeFilter]);

  const loadOptions = useCallback(async () => {
    if (!activeNgoId || !canManage) return;
    const reqPromise = ngoApi
      .listEligibleRequirementOptions(activeNgoId)
      .then((res) => setRequirements(res.data?.items ?? []))
      .catch(() => setRequirements([]));

    const donPromise = ngoApi
      .listEligibleDonationOptions(activeNgoId)
      .then((res) => setDonations(res.data?.items ?? []))
      .catch(() => setDonations([]));

    await Promise.all([reqPromise, donPromise]);
  }, [activeNgoId, canManage]);

  useEffect(() => {
    void loadContributions();
  }, [loadContributions]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  const eligibleRequirements = requirements.filter(
    (r) => r.status === "OPEN" || r.status === "PARTIALLY_FULFILLED"
  );

  function handleRequirementChange(nextId: string) {
    setRequirementId(nextId);
    const matched = requirements.find((r) => r._id === nextId);
    if (matched) {
      setUnit(matched.unit);
    }
  }

  async function handleCreateContribution(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || createLockRef.current) return;
    setFormError(null);
    setFeedback(null);
    setActionError(null);

    if (!requirementId) {
      setFormError("Please select an eligible requirement.");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      setFormError("Quantity must be a positive whole number.");
      return;
    }
    if (!unit.trim()) {
      setFormError("Unit is required.");
      return;
    }
    if (contributionType === "MONETARY_SANDBOX" && !donationId.trim()) {
      setFormError(
        "A SUCCEEDED sandbox donation is required for MONETARY_SANDBOX contributions."
      );
      return;
    }

    createLockRef.current = true;
    setCreating(true);
    try {
      await ngoApi.createContribution(activeNgoId, {
        requirementId,
        contributionType,
        quantity: qty,
        unit: unit.trim(),
        ...(contributionType === "MONETARY_SANDBOX"
          ? { donationId: donationId.trim() }
          : {}),
        isAnonymous,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setShowCreate(false);
      setQuantity("1");
      setDonationId("");
      setNotes("");
      setIsAnonymous(false);
      setFeedback("Contribution recorded successfully.");
      await Promise.all([loadContributions(), loadOptions()]);
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      createLockRef.current = false;
      setCreating(false);
    }
  }

  async function handleAdvanceStatus(
    c: TenantContributionDto,
    next: "IN_TRANSIT" | "DELIVERED"
  ) {
    if (!activeNgoId || busyId) return;
    setBusyId(c.id);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.updateContributionStatus(activeNgoId, c.id, { status: next });
      setFeedback(`Contribution status updated to ${next}.`);
      await loadContributions();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmCancel(reason: string) {
    if (!activeNgoId || !cancelTarget || cancelBusy) return;
    setCancelBusy(true);
    setCancelError(null);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.updateContributionStatus(activeNgoId, cancelTarget.id, {
        status: "CANCELLED",
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      setFeedback("Contribution cancelled.");
      setCancelTarget(null);
      await loadContributions();
    } catch (err) {
      setCancelError(mapErrorToUserMessage(err));
    } finally {
      setCancelBusy(false);
    }
  }

  if (!canManage) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
      >
        <ShieldAlert
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
          aria-hidden="true"
        />
        <div>
          <p className="font-bold">Contributions access restricted</p>
          <p className="mt-1 text-xs text-amber-800">
            Only NGO Owners, NGO Admins, Finance Managers, and Coordinators can
            view or manage NGO requirement contributions.
          </p>
        </div>
      </div>
    );
  }

  const columns: DataTableColumn<TenantContributionDto>[] = [
    {
      key: "requirement",
      header: "Requirement & Contributor",
      render: (c) => {
        const masked = c.isAnonymous || c.isIdentityMasked;
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-ink-900">
              {c.requirementName ?? "Requirement unavailable"}
            </p>
            <p className="text-ink-600">
              {masked
                ? "Anonymous Contributor"
                : (c.contributorName ?? "Contributor")}
            </p>
            {masked && (
              <p className="text-[11px] text-ink-500">
                Identity masked by policy
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: "type",
      header: "Type & Sandbox Link",
      render: (c) => (
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                c.contributionType === "MONETARY_SANDBOX"
                  ? "bg-tealbrand-50 text-tealbrand-700 border border-tealbrand-100"
                  : "bg-surface-soft text-ink-700 border border-surface-line"
              }`}
            >
              {c.contributionType === "MONETARY_SANDBOX"
                ? "Monetary (Sandbox)"
                : "In-Kind"}
            </span>
          </div>
          {c.donation && (
            <p className="text-[11px] text-ink-600">
              {formatMinorCurrency(c.donation.amountMinor, c.donation.currency)}{" "}
              ·{" "}
              <code className="font-mono text-[10px]">
                {c.donation.sandboxTransactionRef}
              </code>{" "}
              ({c.donation.status})
            </p>
          )}
        </div>
      ),
    },
    {
      key: "qty",
      header: "Quantity",
      render: (c) => (
        <span className="text-sm font-bold text-ink-900">
          {c.quantity} {c.unit}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (c) => (
        <span className="text-xs text-ink-500 whitespace-nowrap">
          {formatShortDate(c.contributionDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (c) => (
        <div className="space-y-0.5">
          <StatusBadge status={c.status} />
          {c.notes && (
            <p className="text-[11px] text-ink-500 line-clamp-1">{c.notes}</p>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs text-tealbrand-700">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>Sandbox &amp; Verification Policy:</strong> Monetary
          contributions reference simulated sandbox donations only. Independent
          moderation controls <strong>VERIFIED</strong> fulfillment status.
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <FilterTabs<StatusFilter>
            ariaLabel="Contribution status filter"
            options={STATUS_TABS}
            value={statusFilter}
            onChange={(next) => {
              setStatusFilter(next);
              setPage(1);
            }}
          />
          <select
            aria-label="Contribution type filter"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as "" | ContributionType);
              setPage(1);
            }}
            className="rounded-xl border border-surface-line bg-white px-3 py-2 text-xs font-semibold text-ink-800"
          >
            <option value="">All Types</option>
            <option value="IN_KIND">In-Kind</option>
            <option value="MONETARY_SANDBOX">Monetary (Sandbox)</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreate((v) => !v);
            setFormError(null);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{showCreate ? "Close Form" : "Record Contribution"}</span>
        </button>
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

      {showCreate && (
        <form
          onSubmit={(e) => void handleCreateContribution(e)}
          noValidate
          className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
        >
          <h3 className="text-lg font-bold text-ink-900">
            Record Requirement Contribution
          </h3>
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="contrib-req"
                className="block text-xs font-semibold text-ink-800"
              >
                Eligible Requirement *
              </label>
              <select
                id="contrib-req"
                required
                disabled={creating}
                value={requirementId}
                onChange={(e) => handleRequirementChange(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              >
                <option value="">Select requirement…</option>
                {eligibleRequirements.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.resourceName} ({r.shortageQuantity} {r.unit} short)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="contrib-type"
                className="block text-xs font-semibold text-ink-800"
              >
                Contribution Type *
              </label>
              <select
                id="contrib-type"
                disabled={creating}
                value={contributionType}
                onChange={(e) =>
                  setContributionType(e.target.value as ContributionType)
                }
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              >
                <option value="IN_KIND">In-Kind Supplies</option>
                <option value="MONETARY_SANDBOX">
                  Monetary (Sandbox Donation Link)
                </option>
              </select>
            </div>

            {contributionType === "MONETARY_SANDBOX" && (
              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="contrib-donation"
                  className="block text-xs font-semibold text-ink-800"
                >
                  Linked SUCCEEDED Sandbox Donation *
                </label>
                <select
                  id="contrib-donation"
                  required
                  disabled={creating}
                  value={donationId}
                  onChange={(e) => setDonationId(e.target.value)}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
                >
                  <option value="">Select sandbox donation…</option>
                  {donations.map((d) => (
                    <option key={d.id} value={d.id}>
                      {formatMinorCurrency(d.amountMinor, d.currency)} ·{" "}
                      {d.sandboxTransactionRef} ({d.campaignTitle})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-ink-500">
                  No real payments are processed. Linked sandbox donations
                  record the contribution as <strong>DELIVERED</strong>{" "}
                  automatically and cannot be cancelled directly by NGOs.
                </p>
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="contrib-qty"
                className="block text-xs font-semibold text-ink-800"
              >
                Quantity *
              </label>
              <input
                id="contrib-qty"
                type="number"
                min={1}
                step={1}
                required
                disabled={creating}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="contrib-unit"
                className="block text-xs font-semibold text-ink-800"
              >
                Unit *
              </label>
              <input
                id="contrib-unit"
                type="text"
                required
                disabled={creating}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="e.g., kits"
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label
                htmlFor="contrib-notes"
                className="block text-xs font-semibold text-ink-800"
              >
                Notes (optional)
              </label>
              <textarea
                id="contrib-notes"
                rows={2}
                maxLength={500}
                disabled={creating}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery details or reference notes…"
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>

            <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs font-medium text-ink-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isAnonymous}
                disabled={creating}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="h-4 w-4 rounded border-surface-line text-forest-600"
              />
              <span>Mask contributor identity as anonymous in tenant views</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={creating}
              onClick={() => setShowCreate(false)}
              className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-surface-soft"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
            >
              {creating && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>{creating ? "Saving…" : "Save Contribution"}</span>
            </button>
          </div>
        </form>
      )}

      <DataTable
        caption="NGO requirement contributions"
        columns={columns}
        data={contributions}
        keyExtractor={(c) => c.id}
        loading={loading}
        error={loadError}
        onRetry={() => void loadContributions()}
        emptyTitle="No contributions found"
        emptyDescription="Record in-kind pledges or linked sandbox donations against open requirements."
        renderActions={(c) => {
          const canCancelDelivered =
            c.status === "DELIVERED" && c.contributionType === "IN_KIND";

          if (c.status === "VERIFIED" || c.status === "CANCELLED") {
            return null;
          }

          return (
            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
              {c.status === "PLEDGED" && (
                <>
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => void handleAdvanceStatus(c, "IN_TRANSIT")}
                    className="rounded-lg bg-tealbrand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-tealbrand-700 disabled:opacity-60"
                  >
                    Mark In Transit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => {
                      setCancelError(null);
                      setCancelTarget(c);
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </>
              )}

              {c.status === "IN_TRANSIT" && (
                <>
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => void handleAdvanceStatus(c, "DELIVERED")}
                    className="rounded-lg bg-forest-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
                  >
                    Mark Delivered
                  </button>
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => {
                      setCancelError(null);
                      setCancelTarget(c);
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </>
              )}

              {c.status === "DELIVERED" && (
                <>
                  <Link
                    href={`/ngo/fulfillments?requirementId=${encodeURIComponent(c.requirementId)}`}
                    className="rounded-lg border border-forest-200 bg-forest-50 px-2.5 py-1 text-xs font-semibold text-forest-700 hover:bg-forest-100"
                  >
                    Submit Fulfillment
                  </Link>
                  {canCancelDelivered && (
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => {
                        setCancelError(null);
                        setCancelTarget(c);
                      }}
                      className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  )}
                </>
              )}
            </div>
          );
        }}
      />

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      )}

      {cancelTarget && (
        <ConfirmDecisionModal
          open={true}
          title="Cancel Contribution"
          description={`Cancel this ${cancelTarget.quantity} ${cancelTarget.unit} contribution for "${cancelTarget.requirementName ?? "requirement"}"? Cancellation is terminal. Delivered in-kind contributions linked to PENDING, VERIFIED, or DISPUTED fulfillments cannot be cancelled.`}
          actionLabel="Cancel Contribution"
          tone="danger"
          showNotes={true}
          requireNotes={false}
          notesLabel="Cancellation reason"
          notesPlaceholder="Optional reason recorded in audit history…"
          isSubmitting={cancelBusy}
          error={cancelError}
          onConfirm={(notesVal) => void handleConfirmCancel(notesVal)}
          onClose={() => {
            if (!cancelBusy) {
              setCancelTarget(null);
              setCancelError(null);
            }
          }}
        />
      )}
    </div>
  );
}
