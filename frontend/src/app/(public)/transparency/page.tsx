"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  FileCheck2,
  PackageCheck,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { ImpactStatCard } from "@/components/public/ImpactStatCard";
import { ProgressBar, VerificationBadge } from "@/components/public/ProgressAndBadge";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import {
  formatMinorCurrency,
  formatShortDate,
  humanizeLabel,
} from "@/lib/format";
import type {
  PublicCampaignDto,
  PublicImpactReportDto,
  PublicNgoDto,
  PublicRequirementDto,
  PublicResourceListingDto,
} from "@/types/public.types";

export default function TransparencyPage() {
  const [ngos, setNgos] = useState<PublicNgoDto[]>([]);
  const [campaigns, setCampaigns] = useState<PublicCampaignDto[]>([]);
  const [requirements, setRequirements] = useState<PublicRequirementDto[]>([]);
  const [resources, setResources] = useState<PublicResourceListingDto[]>([]);
  const [impactReports, setImpactReports] = useState<PublicImpactReportDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedNgoId, setSelectedNgoId] = useState("");
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [ngosRes, campsRes, reqsRes, resListingsRes] = await Promise.all([
          publicApi.listNgos({ limit: 100 }),
          publicApi.listCampaigns({ limit: 100 }),
          publicApi.listRequirements({ limit: 100 }),
          publicApi.listResourceListings({ limit: 100 }),
        ]);

        if (!active) return;
        if (
          !ngosRes.data ||
          !campsRes.data ||
          !reqsRes.data ||
          !resListingsRes.data
        ) {
          setError("Received an unexpected empty response from the server.");
          return;
        }
        const campItems = campsRes.data.items;
        setNgos(ngosRes.data.items);
        setCampaigns(campItems);
        setRequirements(reqsRes.data.items);
        setResources(resListingsRes.data.items);

        // Fetch verified impact reports across up to 15 published campaigns
        const reportResults = await Promise.allSettled(
          campItems
            .slice(0, 15)
            .map((c) => publicApi.listCampaignImpactReports(c.id, 1, 10))
        );
        if (!active) return;
        const collected: PublicImpactReportDto[] = [];
        for (const r of reportResults) {
          if (r.status === "fulfilled" && r.value.data) {
            collected.push(...r.value.data.items);
          }
        }
        setImpactReports(collected);
      } catch (err) {
        if (!active) return;
        setError(mapErrorToUserMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const filteredCampaigns = useMemo(() => {
    return campaigns.filter((c) => {
      if (selectedNgoId && c.ngoProfileId !== selectedNgoId) return false;
      if (selectedCampaignId && c.id !== selectedCampaignId) return false;
      if (fromDate && c.startDate < fromDate) return false;
      if (toDate && c.startDate > `${toDate}T23:59:59.999Z`) return false;
      return true;
    });
  }, [campaigns, selectedNgoId, selectedCampaignId, fromDate, toDate]);

  const filteredRequirements = useMemo(() => {
    return requirements.filter((r) => {
      if (selectedNgoId && r.ngoProfileId !== selectedNgoId) return false;
      if (selectedCampaignId && r.campaignId !== selectedCampaignId) return false;
      return true;
    });
  }, [requirements, selectedNgoId, selectedCampaignId]);

  const filteredReports = useMemo(() => {
    return impactReports.filter((rep) => {
      if (selectedNgoId && rep.ngoProfileId !== selectedNgoId) return false;
      if (selectedCampaignId && rep.campaignId !== selectedCampaignId) return false;
      if (fromDate && rep.reportingPeriodStart < fromDate) return false;
      if (toDate && rep.reportingPeriodEnd > `${toDate}T23:59:59.999Z`) return false;
      return true;
    });
  }, [impactReports, selectedNgoId, selectedCampaignId, fromDate, toDate]);

  const totals = useMemo(() => {
    const received = filteredCampaigns.reduce(
      (sum, c) => sum + (c.totalRaisedMinor || 0),
      0
    );
    const spent = filteredCampaigns.reduce(
      (sum, c) => sum + (c.totalSpentMinor || 0),
      0
    );
    const goal = filteredCampaigns.reduce(
      (sum, c) => sum + (c.goalAmountMinor || 0),
      0
    );
    const utilizationPct =
      received > 0 ? Math.min(100, Math.round((spent / received) * 100)) : 0;
    const fundingPct =
      goal > 0 ? Math.min(100, Math.round((received / goal) * 100)) : 0;
    return {
      received,
      spent,
      goal,
      utilizationPct,
      fundingPct,
      currency: filteredCampaigns[0]?.currency ?? "INR",
    };
  }, [filteredCampaigns]);

  const ngoNameMap = new Map(ngos.map((n) => [n.id, n.organizationName]));
  const campaignTitleMap = new Map(campaigns.map((c) => [c.id, c.title]));

  function resetFilters() {
    setSelectedNgoId("");
    setSelectedCampaignId("");
    setFromDate("");
    setToDate("");
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-soft text-ink-900">
      <PublicNavbar />

      <main className="flex-1 container-page py-10 space-y-10">
        {/* Header */}
        <header className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
            Public Transparency Ledger
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
            Accountability &amp; Impact Transparency
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-ink-500 sm:text-base">
            Every figure on this dashboard is aggregated directly from live
            published backend API records. No placeholder or fabricated donation
            totals are ever shown.
          </p>
        </header>

        {/* Explicit Sandbox Notice */}
        <div
          id="sandbox-notice"
          role="note"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
            aria-hidden="true"
          />
          <div>
            <p className="font-bold">Sandbox Donation Simulation Notice</p>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
              SOCIALSYNC operates exclusively with simulated sandbox donation
              records for academic and demonstration transparency. No real
              monetary payments, cards, or bank transfers are processed.
            </p>
          </div>
        </div>

        {/* Filters */}
        <section className="rounded-2xl border border-surface-line bg-white p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <label htmlFor="tx-ngo" className="text-xs font-semibold text-ink-500">
                NGO
              </label>
              <select
                id="tx-ngo"
                value={selectedNgoId}
                onChange={(e) => {
                  setSelectedNgoId(e.target.value);
                  setSelectedCampaignId("");
                }}
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
              >
                <option value="">All Verified NGOs</option>
                {ngos.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.organizationName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tx-camp" className="text-xs font-semibold text-ink-500">
                Campaign
              </label>
              <select
                id="tx-camp"
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
              >
                <option value="">All Published Campaigns</option>
                {campaigns
                  .filter((c) => !selectedNgoId || c.ngoProfileId === selectedNgoId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tx-from" className="text-xs font-semibold text-ink-500">
                From Date
              </label>
              <input
                id="tx-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="tx-to" className="text-xs font-semibold text-ink-500">
                To Date
              </label>
              <input
                id="tx-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:outline-none"
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm font-semibold text-ink-700 hover:bg-surface-line/60"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </section>

        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-2xl border border-surface-line bg-white"
              />
            ))}
          </div>
        ) : error ? (
          <ErrorState description={error} />
        ) : (
          <>
            {/* Summary KPIs */}
            <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <ImpactStatCard
                label="Sandbox Funds Received"
                value={formatMinorCurrency(totals.received, totals.currency)}
                hint={`Across ${filteredCampaigns.length} published campaign(s)`}
                icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
                tone="forest"
              />
              <ImpactStatCard
                label="Recorded Funds Spent"
                value={formatMinorCurrency(totals.spent, totals.currency)}
                hint={`${totals.utilizationPct}% of received sandbox funds`}
                icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
                tone="teal"
              />
              <ImpactStatCard
                label="Open Requirements"
                value={String(filteredRequirements.length)}
                hint="Published supply needs seeking fulfillment"
                icon={<PackageCheck className="h-5 w-5" aria-hidden="true" />}
                tone="coral"
              />
              <ImpactStatCard
                label="Verified Impact Reports"
                value={String(filteredReports.length)}
                hint="Moderator-verified outcome publications"
                icon={<FileCheck2 className="h-5 w-5" aria-hidden="true" />}
                tone="forest"
              />
            </section>

            {/* Simple flat visual comparison panel */}
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-surface-line bg-white p-6 space-y-5">
                <h2 className="text-lg font-bold text-ink-900">
                  Funding vs. Utilization Breakdown
                </h2>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span>Funds Received vs. Goal</span>
                      <span>
                        {formatMinorCurrency(totals.received, totals.currency)} /{" "}
                        {formatMinorCurrency(totals.goal, totals.currency)} (
                        {totals.fundingPct}%)
                      </span>
                    </div>
                    <ProgressBar percent={totals.fundingPct} tone="forest" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span>Funds Spent vs. Received</span>
                      <span>
                        {formatMinorCurrency(totals.spent, totals.currency)} /{" "}
                        {formatMinorCurrency(totals.received, totals.currency)} (
                        {totals.utilizationPct}%)
                      </span>
                    </div>
                    <ProgressBar percent={totals.utilizationPct} tone="teal" />
                  </div>
                </div>
                <p className="text-xs text-ink-500">
                  Shared surplus listings currently published across the network:{" "}
                  <strong className="text-ink-900">{resources.length}</strong>.
                </p>
              </div>

              <div className="rounded-2xl border border-surface-line bg-white p-6 space-y-4">
                <h2 className="text-lg font-bold text-ink-900">
                  Campaign Ledger Preview
                </h2>
                {filteredCampaigns.length === 0 ? (
                  <EmptyState
                    title="No published campaigns match filters"
                    description="Records appear automatically once campaigns are approved and published."
                  />
                ) : (
                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                    {filteredCampaigns.map((c) => {
                      const pct =
                        c.goalAmountMinor > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (c.totalRaisedMinor / c.goalAmountMinor) * 100
                              )
                            )
                          : 0;
                      return (
                        <div
                          key={c.id}
                          className="rounded-xl border border-surface-line bg-surface-soft p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              href={`/campaigns/${c.id}`}
                              className="text-sm font-bold text-ink-900 hover:text-forest-700"
                            >
                              {c.title}
                            </Link>
                            <span className="shrink-0 text-xs font-semibold text-forest-700">
                              {pct}%
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-500">
                            {ngoNameMap.get(c.ngoProfileId) || "Verified NGO"} ·{" "}
                            Raised{" "}
                            {formatMinorCurrency(c.totalRaisedMinor, c.currency)}{" "}
                            · Spent{" "}
                            {formatMinorCurrency(c.totalSpentMinor, c.currency)}
                          </p>
                          <ProgressBar percent={pct} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Open Requirements & Fulfillment */}
            <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-5">
              <h2 className="text-xl font-bold text-ink-900">
                Published Requirements &amp; Fulfillment Status
              </h2>
              {filteredRequirements.length === 0 ? (
                <EmptyState
                  title="No published requirements yet"
                  description="Open supply shortages published by verified NGOs will be listed here transparently."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="border-b border-surface-line text-xs uppercase tracking-wider text-ink-500">
                      <tr>
                        <th className="py-3 pr-4">Resource</th>
                        <th className="py-3 pr-4">NGO</th>
                        <th className="py-3 pr-4">Urgency</th>
                        <th className="py-3 pr-4">On Hand</th>
                        <th className="py-3 pr-4">Fulfilled</th>
                        <th className="py-3 pr-4">Shortage</th>
                        <th className="py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-line">
                      {filteredRequirements.map((req) => (
                        <tr key={req._id}>
                          <td className="py-3 pr-4 font-semibold text-ink-900">
                            {req.resourceName}
                          </td>
                          <td className="py-3 pr-4 text-ink-600">
                            {ngoNameMap.get(req.ngoProfileId) || "Partner NGO"}
                          </td>
                          <td className="py-3 pr-4">
                            <span className="rounded-full bg-coral-50 px-2.5 py-0.5 text-xs font-semibold text-coral-600">
                              {humanizeLabel(req.urgency)}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-ink-700">
                            {req.onHandQuantity} {req.unit}
                          </td>
                          <td className="py-3 pr-4 text-ink-700">
                            {req.fulfilledQuantity} {req.unit}
                          </td>
                          <td className="py-3 pr-4 font-semibold text-coral-600">
                            {req.shortageQuantity} {req.unit}
                          </td>
                          <td className="py-3 text-xs font-medium text-ink-700">
                            {humanizeLabel(req.status)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Verified Impact Reports */}
            <section className="rounded-2xl border border-surface-line bg-white p-6 space-y-5">
              <h2 className="text-xl font-bold text-ink-900">
                Verified Impact Reports
              </h2>
              {filteredReports.length === 0 ? (
                <EmptyState
                  title="No verified impact reports available"
                  description="Moderator-verified impact reports will appear here as campaigns complete reporting milestones."
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {filteredReports.map((rep) => (
                    <article
                      key={rep._id}
                      className="rounded-2xl border border-surface-line bg-surface-soft p-5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold text-ink-900">
                          {rep.title}
                        </h3>
                        <VerificationBadge status="VERIFIED" />
                      </div>
                      <p className="text-xs text-ink-500">
                        {campaignTitleMap.get(rep.campaignId) || "Campaign"} ·{" "}
                        {formatShortDate(rep.reportingPeriodStart)} –{" "}
                        {formatShortDate(rep.reportingPeriodEnd)}
                      </p>
                      <p className="text-sm text-ink-700">
                        {rep.outcomesAchieved}
                      </p>
                      <p className="text-xs font-semibold text-forest-700">
                        Beneficiaries reached:{" "}
                        {rep.beneficiariesReached.toLocaleString("en-IN")} ·
                        Spent:{" "}
                        {formatMinorCurrency(rep.fundsSpentMinor, rep.currency)}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
