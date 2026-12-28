"use client";

import React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  ClipboardCheck,
  FileBarChart2,
  Megaphone,
  Receipt,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge, type StatusTone } from "@/components/common/StatusBadge";
import { SectionHeading } from "@/components/public/SectionHeading";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { humanizeLabel } from "@/lib/format";
import { useModeratorDashboard } from "../hooks/useModeratorHooks";
import type {
  ModerationQueueKey,
  PlatformAuditLogItem,
} from "../types/moderator.types";

interface SummaryCardConfig {
  key: ModerationQueueKey;
  label: string;
  href: string;
  scopeLabel: string;
  scopeTone: "warning" | "success";
  hint: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone: "forest" | "teal" | "coral";
}

const SUMMARY_CARDS: readonly SummaryCardConfig[] = [
  {
    key: "ngos",
    label: "Pending NGO Verifications",
    href: "/moderator/ngos",
    scopeLabel: "Total · incl. self",
    scopeTone: "warning",
    hint: "Total pending; includes any self-created NGOs (SoD enforced on review).",
    icon: Building2,
    tone: "forest",
  },
  {
    key: "campaigns",
    label: "Pending Campaign Reviews",
    href: "/moderator/campaigns",
    scopeLabel: "Total · incl. self",
    scopeTone: "warning",
    hint: "Total pending; includes any self-created campaigns (SoD enforced on review).",
    icon: Megaphone,
    tone: "teal",
  },
  {
    key: "fulfillments",
    label: "Pending Fulfillments",
    href: "/moderator/fulfillments",
    scopeLabel: "Actionable · SoD filtered",
    scopeTone: "success",
    hint: "Excludes fulfillment records you submitted.",
    icon: ClipboardCheck,
    tone: "coral",
  },
  {
    key: "expenses",
    label: "Pending Expenses",
    href: "/moderator/expenses",
    scopeLabel: "Actionable · SoD filtered",
    scopeTone: "success",
    hint: "Active expenses excluding those you submitted.",
    icon: Receipt,
    tone: "teal",
  },
  {
    key: "impactReports",
    label: "Pending Impact Reports",
    href: "/moderator/impact-reports",
    scopeLabel: "Actionable · SoD filtered",
    scopeTone: "success",
    hint: "Submitted non-draft reports excluding those you created.",
    icon: FileBarChart2,
    tone: "forest",
  },
];

function getIconToneClasses(tone: SummaryCardConfig["tone"]): string {
  if (tone === "teal") return "bg-tealbrand-50 text-tealbrand-700";
  if (tone === "coral") return "bg-coral-50 text-coral-600";
  return "bg-forest-50 text-forest-700";
}

function resolveAuditActionTone(action: string): StatusTone {
  const upper = action.toUpperCase();
  if (
    upper.includes("VERIFIED") ||
    upper.includes("APPROVED") ||
    upper.includes("SUCCEEDED")
  ) {
    return "success";
  }
  if (
    upper.includes("REJECTED") ||
    upper.includes("SUSPENDED") ||
    upper.includes("REVERSED") ||
    upper.includes("FAILED") ||
    upper.includes("VOIDED")
  ) {
    return "error";
  }
  if (upper.includes("PENDING") || upper.includes("DISPUTED")) {
    return "warning";
  }
  if (upper.includes("ACCESSED") || upper.includes("SUBMITTED")) {
    return "info";
  }
  return "neutral";
}

function formatAuditTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function shortIdSuffix(id: string | undefined): string | null {
  if (!id) return null;
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export function ModeratorDashboard() {
  const { user } = useAuth();
  const { metrics, activity, isRefreshing, refresh } = useModeratorDashboard(8);

  const firstName = user?.fullName.split(" ")[0] ?? "Moderator";

  const totalPending = Object.values(metrics).reduce((acc, m) => {
    return m.count !== null ? acc + m.count : acc;
  }, 0);
  const allCountsLoaded = Object.values(metrics).every(
    (m) => !m.loading && m.error === null && m.count !== null
  );
  const anyCountLoading = Object.values(metrics).some((m) => m.loading);
  const failedCountCount = Object.values(metrics).filter(
    (m) => !m.loading && m.error !== null
  ).length;

  const auditColumns: DataTableColumn<PlatformAuditLogItem>[] = [
    {
      key: "action",
      header: "Action",
      render: (item) => (
        <StatusBadge
          status={item.action}
          label={humanizeLabel(item.action)}
          tone={resolveAuditActionTone(item.action)}
        />
      ),
    },
    {
      key: "entity",
      header: "Entity Type",
      render: (item) => {
        const suffix = shortIdSuffix(item.entityId);
        return (
          <div className="min-w-0">
            <p className="font-semibold text-ink-900 whitespace-nowrap">
              {item.entityType}
            </p>
            {suffix && (
              <p className="font-mono text-[11px] text-ink-400">{suffix}</p>
            )}
          </div>
        );
      },
    },
    {
      key: "actor",
      header: "Actor",
      render: (item) => {
        const roleLabel = item.actorRole
          ? humanizeLabel(item.actorRole)
          : "System";
        const suffix = shortIdSuffix(item.actorUserId);
        return (
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-900 whitespace-nowrap">
              {roleLabel}
            </p>
            {suffix && (
              <p className="font-mono text-[11px] text-ink-400">{suffix}</p>
            )}
          </div>
        );
      },
    },
    {
      key: "timestamp",
      header: "Timestamp",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatAuditTimestamp(item.timestamp)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Governance / Separation of Duties notice */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3.5 text-sm text-tealbrand-700"
      >
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-tealbrand-600"
          aria-hidden="true"
        />
        <p className="leading-relaxed">
          <span className="font-semibold">Separation of Duties enforced:</span>{" "}
          You cannot review, verify, or access sensitive receipts for records
          you created or submitted. All moderation decisions and receipt reads
          are permanently audited.
        </p>
      </div>

      {/* Overview hero */}
      <section className="rounded-3xl border border-surface-line bg-white p-6 shadow-card sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              Platform Governance
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              Welcome back, {firstName}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-500">
              {anyCountLoading
                ? "Loading live pending counts across moderation queues…"
                : allCountsLoaded
                  ? `${totalPending} combined pending ${totalPending === 1 ? "record" : "records"} reported below (NGO and campaign totals include any self-created records; fulfillment, expense, and impact-report counts exclude yours).`
                  : failedCountCount > 0
                    ? "Some queue counts could not be retrieved. Available sections are shown below."
                    : "Review queue totals and recent platform audit activity below."}
            </p>
          </div>

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void refresh()}
            className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft disabled:opacity-50 lg:self-center"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? "Refreshing…" : "Refresh overview"}</span>
          </button>
        </div>
      </section>

      {/* Queue summary cards */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Verification Queues"
          title="Pending Reviews"
          description="Select a queue below to review records. NGO and campaign APIs return total pending counts without excluding self-created records, so actionable counts cannot be computed accurately without a backend filter."
        />

        <div
          aria-label="Pending moderation queue counts"
          className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {SUMMARY_CARDS.map((card) => {
            const Icon = card.icon;
            const state = metrics[card.key];
            return (
              <Link
                key={card.key}
                href={card.href}
                className="group flex flex-col justify-between rounded-2xl border border-surface-line bg-white p-6 transition hover:border-forest-200 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/40"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                      {card.label}
                    </p>
                    {state.loading ? (
                      <div
                        aria-label={`Loading ${card.label}`}
                        className="h-9 w-16 animate-pulse rounded-lg bg-surface-line/80"
                      />
                    ) : state.error ? (
                      <p
                        role="alert"
                        className="flex items-center gap-1.5 text-sm font-semibold text-status-error"
                      >
                        <AlertCircle
                          className="h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>Unavailable</span>
                      </p>
                    ) : (
                      <p className="text-3xl font-bold tracking-tight text-ink-900">
                        {state.count}
                      </p>
                    )}
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        card.scopeTone === "warning"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-forest-200 bg-forest-50 text-forest-700"
                      }`}
                    >
                      {card.scopeLabel}
                    </span>
                  </div>
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${getIconToneClasses(
                      card.tone
                    )}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden={true} />
                  </span>
                </div>

                <div className="mt-4 flex items-end justify-between gap-2 text-xs">
                  <span
                    className={`leading-relaxed ${
                      state.error ? "text-red-700" : "text-ink-500"
                    }`}
                  >
                    {state.error ?? card.hint}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-forest-700 transition group-hover:translate-x-0.5">
                    <span>Open queue</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Platform Audit Activity */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Audit Trail"
          title="Recent Platform Audit Activity"
          description="Displays the latest entries from the platform audit log, including non-moderation events. The current audit-log API supports exact single-value filters only, not a moderation-only category filter."
          action={
            <span className="text-xs font-medium text-ink-500">
              {activity.loading
                ? "Loading…"
                : activity.error
                  ? "Activity unavailable"
                  : `${activity.total} total logged ${activity.total === 1 ? "event" : "events"}`}
            </span>
          }
        />

        <DataTable
          caption="Recent platform audit log events"
          columns={auditColumns}
          data={activity.items}
          keyExtractor={(item) => item.id}
          loading={activity.loading}
          loadingRows={5}
          error={activity.error}
          onRetry={() => void refresh()}
          emptyTitle="No platform audit activity yet"
          emptyDescription="Platform audit events will appear here automatically once NGO, campaign, donation, or moderation actions are recorded."
          minWidthClassName="min-w-[600px]"
        />
      </section>
    </div>
  );
}
