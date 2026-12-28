"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  HandHeart,
  Receipt,
  Wallet,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CampaignCard } from "@/components/public/CampaignCard";
import { ImpactStatCard } from "@/components/public/ImpactStatCard";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { SectionHeading } from "@/components/public/SectionHeading";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import {
  formatMinorCurrency,
  formatShortDate,
  humanizeLabel,
} from "@/lib/format";
import type { PublicCampaignDto, PublicNgoDto } from "@/types/public.types";
import { donorApi } from "../services/donor.api";
import type {
  DonorDonationDto,
  DonorDonationSummary,
  EnrichedPublicRequirementDto,
} from "../types/donor.types";
import { computeRequirementProgress } from "../validators/donor.validators";
import { SandboxNoticeBanner } from "./SandboxNoticeBanner";

const EMPTY_SUMMARY: DonorDonationSummary = {
  totalDonations: 0,
  succeededCount: 0,
  pendingCount: 0,
  failedCount: 0,
  reversedCount: 0,
  succeededTotalsByCurrency: [],
};

export function DonorDashboard() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<DonorDonationSummary>(EMPTY_SUMMARY);
  const [recentDonations, setRecentDonations] = useState<DonorDonationDto[]>([]);
  const [campaigns, setCampaigns] = useState<PublicCampaignDto[]>([]);
  const [ngos, setNgos] = useState<PublicNgoDto[]>([]);
  const [requirements, setRequirements] = useState<EnrichedPublicRequirementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, recentRes, campsRes, reqsRes, ngosRes] =
        await Promise.allSettled([
          donorApi.getMySummary(),
          donorApi.listMyDonations({
            page: 1,
            limit: 5,
            sortBy: "donationDate",
            sortOrder: "desc",
          }),
          publicApi.listCampaigns({ limit: 3, sortBy: "createdAt", sortOrder: "desc" }),
          donorApi.listRequirements({ limit: 3, sortBy: "shortageQuantity", sortOrder: "desc" }),
          publicApi.listNgos({ limit: 100 }),
        ]);

      if (
        summaryRes.status === "rejected" &&
        recentRes.status === "rejected"
      ) {
        setError(mapErrorToUserMessage(summaryRes.reason));
        return;
      }

      if (summaryRes.status === "fulfilled" && summaryRes.value.data?.summary) {
        setSummary(summaryRes.value.data.summary);
      }
      if (recentRes.status === "fulfilled" && recentRes.value.data) {
        setRecentDonations(recentRes.value.data.items);
      }
      if (campsRes.status === "fulfilled" && campsRes.value.data) {
        setCampaigns(campsRes.value.data.items);
      }
      if (reqsRes.status === "fulfilled" && reqsRes.value.data) {
        setRequirements(reqsRes.value.data.items);
      }
      if (ngosRes.status === "fulfilled" && ngosRes.value.data) {
        setNgos(ngosRes.value.data.items);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const ngoNameMap = new Map(ngos.map((n) => [n.id, n.organizationName]));

  const primaryCurrencyTotal = summary.succeededTotalsByCurrency[0];
  const donatedValue = loading
    ? "—"
    : primaryCurrencyTotal
      ? formatMinorCurrency(
          primaryCurrencyTotal.totalAmountMinor,
          primaryCurrencyTotal.currency
        )
      : formatMinorCurrency(0, "INR");

  const donatedHint =
    summary.succeededTotalsByCurrency.length > 1
      ? `Plus ${summary.succeededTotalsByCurrency
          .slice(1)
          .map((c) => formatMinorCurrency(c.totalAmountMinor, c.currency))
          .join(", ")}`
      : "Lifetime succeeded sandbox total";

  const recentColumns: DataTableColumn<DonorDonationDto>[] = [
    {
      key: "campaign",
      header: "Campaign",
      render: (item) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-900 line-clamp-1">
            {item.campaign?.title ?? "Campaign"}
          </p>
          <p className="text-xs text-ink-500 line-clamp-1">
            {item.ngo?.organizationName ?? "Verified NGO"}
          </p>
        </div>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(item.donationDate)}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (item) => (
        <span className="font-bold text-ink-900 whitespace-nowrap">
          {formatMinorCurrency(item.amountMinor, item.currency)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <StatusBadge status={item.status} />,
    },
  ];

  const firstName = user?.fullName.split(" ")[0] ?? "Supporter";

  return (
    <div className="space-y-8">
      <SandboxNoticeBanner />

      {/* Welcome hero card */}
      <section className="rounded-3xl border border-surface-line bg-white p-6 shadow-card sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              Welcome back
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              Hello, {firstName}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-500">
              Monitor your simulated contributions, inspect receipts, and connect
              directly with urgent NGO shortages across verified campaigns.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/donor/needs"
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Discover Needs</span>
            </Link>
            <Link
              href="/campaigns"
              className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft"
            >
              <HandHeart className="h-4 w-4" aria-hidden="true" />
              <span>Browse Campaigns</span>
            </Link>
          </div>
        </div>
      </section>

      {error ? (
        <ErrorState
          title="Unable to load donation summary"
          description={error}
          onRetry={() => void loadDashboard()}
        />
      ) : (
        <>
          {/* Lifetime KPI Stats */}
          <section
            aria-label="Lifetime donation statistics"
            className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <ImpactStatCard
              label="Total Donations"
              value={loading ? "—" : String(summary.totalDonations)}
              hint="All recorded sandbox attempts"
              icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
              tone="teal"
            />
            <ImpactStatCard
              label="Successful"
              value={loading ? "—" : String(summary.succeededCount)}
              hint="Completed sandbox pledges"
              icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              tone="forest"
            />
            <ImpactStatCard
              label="Pending"
              value={loading ? "—" : String(summary.pendingCount)}
              hint="Awaiting completion"
              icon={<Clock className="h-5 w-5" aria-hidden="true" />}
              tone="coral"
            />
            <ImpactStatCard
              label="Sandbox Amount Donated"
              value={donatedValue}
              hint={donatedHint}
              icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
              tone="forest"
            />
          </section>

          {/* Recent Donations */}
          <section className="space-y-4">
            <SectionHeading
              eyebrow="Activity"
              title="Recent Donations"
              action={
                <Link
                  href="/donor/donations"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
                >
                  <span>View full history</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />
            <DataTable
              caption="Recent sandbox donations"
              columns={recentColumns}
              data={recentDonations}
              keyExtractor={(item) => item.id}
              loading={loading}
              loadingRows={4}
              emptyTitle="No donations yet"
              emptyDescription="You have not made any simulated sandbox donations yet. Explore active campaigns or NGO needs to try your first contribution."
              emptyAction={
                <Link
                  href="/donor/needs"
                  className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
                >
                  Explore Needs
                </Link>
              }
              renderActions={(item) => (
                <Link
                  href={`/donor/donations/${item.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-forest-700 transition hover:border-forest-600 hover:bg-forest-50"
                >
                  <span>View details</span>
                </Link>
              )}
            />
          </section>
        </>
      )}

      {/* Urgent Needs Preview */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Need-Based Discovery"
          title="Priority NGO Requirements"
          action={
            <Link
              href="/donor/needs"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
            >
              <span>All open needs</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        />
        {requirements.length === 0 ? (
          <EmptyState
            title="No open requirements available"
            description="Verified NGO supply needs will appear here once published."
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            {requirements.map((req) => {
              const pct = computeRequirementProgress(
                req.onHandQuantity,
                req.fulfilledQuantity,
                req.requiredQuantity
              );
              return (
                <article
                  key={req._id}
                  className="flex flex-col rounded-2xl border border-surface-line bg-white p-5 space-y-3 transition hover:border-forest-200 hover:shadow-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-tealbrand-700">
                        {req.ngo?.organizationName ?? "Verified NGO"}
                      </p>
                      <h3 className="mt-0.5 text-base font-bold text-ink-900 line-clamp-1">
                        {req.resourceName}
                      </h3>
                    </div>
                    <StatusBadge status={req.urgency} showIcon={false} />
                  </div>
                  <ProgressBar percent={pct} tone="teal" />
                  <div className="flex items-center justify-between text-xs text-ink-500">
                    <span>
                      Shortage:{" "}
                      <strong className="text-coral-600">
                        {req.shortageQuantity} {req.unit}
                      </strong>
                    </span>
                    <span className="font-semibold text-ink-700">{pct}%</span>
                  </div>
                  {req.campaign && req.campaign.status === "ACTIVE" ? (
                    <Link
                      href={`/donor/donate/${req.campaign.id}?requirementId=${encodeURIComponent(req._id)}`}
                      className="mt-auto inline-flex w-full items-center justify-center rounded-xl bg-coral-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-coral-600"
                    >
                      Support via {humanizeLabel(req.category)}
                    </Link>
                  ) : (
                    <Link
                      href="/donor/needs"
                      className="mt-auto inline-flex w-full items-center justify-center rounded-xl border border-surface-line bg-surface-soft px-4 py-2 text-xs font-semibold text-ink-700 hover:border-forest-600"
                    >
                      View Requirement
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Campaigns Preview */}
      {campaigns.length > 0 && (
        <section className="space-y-4">
          <SectionHeading
            eyebrow="Campaigns"
            title="Support Active Causes"
            action={
              <Link
                href="/campaigns"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
              >
                <span>Explore all campaigns</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            }
          />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.map((camp) => (
              <div key={camp.id} className="flex flex-col gap-2">
                <CampaignCard
                  campaign={camp}
                  ngoName={ngoNameMap.get(camp.ngoProfileId)}
                  isNgoVerified
                />
                {camp.status === "ACTIVE" && (
                  <Link
                    href={`/donor/donate/${camp.id}`}
                    className="flex w-full items-center justify-center rounded-xl bg-coral-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-coral-600"
                  >
                    Donate Now (Sandbox)
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
