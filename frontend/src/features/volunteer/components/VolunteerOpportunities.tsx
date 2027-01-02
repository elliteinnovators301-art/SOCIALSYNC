"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Globe,
  MapPin,
  RotateCcw,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, Pagination } from "@/components/public/UiStates";
import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import { volunteerApi } from "../services/volunteer.api";
import type {
  VolunteerOpportunityDto,
  VolunteerProfileDto,
} from "../types/volunteer.types";
import { computeRuleBasedMatch } from "../validators/volunteer.validators";

export function VolunteerOpportunities() {
  const [cityInput, setCityInput] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const [skillQuery, setSkillQuery] = useState("");
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"createdAt" | "title">("createdAt");
  const [page, setPage] = useState(1);

  const [profile, setProfile] = useState<VolunteerProfileDto | null>(null);
  const [opportunities, setOpportunities] = useState<VolunteerOpportunityDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    volunteerApi
      .getMyProfile()
      .then((res) => {
        if (active && res.data?.profile) {
          setProfile(res.data.profile);
        }
      })
      .catch((err) => {
        if (
          active &&
          err instanceof ApiClientError &&
          err.statusCode === 404
        ) {
          setProfile(null);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const loadOpportunities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await volunteerApi.listOpportunities({
        page,
        limit: 9,
        city: cityQuery || undefined,
        skill: skillQuery || undefined,
        sortBy,
        sortOrder: sortBy === "title" ? "asc" : "desc",
      });
      if (res.data) {
        setOpportunities(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
        setTotalCount(res.data.pagination.total);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, cityQuery, skillQuery, sortBy]);

  useEffect(() => {
    void loadOpportunities();
  }, [loadOpportunities]);

  function handleFilterSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setCityQuery(cityInput.trim());
    setSkillQuery(skillInput.trim().toLowerCase());
  }

  function handleReset() {
    setCityInput("");
    setCityQuery("");
    setSkillInput("");
    setSkillQuery("");
    setRemoteOnly(false);
    setSortBy("createdAt");
    setPage(1);
  }

  const visibleOpportunities = useMemo(() => {
    const filtered = remoteOnly
      ? opportunities.filter((o) => o.location.isRemote)
      : opportunities;

    return filtered.map((opp) => ({
      opp,
      match: computeRuleBasedMatch(profile, opp),
    }));
  }, [opportunities, remoteOnly, profile]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs leading-relaxed text-tealbrand-700">
        <strong>Explainable Rule-Based Matching:</strong> Compatibility scores
        (0–100%) are calculated deterministically from your saved skills (65%)
        and preferred city/remote setting (35%) — never a black-box ML model.{" "}
        {!profile && (
          <Link
            href="/volunteer/profile"
            className="font-semibold underline hover:text-ink-900"
          >
            Set up your profile
          </Link>
        )}
      </div>

      {/* Filters */}
      <section className="rounded-2xl border border-surface-line bg-white p-5 space-y-4">
        <form
          onSubmit={handleFilterSubmit}
          className="grid gap-3 md:grid-cols-12"
        >
          <div className="relative md:col-span-5">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="City (e.g., Pune, Mumbai, Delhi)…"
              aria-label="Filter opportunities by city"
              className="w-full rounded-xl border border-surface-line bg-surface-soft py-2.5 pl-10 pr-4 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-100"
            />
          </div>
          <div className="relative md:col-span-5">
            <input
              type="search"
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              placeholder="Skill (e.g., first aid, logistics, teaching)…"
              aria-label="Filter opportunities by required skill"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-4 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-100"
            />
          </div>
          <button
            type="submit"
            className="md:col-span-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
          >
            Filter
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-700">
              <input
                type="checkbox"
                checked={remoteOnly}
                onChange={(e) => setRemoteOnly(e.target.checked)}
                className="h-4 w-4 rounded border-surface-line text-forest-600 focus:ring-forest-600"
              />
              <span>Remote-friendly only</span>
            </label>

            <div className="flex items-center gap-2">
              <label
                htmlFor="opp-sort"
                className="text-xs font-medium text-ink-500"
              >
                Sort:
              </label>
              <select
                id="opp-sort"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as "createdAt" | "title");
                  setPage(1);
                }}
                className="rounded-lg border border-surface-line bg-surface-soft px-2.5 py-1.5 text-xs font-medium text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none"
              >
                <option value="createdAt">Newest first</option>
                <option value="title">Title (A–Z)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-ink-500">
              {loading
                ? "Loading…"
                : `${totalCount} open opportunit${totalCount === 1 ? "y" : "ies"}`}
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </section>

      {/* Results */}
      {error ? (
        <ErrorState
          title="Could not load volunteer opportunities"
          description={error}
          onRetry={() => void loadOpportunities()}
        />
      ) : loading ? (
        <div
          aria-busy="true"
          className="grid gap-5 md:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-2xl border border-surface-line bg-white p-5"
            >
              <div className="h-5 w-3/4 rounded bg-surface-soft" />
              <div className="mt-3 h-4 w-full rounded bg-surface-soft" />
              <div className="mt-2 h-4 w-2/3 rounded bg-surface-soft" />
              <div className="mt-8 h-9 w-full rounded-xl bg-surface-soft" />
            </div>
          ))}
        </div>
      ) : visibleOpportunities.length === 0 ? (
        <EmptyState
          title="No matching volunteer opportunities"
          description="Try widening your city or skill filter, or check back soon for newly published shifts."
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
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {visibleOpportunities.map(({ opp, match }) => (
              <article
                key={opp._id}
                className="flex flex-col rounded-2xl border border-surface-line bg-white p-5 space-y-4 transition hover:border-forest-200 hover:shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={opp.status} showIcon={false} />
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          opp.registrationMode === "NGO_APPROVAL_REQUIRED"
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-forest-200 bg-forest-50 text-forest-700"
                        }`}
                      >
                        {opp.registrationMode === "NGO_APPROVAL_REQUIRED"
                          ? "Approval Required"
                          : "Instant Confirmation"}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-ink-900 line-clamp-2 pt-1">
                      {opp.title}
                    </h2>
                  </div>
                  {match && (
                    <span
                      title={match.reasons.join(" ")}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-1 text-xs font-bold text-tealbrand-700"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      {match.score}% match
                    </span>
                  )}
                </div>

                <p className="text-sm leading-relaxed text-ink-500 line-clamp-3">
                  {opp.description}
                </p>

                <div className="space-y-2 text-xs text-ink-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                      {opp.location.city}, {opp.location.state}
                    </span>
                    {opp.location.isRemote && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2 py-0.5 text-[11px] font-semibold text-tealbrand-700">
                        <Globe className="h-3 w-3" aria-hidden="true" />
                        Remote
                      </span>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-ink-500">
                    <Users className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                    <span>
                      {opp.requiredVolunteers} volunteer
                      {opp.requiredVolunteers === 1 ? "" : "s"} needed
                    </span>
                  </div>
                </div>

                {opp.requiredSkills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {opp.requiredSkills.slice(0, 4).map((skill) => {
                      const matched = match?.matchedSkills.includes(
                        skill.trim().toLowerCase()
                      );
                      return (
                        <span
                          key={skill}
                          className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
                            matched
                              ? "border-forest-200 bg-forest-50 text-forest-700"
                              : "border-surface-line bg-surface-soft text-ink-700"
                          }`}
                        >
                          {humanizeLabel(skill)}
                        </span>
                      );
                    })}
                    {opp.requiredSkills.length > 4 && (
                      <span className="px-1.5 py-0.5 text-[11px] text-ink-400">
                        +{opp.requiredSkills.length - 4}
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-auto pt-1">
                  <Link
                    href={`/volunteer/opportunities/${opp._id}`}
                    className="inline-flex w-full items-center justify-center rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
                  >
                    View Details &amp; Shifts
                  </Link>
                </div>
              </article>
            ))}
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
    </div>
  );
}
