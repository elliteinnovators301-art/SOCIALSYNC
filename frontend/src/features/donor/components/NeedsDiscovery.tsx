"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, MapPin, RotateCcw, Search } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { EmptyState, ErrorState, Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate } from "@/lib/format";
import { donorApi } from "../services/donor.api";
import type { EnrichedPublicRequirementDto } from "../types/donor.types";
import {
  computeRequirementProgress,
  REQUIREMENT_CATEGORY_LABELS,
} from "../validators/donor.validators";
import { SandboxNoticeBanner } from "./SandboxNoticeBanner";

const CATEGORIES = Object.keys(REQUIREMENT_CATEGORY_LABELS);
const URGENCIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
type SortOption = "shortageQuantity" | "requiredByDate" | "urgency" | "createdAt";

export function NeedsDiscovery() {
  const [category, setCategory] = useState("");
  const [urgency, setUrgency] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("shortageQuantity");
  const [page, setPage] = useState(1);

  const [requirements, setRequirements] = useState<EnrichedPublicRequirementDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadNeeds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await donorApi.listRequirements({
        page,
        limit: 9,
        category: category || undefined,
        urgency: urgency || undefined,
        city: cityQuery || undefined,
        sortBy,
        sortOrder: sortBy === "requiredByDate" ? "asc" : "desc",
      });
      if (res.data) {
        setRequirements(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
        setTotalCount(res.data.pagination.total);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, category, urgency, cityQuery, sortBy]);

  useEffect(() => {
    void loadNeeds();
  }, [loadNeeds]);

  function handleCitySubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setCityQuery(cityInput.trim());
  }

  function handleReset() {
    setCategory("");
    setUrgency("");
    setCityInput("");
    setCityQuery("");
    setSortBy("shortageQuantity");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <SandboxNoticeBanner compact />

      <div className="rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs leading-relaxed text-tealbrand-700">
        <strong>Monetary Contributions Only:</strong> Supporting a requirement
        linked to an active campaign routes you to that campaign&apos;s sandbox
        donation flow tagged with the selected requirement ID. Physical in-kind
        pledges are outside this workflow.
      </div>

      {/* Filters */}
      <section className="rounded-2xl border border-surface-line bg-white p-5 space-y-4">
        <form
          onSubmit={handleCitySubmit}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="Filter by exact city name (e.g., Pune, Mumbai)…"
              aria-label="Filter requirements by city"
              className="w-full rounded-xl border border-surface-line bg-surface-soft py-2.5 pl-10 pr-4 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-100"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
          >
            Apply City
          </button>
        </form>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label
              htmlFor="needs-category"
              className="text-xs font-semibold text-ink-500"
            >
              Category
            </label>
            <select
              id="needs-category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {REQUIREMENT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="needs-urgency"
              className="text-xs font-semibold text-ink-500"
            >
              Urgency
            </label>
            <select
              id="needs-urgency"
              value={urgency}
              onChange={(e) => {
                setUrgency(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
            >
              <option value="">All Urgencies</option>
              {URGENCIES.map((u) => (
                <option key={u} value={u}>
                  {u.charAt(0) + u.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="needs-sort"
              className="text-xs font-semibold text-ink-500"
            >
              Sort By
            </label>
            <select
              id="needs-sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortOption);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
            >
              <option value="shortageQuantity">Largest Shortage</option>
              <option value="requiredByDate">Needed Soonest</option>
              <option value="urgency">Urgency</option>
              <option value="createdAt">Newest</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm font-semibold text-ink-700 hover:bg-surface-line/60"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <p className="border-t border-surface-line pt-3 text-xs text-ink-500">
          {loading
            ? "Loading requirements…"
            : `${totalCount} open requirement${totalCount === 1 ? "" : "s"} found`}
        </p>
      </section>

      {loading ? (
        <div
          aria-busy="true"
          className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-72 animate-pulse rounded-2xl border border-surface-line bg-white"
            />
          ))}
        </div>
      ) : error ? (
        <ErrorState description={error} onRetry={() => void loadNeeds()} />
      ) : requirements.length === 0 ? (
        <EmptyState
          title="No matching requirements found"
          description="Try clearing filters or check back when verified NGOs publish new open requirements."
          action={
            <button
              type="button"
              onClick={handleReset}
              className="rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
            >
              Clear Filters
            </button>
          }
        />
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {requirements.map((req) => {
              const progress = computeRequirementProgress(
                req.onHandQuantity,
                req.fulfilledQuantity,
                req.requiredQuantity
              );
              const hasActiveCampaign =
                req.campaign && req.campaign.status === "ACTIVE";

              return (
                <article
                  key={req._id}
                  className="flex h-full flex-col rounded-2xl border border-surface-line bg-white p-5 space-y-4 transition hover:border-forest-200 hover:shadow-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-tealbrand-700">
                        {req.ngo?.organizationName ?? "Verified Partner NGO"}
                      </p>
                      <h2 className="mt-1 text-lg font-bold leading-snug text-ink-900 line-clamp-2">
                        {req.resourceName}
                      </h2>
                    </div>
                    <StatusBadge status={req.urgency} showIcon={false} />
                  </div>

                  {req.description && (
                    <p className="text-sm leading-relaxed text-ink-500 line-clamp-2">
                      {req.description}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                    <span>
                      {REQUIREMENT_CATEGORY_LABELS[req.category] ?? req.category}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {req.location.city}, {req.location.state}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      By {formatShortDate(req.requiredByDate)}
                    </span>
                  </div>

                  {/* Quantity breakdown */}
                  <div className="space-y-2 pt-1">
                    <ProgressBar
                      percent={progress}
                      label={`${req.resourceName} fulfillment progress`}
                      tone={progress >= 75 ? "forest" : "teal"}
                    />
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-soft p-3 text-xs">
                      <div>
                        <span className="text-ink-500">Required</span>
                        <p className="font-bold text-ink-900">
                          {req.requiredQuantity} {req.unit}
                        </p>
                      </div>
                      <div>
                        <span className="text-ink-500">On Hand</span>
                        <p className="font-bold text-ink-900">
                          {req.onHandQuantity} {req.unit}
                        </p>
                      </div>
                      <div>
                        <span className="text-ink-500">Fulfilled</span>
                        <p className="font-bold text-forest-700">
                          {req.fulfilledQuantity} {req.unit}
                        </p>
                      </div>
                      <div>
                        <span className="text-ink-500">Remaining</span>
                        <p className="font-bold text-coral-600">
                          {req.shortageQuantity} {req.unit}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Associated campaign CTA */}
                  <div className="mt-auto pt-2 space-y-2">
                    {hasActiveCampaign && req.campaign ? (
                      <>
                        <p className="text-[11px] text-ink-500 line-clamp-1">
                          Linked campaign:{" "}
                          <strong className="text-ink-800">
                            {req.campaign.title}
                          </strong>
                        </p>
                        <Link
                          href={`/donor/donate/${req.campaign.id}?requirementId=${encodeURIComponent(req._id)}`}
                          className="flex w-full items-center justify-center rounded-xl bg-coral-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-coral-600"
                        >
                          Contribute to Need (Sandbox)
                        </Link>
                      </>
                    ) : (
                      <p className="rounded-xl border border-dashed border-surface-line bg-surface-soft px-3 py-2 text-center text-xs text-ink-500">
                        No active campaign linked for monetary donations yet.
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={(next) => {
              setPage(next);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </>
      )}
    </div>
  );
}
