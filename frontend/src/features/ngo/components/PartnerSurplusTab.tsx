"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Loader2,
  MapPin,
  Package,
  RotateCcw,
  Search,
  Send,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { VerificationBadge } from "@/components/public/ProgressAndBadge";
import { EmptyState, ErrorState, Pagination } from "@/components/public/UiStates";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import { ngoApi } from "../services/ngo.api";
import type {
  ResourceCategory,
  TenantRequirementDto,
  TenantResourceListingDto,
} from "../types/ngo.types";

const RESOURCE_CATEGORIES: ResourceCategory[] = [
  "FOOD_KITS",
  "BLANKETS",
  "MEDICAL_SUPPLIES",
  "CLOTHING",
  "EDUCATIONAL_MATERIALS",
  "ESSENTIAL_SUPPLIES",
  "SHELTER_MATERIALS",
  "HYGIENE_KITS",
  "OTHER",
];

function normalizeUnit(unit: string): string {
  return unit.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface PartnerSurplusTabProps {
  activeNgoId: string;
  requirements: TenantRequirementDto[];
  onRequestCreated: () => Promise<void> | void;
}

export function PartnerSurplusTab({
  activeNgoId,
  requirements,
  onRequestCreated,
}: PartnerSurplusTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [cityInput, setCityInput] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [page, setPage] = useState(1);

  const [listings, setListings] = useState<TenantResourceListingDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedListing, setSelectedListing] =
    useState<TenantResourceListingDto | null>(null);
  const [requestedQty, setRequestedQty] = useState("1");
  const [linkedRequirementId, setLinkedRequirementId] = useState("");
  const [justification, setJustification] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useDialogFocus(dialogRef, { open: Boolean(selectedListing) });

  const loadPartnerListings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ngoApi.listPublicResourceListings({
        page,
        limit: 9,
        category: categoryFilter || undefined,
        city: cityFilter || undefined,
      });
      if (res.data) {
        setListings(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, categoryFilter, cityFilter]);

  useEffect(() => {
    void loadPartnerListings();
  }, [loadPartnerListings]);

  useEffect(() => {
    if (!selectedListing) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitLockRef.current) {
        setSelectedListing(null);
        setFormError(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedListing]);

  function openDetail(listing: TenantResourceListingDto) {
    setSelectedListing(listing);
    setRequestedQty("1");
    setLinkedRequirementId("");
    setJustification("");
    setFormError(null);
  }

  function closeDetail() {
    if (submitLockRef.current) return;
    setSelectedListing(null);
    setFormError(null);
  }

  function handleApplyCity(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setCityFilter(cityInput.trim());
  }

  function handleResetFilters() {
    setCategoryFilter("");
    setCityInput("");
    setCityFilter("");
    setPage(1);
  }

  const eligibleRequirements = selectedListing
    ? requirements.filter(
        (r) =>
          (r.status === "OPEN" || r.status === "PARTIALLY_FULFILLED") &&
          normalizeUnit(r.unit) === normalizeUnit(selectedListing.unit)
      )
    : [];

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedListing || submitLockRef.current) return;
    if (selectedListing.ngoProfileId === activeNgoId) {
      setFormError("You cannot request your own organization's surplus listing.");
      return;
    }

    const qty = Number(requestedQty);
    if (!Number.isInteger(qty) || qty < 1) {
      setFormError("Requested quantity must be a whole number of at least 1.");
      return;
    }
    if (qty > selectedListing.availableQuantity) {
      setFormError(
        `Requested quantity cannot exceed available surplus (${selectedListing.availableQuantity} ${selectedListing.unit}).`
      );
      return;
    }
    if (justification.trim().length > 1000) {
      setFormError("Justification must not exceed 1000 characters.");
      return;
    }

    setFormError(null);
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      await ngoApi.createResourceRequest(activeNgoId, {
        resourceListingId: selectedListing._id,
        requestedQuantity: qty,
        ...(linkedRequirementId ? { linkedRequirementId } : {}),
        ...(justification.trim() ? { justification: justification.trim() } : {}),
      });
      setSelectedListing(null);
      await Promise.all([loadPartnerListings(), onRequestCreated()]);
    } catch (err) {
      setFormError(mapErrorToUserMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  const isSelectedOwn = selectedListing?.ngoProfileId === activeNgoId;

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-surface-line bg-white p-4">
        <form
          onSubmit={handleApplyCity}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="space-y-1">
            <label
              htmlFor="partner-res-cat"
              className="text-xs font-semibold text-ink-500"
            >
              Category
            </label>
            <select
              id="partner-res-cat"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900"
            >
              <option value="">All Categories</option>
              {RESOURCE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {humanizeLabel(c)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="partner-res-city"
              className="text-xs font-semibold text-ink-500"
            >
              City
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
                aria-hidden="true"
              />
              <input
                id="partner-res-city"
                type="search"
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                placeholder="e.g., Pune"
                className="w-full rounded-xl border border-surface-line bg-surface-soft py-2 pl-9 pr-3 text-sm text-ink-900"
              />
            </div>
          </div>

          <div className="flex items-end gap-2 lg:col-span-2">
            <button
              type="submit"
              className="rounded-xl bg-forest-600 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-700"
            >
              Apply Filters
            </button>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-surface-line/60"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </form>
      </section>

      {loading ? (
        <div
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
          aria-label="Loading partner surplus resources"
        >
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-52 animate-pulse rounded-2xl border border-surface-line bg-white"
            />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load partner surplus listings"
          description={error}
          onRetry={() => void loadPartnerListings()}
        />
      ) : listings.length === 0 ? (
        <EmptyState
          title="No partner surplus resources found"
          description="Available surplus listings published by verified NGOs will appear here. Try adjusting filters."
        />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {listings.map((l) => {
              const isOwn = l.ngoProfileId === activeNgoId;
              return (
                <article
                  key={l._id}
                  className="flex flex-col justify-between rounded-2xl border border-surface-line bg-white p-5 space-y-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-ink-900 line-clamp-1">
                          {l.resourceName}
                        </h3>
                        <p className="text-xs text-ink-500">
                          {l.ngo?.organizationName ?? "Verified Partner NGO"}
                        </p>
                      </div>
                      <StatusBadge status={l.status} />
                    </div>

                    {l.description && (
                      <p className="text-xs leading-relaxed text-ink-600 line-clamp-2">
                        {l.description}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-1.5 text-[11px] font-medium text-ink-700">
                      <span className="rounded-full bg-surface-soft px-2.5 py-0.5">
                        {humanizeLabel(l.category)}
                      </span>
                      <span className="rounded-full bg-surface-soft px-2.5 py-0.5">
                        Condition: {l.condition}
                      </span>
                      {isOwn && (
                        <span className="rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-0.5 text-tealbrand-700">
                          Your Listing
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 text-xs text-ink-600">
                      <p className="inline-flex items-center gap-1.5">
                        <Package
                          className="h-3.5 w-3.5 text-forest-700"
                          aria-hidden="true"
                        />
                        <span>
                          <strong>{l.availableQuantity}</strong> /{" "}
                          {l.totalQuantity} {l.unit} available
                        </span>
                      </p>
                      <p className="flex items-center gap-1.5">
                        <MapPin
                          className="h-3.5 w-3.5 text-ink-400"
                          aria-hidden="true"
                        />
                        <span>
                          {l.location.city}, {l.location.state}
                        </span>
                      </p>
                      {l.expiryDate && (
                        <p className="flex items-center gap-1.5">
                          <Calendar
                            className="h-3.5 w-3.5 text-ink-400"
                            aria-hidden="true"
                          />
                          <span>Expires {formatShortDate(l.expiryDate)}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-surface-line pt-3">
                    <button
                      type="button"
                      onClick={() => openDetail(l)}
                      className={
                        isOwn
                          ? "rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink-700 hover:bg-surface-line/60"
                          : "inline-flex items-center gap-1.5 rounded-xl bg-forest-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-forest-700"
                      }
                    >
                      <span>{isOwn ? "View Details" : "View & Request"}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <Pagination
              page={page}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          )}
        </>
      )}

      {selectedListing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descId}
        >
          <div
            className="fixed inset-0 bg-ink-950/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={closeDetail}
          />
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-surface-line bg-white p-6 shadow-elevated space-y-5 focus:outline-none"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 id={titleId} className="text-lg font-bold text-ink-900">
                  {selectedListing.resourceName}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-600">
                  <span id={descId}>
                    {selectedListing.ngo?.organizationName ??
                      "Verified Partner NGO"}
                  </span>
                  {selectedListing.ngo?.verificationStatus && (
                    <VerificationBadge
                      status={selectedListing.ngo.verificationStatus}
                    />
                  )}
                  <StatusBadge status={selectedListing.status} />
                </div>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                disabled={submitting}
                aria-label="Close resource details"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-soft hover:text-ink-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="grid gap-3 rounded-2xl border border-surface-line bg-surface-soft p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-ink-500">Available / Total</dt>
                <dd className="mt-0.5 font-bold text-ink-900">
                  {selectedListing.availableQuantity} /{" "}
                  {selectedListing.totalQuantity} {selectedListing.unit}
                </dd>
              </div>
              <div>
                <dt className="text-ink-500">Category &amp; Condition</dt>
                <dd className="mt-0.5 font-semibold text-ink-900">
                  {humanizeLabel(selectedListing.category)} ·{" "}
                  {selectedListing.condition}
                </dd>
              </div>
              <div>
                <dt className="text-ink-500">Location</dt>
                <dd className="mt-0.5 font-semibold text-ink-900">
                  {selectedListing.location.city}, {selectedListing.location.state},{" "}
                  {selectedListing.location.country}
                </dd>
              </div>
              <div>
                <dt className="text-ink-500">Expiry Date</dt>
                <dd className="mt-0.5 font-semibold text-ink-900">
                  {selectedListing.expiryDate
                    ? formatShortDate(selectedListing.expiryDate)
                    : "No expiry specified"}
                </dd>
              </div>
              {selectedListing.description && (
                <div className="sm:col-span-2">
                  <dt className="text-ink-500">Description</dt>
                  <dd className="mt-0.5 text-ink-800 leading-relaxed">
                    {selectedListing.description}
                  </dd>
                </div>
              )}
            </dl>

            {isSelectedOwn ? (
              <div className="rounded-xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs text-tealbrand-800">
                This listing belongs to your active NGO workspace. Manage or
                withdraw it from the <strong>Surplus Inventory</strong> tab.
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleSubmitRequest(e)}
                noValidate
                className="space-y-4 border-t border-surface-line pt-4"
              >
                <h3 className="text-sm font-bold text-ink-900">
                  Request Surplus Resource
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

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="req-qty-input"
                      className="block text-xs font-semibold text-ink-800"
                    >
                      Requested Quantity ({selectedListing.unit}) *
                    </label>
                    <input
                      id="req-qty-input"
                      type="number"
                      min={1}
                      max={selectedListing.availableQuantity}
                      step={1}
                      required
                      disabled={submitting}
                      value={requestedQty}
                      onChange={(e) => setRequestedQty(e.target.value)}
                      className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900"
                    />
                    <p className="text-[11px] text-ink-500">
                      Max available: {selectedListing.availableQuantity}{" "}
                      {selectedListing.unit}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="req-linked-select"
                      className="block text-xs font-semibold text-ink-800"
                    >
                      Linked Requirement (optional)
                    </label>
                    <select
                      id="req-linked-select"
                      disabled={submitting}
                      value={linkedRequirementId}
                      onChange={(e) => setLinkedRequirementId(e.target.value)}
                      className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900"
                    >
                      <option value="">None</option>
                      {eligibleRequirements.map((r) => (
                        <option key={r._id} value={r._id}>
                          {r.resourceName} (shortage: {r.shortageQuantity}{" "}
                          {r.unit})
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-ink-500">
                      {eligibleRequirements.length === 0
                        ? `No open requirements use unit "${selectedListing.unit}".`
                        : `Showing open requirements matching "${selectedListing.unit}".`}
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="req-justification"
                    className="block text-xs font-semibold text-ink-800"
                  >
                    Justification (optional)
                  </label>
                  <textarea
                    id="req-justification"
                    rows={3}
                    maxLength={1000}
                    disabled={submitting}
                    value={justification}
                    onChange={(e) => setJustification(e.target.value)}
                    placeholder="Explain how your organization will deploy these supplies…"
                    className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900"
                  />
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={closeDetail}
                    disabled={submitting}
                    className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-surface-soft disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
                  >
                    {submitting ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Send className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{submitting ? "Submitting…" : "Submit Request"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
