"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { CampaignCard } from "@/components/public/CampaignCard";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import {
  CampaignGridSkeleton,
  EmptyState,
  ErrorState,
  Pagination,
} from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import { CATEGORY_LABELS } from "@/lib/format";
import type {
  CampaignCategory,
  PublicCampaignDto,
  PublicNgoDto,
} from "@/types/public.types";

const CATEGORIES = Object.keys(CATEGORY_LABELS) as CampaignCategory[];
type SortOption = "latest" | "deadline" | "progress";

export default function CampaignsPage() {
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<CampaignCategory | "">("");
  const [ngoProfileId, setNgoProfileId] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "ACTIVE" | "APPROVED" | "COMPLETED">("");
  const [sortOption, setSortOption] = useState<SortOption>("latest");
  const [page, setPage] = useState(1);

  const [ngos, setNgos] = useState<PublicNgoDto[]>([]);
  const [campaigns, setCampaigns] = useState<PublicCampaignDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    publicApi
      .listNgos({ limit: 100 })
      .then((res) => {
        if (active && res.data) setNgos(res.data.items);
      })
      .catch(() => {
        // Non-blocking: NGO filter stays empty if unavailable.
      });
    return () => {
      active = false;
    };
  }, []);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sortBy =
        sortOption === "deadline"
          ? "endDate"
          : sortOption === "progress"
            ? "totalRaisedMinor"
            : "createdAt";
      const sortOrder = sortOption === "deadline" ? "asc" : "desc";

      const res = await publicApi.listCampaigns({
        page,
        limit: 9,
        category,
        search: searchQuery || undefined,
        ngoProfileId: ngoProfileId || undefined,
        sortBy,
        sortOrder,
      });

      if (!res.data) {
        setCampaigns([]);
        setTotalPages(1);
        setTotalCount(0);
        setError("Received an unexpected empty response from the server.");
        return;
      }

      let items = res.data.items;
      // Backend public endpoint returns APPROVED/ACTIVE/COMPLETED without a status param;
      // apply optional status narrowing on the returned page and disclose when active.
      if (statusFilter) {
        items = items.filter((c) => c.status === statusFilter);
      }

      setCampaigns(items);
      setTotalPages(res.data.pagination.totalPages);
      setTotalCount(
        statusFilter ? items.length : res.data.pagination.total
      );
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, category, searchQuery, ngoProfileId, sortOption, statusFilter]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  }

  function handleReset() {
    setSearchInput("");
    setSearchQuery("");
    setCategory("");
    setNgoProfileId("");
    setStatusFilter("");
    setSortOption("latest");
    setPage(1);
  }

  const ngoNameMap = new Map(ngos.map((n) => [n.id, n.organizationName]));

  return (
    <div className="flex min-h-screen flex-col bg-surface-soft text-ink-900">
      <PublicNavbar />

      <main className="flex-1">
        {/* Photographic header banner */}
        <section className="relative overflow-hidden bg-forest-900 text-white">
          <img
            src="/images/campaigns/clean-water.jpg"
            alt="Illustrative banner representing community relief campaigns"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-ink-950/90 via-forest-900/75 to-transparent"
          />
          <div className="container-page relative z-10 py-14 lg:py-16">
            <p className="text-xs font-semibold uppercase tracking-widest text-forest-200">
              Campaign Explorer
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Explore Verified Public Campaigns
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base">
              Only approved, active, and completed campaigns are displayed here.
              Draft and unapproved submissions remain private to their owning NGO
              workspace.
            </p>
          </div>
        </section>

        <section className="container-page py-10 space-y-8">
          {/* Search & filter bar */}
          <div className="rounded-2xl border border-surface-line bg-white p-5 space-y-4">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search campaigns by title, summary, or need…"
                  aria-label="Search campaigns"
                  className="w-full rounded-xl border border-surface-line bg-surface-soft py-2.5 pl-10 pr-4 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-100"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
              >
                Search
              </button>
            </form>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <label
                  htmlFor="filter-category"
                  className="text-xs font-semibold text-ink-500"
                >
                  Category
                </label>
                <select
                  id="filter-category"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value as CampaignCategory | "");
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
                >
                  <option value="">All Categories</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-ngo"
                  className="text-xs font-semibold text-ink-500"
                >
                  NGO
                </label>
                <select
                  id="filter-ngo"
                  value={ngoProfileId}
                  onChange={(e) => {
                    setNgoProfileId(e.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
                >
                  <option value="">All Verified NGOs</option>
                  {ngos.map((ngo) => (
                    <option key={ngo.id} value={ngo.id}>
                      {ngo.organizationName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-status"
                  className="text-xs font-semibold text-ink-500"
                >
                  Status (page filter)
                </label>
                <select
                  id="filter-status"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as "" | "ACTIVE" | "APPROVED" | "COMPLETED"
                    )
                  }
                  className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
                >
                  <option value="">All Published</option>
                  <option value="ACTIVE">Active</option>
                  <option value="APPROVED">Approved</option>
                  <option value="COMPLETED">Completed</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-sort"
                  className="text-xs font-semibold text-ink-500"
                >
                  Sort by
                </label>
                <select
                  id="filter-sort"
                  value={sortOption}
                  onChange={(e) => {
                    setSortOption(e.target.value as SortOption);
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
                >
                  <option value="latest">Latest</option>
                  <option value="deadline">Ending Soonest</option>
                  <option value="progress">Highest Raised</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm font-semibold text-ink-700 transition hover:bg-surface-line/60"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-line pt-3 text-xs text-ink-500">
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                {loading
                  ? "Loading campaigns…"
                  : `${totalCount} campaign${totalCount === 1 ? "" : "s"} found`}
              </span>
              {statusFilter && (
                <span className="text-amber-700">
                  Status filter applies to the current result page.
                </span>
              )}
            </div>
          </div>

          {/* Results */}
          {loading ? (
            <CampaignGridSkeleton count={6} />
          ) : error ? (
            <ErrorState description={error} onRetry={() => void loadCampaigns()} />
          ) : campaigns.length === 0 ? (
            <EmptyState
              title="No matching campaigns found"
              description="No published campaigns match your current filters yet. Try resetting filters or check back after NGOs publish and moderators approve campaigns."
              action={
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
                >
                  Clear Filters
                </button>
              }
            />
          ) : (
            <>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {campaigns.map((campaign) => (
                  <CampaignCard
                    key={campaign.id}
                    campaign={campaign}
                    ngoName={ngoNameMap.get(campaign.ngoProfileId)}
                    isNgoVerified={true}
                  />
                ))}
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
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
