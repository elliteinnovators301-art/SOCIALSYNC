"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ClipboardList,
  FileBarChart2,
  HandCoins,
  Megaphone,
  Plus,
  Receipt,
  Users,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ImpactStatCard } from "@/components/public/ImpactStatCard";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { SectionHeading } from "@/components/public/SectionHeading";
import { ErrorState } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import {
  computeProgressPercent,
  formatMinorCurrency,
  formatShortDate,
} from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { TenantCampaignDto, TenantDonationDto } from "../types/ngo.types";

export function NgoDashboard() {
  const { memberships, activeNgoId, activeNgo } = useNgoWorkspace();
  const activeRole =
    memberships.find((m) => m.ngoProfileId === activeNgoId)?.role ?? null;
  const isOwnerOrAdmin =
    activeRole === "NGO_OWNER" || activeRole === "NGO_ADMIN";
  const canReadDonations =
    isOwnerOrAdmin || activeRole === "FINANCE_MANAGER";
  const canManageRequirements =
    isOwnerOrAdmin || activeRole === "COORDINATOR";
  const canManageVolunteers =
    isOwnerOrAdmin || activeRole === "COORDINATOR";
  const canManageExpenses =
    isOwnerOrAdmin || activeRole === "FINANCE_MANAGER";
  const canCreateCampaigns =
    isOwnerOrAdmin || activeRole === "CAMPAIGN_MANAGER";
  const canReadImpactReports =
    isOwnerOrAdmin ||
    activeRole === "CAMPAIGN_MANAGER" ||
    activeRole === "FINANCE_MANAGER";

  const [campaigns, setCampaigns] = useState<TenantCampaignDto[]>([]);
  const [campaignsTotal, setCampaignsTotal] = useState(0);
  const [donations, setDonations] = useState<TenantDonationDto[]>([]);
  const [requirementsTotal, setRequirementsTotal] = useState(0);
  const [opportunitiesTotal, setOpportunitiesTotal] = useState(0);
  const [expensesTotal, setExpensesTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const [campsRes, donsRes, reqsRes, oppsRes, expRes] =
        await Promise.allSettled([
          ngoApi.listCampaigns(activeNgoId, { page: 1, limit: 5 }),
          canReadDonations
            ? ngoApi.listDonations(activeNgoId, { page: 1, limit: 5 })
            : Promise.resolve(null),
          canManageRequirements
            ? ngoApi.listRequirements(activeNgoId, { page: 1, limit: 1 })
            : Promise.resolve(null),
          canManageVolunteers
            ? ngoApi.listOpportunities(activeNgoId, { page: 1, limit: 1 })
            : Promise.resolve(null),
          canManageExpenses
            ? ngoApi.listExpenses(activeNgoId, { page: 1, limit: 1 })
            : Promise.resolve(null),
        ]);

      if (campsRes.status === "rejected") {
        setError(mapErrorToUserMessage(campsRes.reason));
        return;
      }

      if (campsRes.status === "fulfilled" && campsRes.value.data) {
        setCampaigns(campsRes.value.data.items);
        setCampaignsTotal(campsRes.value.data.pagination.total);
      }
      if (donsRes.status === "fulfilled" && donsRes.value?.data) {
        setDonations(donsRes.value.data.items);
      } else {
        setDonations([]);
      }
      if (reqsRes.status === "fulfilled" && reqsRes.value?.data) {
        setRequirementsTotal(reqsRes.value.data.pagination.total);
      } else {
        setRequirementsTotal(0);
      }
      if (oppsRes.status === "fulfilled" && oppsRes.value?.data) {
        setOpportunitiesTotal(oppsRes.value.data.pagination.total);
      } else {
        setOpportunitiesTotal(0);
      }
      if (expRes.status === "fulfilled" && expRes.value?.data) {
        setExpensesTotal(expRes.value.data.pagination.total);
      } else {
        setExpensesTotal(0);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    activeNgoId,
    canReadDonations,
    canManageRequirements,
    canManageVolunteers,
    canManageExpenses,
  ]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const raisedByCurrency = Array.from(
    campaigns
      .reduce((map, c) => {
        const cur = (c.currency || "INR").toUpperCase();
        map.set(cur, (map.get(cur) ?? 0) + (c.totalRaisedMinor ?? 0));
        return map;
      }, new Map<string, number>())
      .entries()
  ).sort(([a], [b]) => a.localeCompare(b));
  const raisedSummary =
    raisedByCurrency.length === 0
      ? formatMinorCurrency(0, "INR")
      : raisedByCurrency
          .map(([cur, minor]) => formatMinorCurrency(minor, cur))
          .join(" · ");

  const campaignColumns: DataTableColumn<TenantCampaignDto>[] = [
    {
      key: "title",
      header: "Campaign",
      render: (c) => (
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-ink-900 line-clamp-1">{c.title}</p>
          <p className="text-xs text-ink-500">
            Ends {formatShortDate(c.endDate)}
          </p>
        </div>
      ),
    },
    {
      key: "progress",
      header: "Funding Progress",
      render: (c) => {
        const pct = computeProgressPercent(c.totalRaisedMinor, c.goalAmountMinor);
        return (
          <div className="w-40 space-y-1">
            <ProgressBar percent={pct} tone="forest" />
            <p className="text-[11px] text-ink-500">
              {formatMinorCurrency(c.totalRaisedMinor, c.currency)} /{" "}
              {formatMinorCurrency(c.goalAmountMinor, c.currency)} ({pct}%)
            </p>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (c) => <StatusBadge status={c.status} />,
    },
  ];

  const donationColumns: DataTableColumn<TenantDonationDto>[] = [
    {
      key: "donor",
      header: "Donor",
      render: (d) => (
        <span className="text-sm font-medium text-ink-900">
          {d.isAnonymous ? "Anonymous Donor" : d.donorName ?? "Supporter"}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (d) => (
        <span className="font-bold text-ink-900">
          {formatMinorCurrency(d.amountMinor, d.currency)}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (d) => (
        <span className="text-xs text-ink-500">
          {formatShortDate(d.donationDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (d) => <StatusBadge status={d.status} />,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Verification notice */}
      {activeNgo && activeNgo.verificationStatus !== "VERIFIED" && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-amber-950">
                Verification status: {activeNgo.verificationStatus}
              </p>
              <p className="text-xs text-amber-900">
                Submit verification documents so moderators can approve your NGO
                for submitting/publishing campaigns and inter-NGO transfers.
              </p>
            </div>
          </div>
          <Link
            href="/ngo/profile"
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Manage Verification
          </Link>
        </div>
      )}

      {/* Quick actions hero */}
      <section className="rounded-3xl border border-surface-line bg-white p-6 shadow-card sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              Operations Hub
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900">
              {activeNgo?.organizationName ?? "Your NGO Workspace"}
            </h2>
            <p className="max-w-2xl text-sm text-ink-500">
              Manage fundraising campaigns, sandbox donations, volunteer shifts,
              resource shortages, expenses, and verified impact reports.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {canCreateCampaigns && (
              <Link
                href="/ngo/campaigns/new"
                className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Campaign</span>
              </Link>
            )}
            {canManageRequirements && (
              <Link
                href="/ngo/requirements/new"
                className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
              >
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
                <span>Add Requirement</span>
              </Link>
            )}
            {canReadImpactReports && (
              <Link
                href="/ngo/impact-reports"
                className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
              >
                <FileBarChart2 className="h-4 w-4" aria-hidden="true" />
                <span>Impact Reports</span>
              </Link>
            )}
          </div>
        </div>
      </section>

      {error ? (
        <ErrorState
          title="Unable to load NGO dashboard"
          description={error}
          onRetry={() => void loadDashboard()}
        />
      ) : (
        <>
          <section
            aria-label="NGO key metrics"
            className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <ImpactStatCard
              label="Campaigns"
              value={loading ? "—" : String(campaignsTotal)}
              hint="Total drafted & active"
              icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
              tone="forest"
            />
            <ImpactStatCard
              label="Raised (Page Total)"
              value={loading ? "—" : raisedSummary}
              hint="Excludes failed payments"
              icon={<HandCoins className="h-5 w-5" aria-hidden="true" />}
              tone="teal"
            />
            <ImpactStatCard
              label="Volunteer Roles"
              value={loading || !canManageVolunteers ? "—" : String(opportunitiesTotal)}
              hint={
                canManageVolunteers
                  ? "Published & draft opportunities"
                  : "Requires Coordinator/Admin access"
              }
              icon={<Users className="h-5 w-5" aria-hidden="true" />}
              tone="forest"
            />
            <ImpactStatCard
              label="Requirements / Expenses"
              value={
                loading
                  ? "—"
                  : `${canManageRequirements ? requirementsTotal : "—"} / ${canManageExpenses ? expensesTotal : "—"}`
              }
              hint="Tracked supplies & ledger items"
              icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
              tone="coral"
            />
          </section>

          <section className="space-y-4">
            <SectionHeading
              eyebrow="Fundraising"
              title="Recent Campaigns"
              action={
                <Link
                  href="/ngo/campaigns"
                  className="inline-flex items-center gap-1 text-sm font-semibold text-forest-700 hover:underline"
                >
                  <span>Manage all</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />
            <DataTable
              caption="Recent NGO campaigns"
              columns={campaignColumns}
              data={campaigns}
              keyExtractor={(c) => c.id}
              loading={loading}
              emptyTitle="No campaigns yet"
              emptyDescription="Create your first campaign draft to start coordinating transparent funding."
              emptyAction={
                <Link
                  href="/ngo/campaigns/new"
                  className="rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
                >
                  Create Campaign
                </Link>
              }
              renderActions={(c) => (
                <div className="inline-flex items-center gap-1.5">
                  <Link
                    href={`/ngo/campaigns/${c.id}/edit`}
                    className="rounded-lg border border-surface-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:border-forest-600"
                  >
                    Edit
                  </Link>
                  <Link
                    href={`/ngo/campaigns/${c.id}/updates`}
                    className="rounded-lg border border-surface-line bg-white px-2.5 py-1.5 text-xs font-semibold text-forest-700 hover:border-forest-600"
                  >
                    Updates
                  </Link>
                </div>
              )}
            />
          </section>

          {canReadDonations && (
            <section className="space-y-4">
              <SectionHeading
                eyebrow="Ledger"
                title="Recent Donations"
                action={
                  <Link
                    href="/ngo/donations"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-forest-700 hover:underline"
                  >
                    <span>View donation ledger</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
              <DataTable
                caption="Recent sandbox donations"
                columns={donationColumns}
                data={donations}
                keyExtractor={(d, idx) => d.id ?? d._id ?? String(idx)}
                loading={loading}
                emptyTitle="No donations recorded yet"
                emptyDescription="Incoming sandbox contributions will appear here with donor anonymity automatically respected."
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
