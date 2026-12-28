"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  GitCompareArrows,
  HeartHandshake,
  Layers,
  MapPin,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { publicApi } from "@/lib/api/public.api";
import { formatMinorCurrency, humanizeLabel } from "@/lib/format";
import type {
  PublicCampaignDto,
  PublicNgoDto,
  PublicOpportunityDto,
} from "@/types/public.types";
import { CampaignCard } from "./CampaignCard";
import { ImpactStatCard } from "./ImpactStatCard";
import { NgoCard } from "./NgoCard";
import { PublicFooter } from "./PublicFooter";
import { PublicNavbar } from "./PublicNavbar";
import { SectionHeading } from "./SectionHeading";

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Identify Need",
    description:
      "Verified NGOs publish structured beneficiary requirements with units, urgency, and location.",
    icon: SearchCheck,
  },
  {
    step: "02",
    title: "Verify Campaign",
    description:
      "Moderators review campaign documentation and NGO eligibility before public visibility.",
    icon: ShieldCheck,
  },
  {
    step: "03",
    title: "Match Resources",
    description:
      "Surplus supplies, sandbox funds, and skilled volunteers align directly with active shortages.",
    icon: GitCompareArrows,
  },
  {
    step: "04",
    title: "Track Execution",
    description:
      "Campaign milestones, shifts, attendance, and expenses are logged with tenant-isolated audit trails.",
    icon: ClipboardCheck,
  },
  {
    step: "05",
    title: "Report Impact",
    description:
      "Published impact reports reconcile funds received, funds spent, and verified outcomes.",
    icon: BarChart3,
  },
] as const;

const ILLUSTRATIVE_PREVIEWS = [
  {
    title: "Clean Drinking Water Station Initiative",
    category: "Community",
    location: "Rural Cluster Preview",
    summary:
      "Example campaign layout showing filtration setup milestones, supply requirements, and transparent progress bars.",
    image: "/images/campaigns/clean-water.jpg",
  },
  {
    title: "School Learning Kits & Study Packs",
    category: "Education",
    location: "District Preview",
    summary:
      "Example campaign layout illustrating notebook, uniform, and textbook fulfillment tracking before launch.",
    image: "/images/campaigns/education-kits.jpg",
  },
  {
    title: "Neighborhood Grain & Nutrition Relief",
    category: "Food Relief",
    location: "Urban Ward Preview",
    summary:
      "Example campaign layout demonstrating ration pack inventory, volunteer shift slots, and expense updates.",
    image: "/images/campaigns/food-relief.jpg",
  },
] as const;

const ILLUSTRATIVE_STORIES = [
  {
    tag: "Illustrative Story · Education",
    title: "Coordinating Learning Kits Across Three Local Schools",
    summary:
      "Demonstrates how SOCIALSYNC groups volunteer packing shifts, surplus notebook listings, and milestone verification under one transparent campaign timeline.",
    image: "/images/campaigns/education-kits.jpg",
  },
  {
    tag: "Illustrative Story · Clean Water",
    title: "Preventing Supply Gaps With Real-Time Shortage Detection",
    summary:
      "Shows how structured requirement quantities distinguish on-hand inventory from verified fulfillment so partner NGOs know exactly what remains needed.",
    image: "/images/campaigns/clean-water.jpg",
  },
  {
    tag: "Illustrative Story · Community Relief",
    title: "Connecting Field Volunteers to Urgent Nutrition Drives",
    summary:
      "Highlights how skill-tagged volunteer shifts prevent overbooking while recording fair attendance independently of shift capacity.",
    image: "/images/campaigns/food-relief.jpg",
  },
] as const;

interface LivePlatformSnapshot {
  ngos: PublicNgoDto[];
  campaigns: PublicCampaignDto[];
  opportunities: PublicOpportunityDto[];
  ngoTotal: number;
  campaignTotal: number;
  opportunityTotal: number;
  requirementTotal: number;
  totalRaisedMinor: number;
  totalSpentMinor: number;
  currency: string;
  loaded: boolean;
  failed: boolean;
}

const INITIAL_SNAPSHOT: LivePlatformSnapshot = {
  ngos: [],
  campaigns: [],
  opportunities: [],
  ngoTotal: 0,
  campaignTotal: 0,
  opportunityTotal: 0,
  requirementTotal: 0,
  totalRaisedMinor: 0,
  totalSpentMinor: 0,
  currency: "INR",
  loaded: false,
  failed: false,
};

export function LandingContent() {
  const [snapshot, setSnapshot] = useState<LivePlatformSnapshot>(INITIAL_SNAPSHOT);

  useEffect(() => {
    let active = true;
    async function load() {
      const results = await Promise.allSettled([
        publicApi.listNgos({ limit: 3 }),
        publicApi.listCampaigns({ limit: 100 }),
        publicApi.listOpportunities({ limit: 3 }),
        publicApi.listRequirements({ limit: 1 }),
      ]);
      if (!active) return;

      const allFailed = results.every((r) => r.status === "rejected");
      const ngosRes = results[0].status === "fulfilled" ? results[0].value.data : null;
      const campsRes = results[1].status === "fulfilled" ? results[1].value.data : null;
      const oppsRes = results[2].status === "fulfilled" ? results[2].value.data : null;
      const reqsRes = results[3].status === "fulfilled" ? results[3].value.data : null;

      const allCampaigns = campsRes?.items ?? [];
      const totalRaisedMinor = allCampaigns.reduce(
        (sum, c) => sum + (c.totalRaisedMinor || 0),
        0
      );
      const totalSpentMinor = allCampaigns.reduce(
        (sum, c) => sum + (c.totalSpentMinor || 0),
        0
      );

      setSnapshot({
        ngos: ngosRes?.items ?? [],
        campaigns: allCampaigns.slice(0, 3),
        opportunities: oppsRes?.items ?? [],
        ngoTotal: ngosRes?.pagination.total ?? 0,
        campaignTotal: campsRes?.pagination.total ?? 0,
        opportunityTotal: oppsRes?.pagination.total ?? 0,
        requirementTotal: reqsRes?.pagination.total ?? 0,
        totalRaisedMinor,
        totalSpentMinor,
        currency: allCampaigns[0]?.currency ?? "INR",
        loaded: true,
        failed: allFailed,
      });
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const ngoNameMap = new Map(snapshot.ngos.map((n) => [n.id, n.organizationName]));

  return (
    <div className="flex min-h-screen flex-col bg-white text-ink-900">
      <PublicNavbar />

      <main className="flex-1">
        {/* 1. HERO SECTION */}
        <section id="about" className="relative overflow-hidden border-b border-surface-line bg-surface-soft">
          <div className="container-page grid items-center gap-12 py-16 lg:grid-cols-12 lg:py-24">
            <div className="space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-forest-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-forest-700">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Multi-NGO Coordination &amp; Transparency Platform</span>
              </div>

              <h1 className="text-4xl font-bold leading-[1.12] tracking-tight text-ink-900 sm:text-5xl lg:text-[54px]">
                Together, We Turn Needs Into Action.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-ink-500 sm:text-lg">
                SOCIALSYNC connects verified NGOs, donors, volunteers, and
                moderators through transparent campaign tracking, sandbox
                donation simulation, resource matching, and measurable impact
                reporting.
              </p>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                <Link
                  href="/campaigns"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-forest-700"
                >
                  <span>Explore Campaigns</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/register"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-surface-line bg-white px-6 py-3.5 text-sm font-semibold text-ink-900 transition hover:border-forest-600 hover:text-forest-700"
                >
                  <span>Join as Volunteer or Supporter</span>
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 text-xs text-ink-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-forest-600" aria-hidden="true" />
                  Sandbox Donation Mode
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-forest-600" aria-hidden="true" />
                  Tenant-Isolated NGO Workspaces
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-forest-600" aria-hidden="true" />
                  Verified Impact Audits
                </span>
              </div>
            </div>

            <div className="relative lg:col-span-6">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl border border-surface-line bg-forest-900 shadow-elevated">
                <img
                  src="/images/hero/community-hero.jpg"
                  alt="Illustrative photograph of community volunteers collaborating together outdoors"
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-ink-950/60 via-transparent to-transparent"
                />
                <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-3 rounded-2xl bg-white/95 p-4 backdrop-blur-sm">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
                      <HeartHandshake className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-tealbrand-700">
                        Need-to-Action Coordination
                      </p>
                      <p className="text-sm font-bold text-ink-900">
                        Verified campaigns, volunteers &amp; supplies in one view
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-2.5 text-right text-[11px] text-ink-400">
                Illustrative platform artwork — not a photograph of real beneficiaries.
              </p>
            </div>
          </div>
        </section>

        {/* 2. PLATFORM IMPACT STATS (REAL API DATA) */}
        <section className="py-16 lg:py-20">
          <div className="container-page space-y-8">
            <SectionHeading
              eyebrow="Live Platform Snapshot"
              title="Real Data From Connected Services"
              description={
                snapshot.failed
                  ? "The backend API is currently unreachable. Live counters will appear automatically once connected."
                  : snapshot.loaded &&
                      snapshot.ngoTotal === 0 &&
                      snapshot.campaignTotal === 0
                    ? "Development preview — no NGOs or campaigns have been published in the database yet."
                    : "Aggregated directly from verified NGO profiles, published campaigns, volunteer opportunities, and open requirements."
              }
              action={
                <Link
                  href="/transparency"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
                >
                  <span>View Transparency Report</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <ImpactStatCard
                label="Verified NGOs"
                value={snapshot.loaded ? String(snapshot.ngoTotal) : "—"}
                hint="Publicly verified partner organizations"
                icon={<Building2 className="h-5 w-5" aria-hidden="true" />}
                tone="forest"
              />
              <ImpactStatCard
                label="Published Campaigns"
                value={snapshot.loaded ? String(snapshot.campaignTotal) : "—"}
                hint="Approved, active, and completed campaigns"
                icon={<Layers className="h-5 w-5" aria-hidden="true" />}
                tone="teal"
              />
              <ImpactStatCard
                label="Open Volunteer Roles"
                value={snapshot.loaded ? String(snapshot.opportunityTotal) : "—"}
                hint="Published skill-based volunteer opportunities"
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                tone="coral"
              />
              <ImpactStatCard
                label="Sandbox Funds Raised"
                value={
                  snapshot.loaded
                    ? formatMinorCurrency(snapshot.totalRaisedMinor, snapshot.currency)
                    : "—"
                }
                hint="Simulated sandbox donations (no real payments)"
                icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
                tone="forest"
              />
            </div>
          </div>
        </section>

        {/* 3. FEATURED CAMPAIGNS */}
        <section className="border-t border-surface-line bg-surface-soft py-16 lg:py-20">
          <div className="container-page space-y-10">
            <SectionHeading
              eyebrow="Featured Campaigns"
              title="Discover Causes Ready for Support"
              description="Browse publicly approved campaigns published by verified NGOs across healthcare, education, food relief, environment, and community resilience."
              action={
                <Link
                  href="/campaigns"
                  className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 transition hover:border-forest-600 hover:text-forest-700"
                >
                  <span>View All Campaigns</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />

            {snapshot.campaigns.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {snapshot.campaigns.map((campaign) => (
                  <CampaignCard
                    key={campaign.id}
                    campaign={campaign}
                    ngoName={ngoNameMap.get(campaign.ngoProfileId)}
                    isNgoVerified={true}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <strong>Illustrative Preview:</strong> No live campaigns are
                  published in the database yet. Below are design previews showing
                  how approved NGO campaigns appear once created.
                </div>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {ILLUSTRATIVE_PREVIEWS.map((preview) => (
                    <article
                      key={preview.title}
                      className="flex h-full flex-col overflow-hidden rounded-2xl border border-surface-line bg-white"
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-surface-soft">
                        <img
                          src={preview.image}
                          alt={`Illustrative preview image for ${preview.title}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-ink-900">
                          {preview.category}
                        </span>
                        <span className="absolute right-3 top-3 rounded-full bg-ink-950/80 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white">
                          Illustrative Preview
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col p-5">
                        <p className="text-xs font-semibold text-tealbrand-700">
                          Sample NGO Layout
                        </p>
                        <h3 className="mt-1.5 text-lg font-bold leading-snug text-ink-900">
                          {preview.title}
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-ink-500">
                          {preview.summary}
                        </p>
                        <p className="mt-4 inline-flex items-center gap-1 text-xs text-ink-400">
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          {preview.location}
                        </p>
                        <Link
                          href="/campaigns"
                          className="mt-auto pt-5"
                        >
                          <span className="flex w-full items-center justify-center rounded-xl border border-surface-line bg-surface-soft px-4 py-2.5 text-sm font-semibold text-ink-900 transition hover:border-forest-600 hover:bg-forest-600 hover:text-white">
                            Open Campaign Explorer
                          </span>
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 4. HOW SOCIALSYNC WORKS */}
        <section id="how-it-works" className="py-16 lg:py-24">
          <div className="container-page space-y-12">
            <SectionHeading
              eyebrow="How SOCIALSYNC Works"
              title="From Verified Need to Measured Impact"
              description="Five accountable stages keep every campaign, volunteer shift, supply transfer, and expense tied to verifiable platform records."
              align="center"
            />

            <div className="grid gap-5 md:grid-cols-3 lg:grid-cols-5">
              {HOW_IT_WORKS_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="flex flex-col rounded-2xl border border-surface-line bg-white p-5 transition hover:border-forest-200"
                  >
                    <div className="mb-4 flex items-center justify-between">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-bold tracking-wider text-ink-400">
                        {item.step}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-ink-900">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-500">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 5. NEED-TO-ACTION INTELLIGENCE */}
        <section className="border-y border-surface-line bg-forest-900 py-16 text-white lg:py-24">
          <div className="container-page grid items-center gap-12 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-forest-100">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Need-to-Action Intelligence</span>
              </div>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Closing Shortages Faster With Structured Matching
              </h2>
              <p className="text-base leading-relaxed text-forest-100/85">
                Instead of isolated spreadsheets, SOCIALSYNC links beneficiary
                requirements, surplus inventory across NGOs, and volunteer skill
                profiles with atomic fulfillment tracking.
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    title: "Shortage Detection",
                    text: "Separates pre-existing on-hand stock from verified new fulfillment.",
                  },
                  {
                    title: "Resource Redistribution",
                    text: "Atomic reservation prevents over-allocating shared NGO supplies.",
                  },
                  {
                    title: "Skill-Based Volunteering",
                    text: "Matches field opportunities by required skills and shift capacity.",
                  },
                  {
                    title: "Fulfillment Verification",
                    text: "Prevents duplicate source usage and records every state transition.",
                  },
                ].map((feature) => (
                  <div
                    key={feature.title}
                    className="rounded-2xl border border-white/15 bg-white/5 p-4"
                  >
                    <h3 className="text-sm font-bold text-white">
                      {feature.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-forest-100/80">
                      {feature.text}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-sm space-y-5">
                <div className="flex items-center justify-between border-b border-white/15 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-forest-200">
                      Architecture Preview
                    </p>
                    <p className="text-lg font-bold text-white">
                      Live Public Requirements Queue
                    </p>
                  </div>
                  <span className="rounded-full bg-tealbrand-500/25 px-3 py-1 text-xs font-semibold text-tealbrand-100">
                    {snapshot.loaded ? `${snapshot.requirementTotal} open` : "Connecting…"}
                  </span>
                </div>

                <div className="space-y-3">
                  {[
                    {
                      label: "On-Hand vs. Required Stock",
                      desc: "MongoDB transactional invariants guarantee accurate shortage quantities.",
                      pct: 68,
                    },
                    {
                      label: "Surplus Resource Matching",
                      desc: "Atomic conditional updates eliminate double-allocation races.",
                      pct: 82,
                    },
                    {
                      label: "Verified Outcome Auditing",
                      desc: "Immutable audit trails capture every approval and reversal.",
                      pct: 94,
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="rounded-2xl bg-ink-950/35 p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{row.label}</span>
                        <span className="text-forest-200">Design Spec</span>
                      </div>
                      <p className="text-xs text-forest-100/75">{row.desc}</p>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-tealbrand-500"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-forest-100/70">
                  Progress bars above illustrate platform workflow stages, not
                  live beneficiary metrics.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. VOLUNTEER SHOWCASE */}
        <section className="py-16 lg:py-24">
          <div className="container-page grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="aspect-[4/5] overflow-hidden rounded-2xl border border-surface-line bg-surface-soft">
                  <img
                    src="/images/volunteers/field-health.jpg"
                    alt="Illustrative photograph of community volunteers coordinating field supplies"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="aspect-[4/5] overflow-hidden rounded-2xl border border-surface-line bg-surface-soft sm:mt-8">
                  <img
                    src="/images/auth/register-volunteers.jpg"
                    alt="Illustrative photograph of smiling community volunteers organizing materials"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-6 lg:col-span-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
                Volunteer Showcase
              </p>
              <h2 className="text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
                Contribute Skills Where Communities Need Them Most
              </h2>
              <p className="text-base leading-relaxed text-ink-500">
                From logistics and medical support to teaching and event
                coordination, SOCIALSYNC tracks shift capacities accurately so
                volunteers can sign up confidently without overbooking.
              </p>

              {snapshot.opportunities.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                    Recently Published Opportunities
                  </p>
                  {snapshot.opportunities.map((opp) => (
                    <div
                      key={opp._id}
                      className="flex items-center justify-between gap-4 rounded-xl border border-surface-line bg-surface-soft p-3.5"
                    >
                      <div>
                        <p className="text-sm font-bold text-ink-900">
                          {opp.title}
                        </p>
                        <p className="text-xs text-ink-500">
                          {opp.location.isRemote
                            ? "Remote"
                            : `${opp.location.city}, ${opp.location.state}`}{" "}
                          · {opp.requiredVolunteers} volunteers needed
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-semibold text-forest-700">
                        {opp.requiredSkills[0]
                          ? humanizeLabel(opp.requiredSkills[0])
                          : "Open"}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-forest-700"
                >
                  <span>Join as Volunteer</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/campaigns"
                  className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-6 py-3 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft"
                >
                  <span>Browse Active Causes</span>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 7. NGO SHOWCASE */}
        <section
          id="ngos"
          className="border-t border-surface-line bg-surface-soft py-16 lg:py-20"
        >
          <div className="container-page space-y-10">
            <SectionHeading
              eyebrow="Verified NGO Network"
              title="Organizations Built on Accountability"
              description="Every publicly listed NGO passes verification checks and operates inside an isolated multi-tenant workspace."
            />

            {snapshot.ngos.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {snapshot.ngos.map((ngo, idx) => (
                  <NgoCard key={ngo.id} ngo={ngo} index={idx} />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-surface-line bg-white p-10 text-center">
                <Building2
                  className="mx-auto mb-3 h-8 w-8 text-forest-700"
                  aria-hidden="true"
                />
                <h3 className="text-lg font-bold text-ink-900">
                  No verified NGOs published yet
                </h3>
                <p className="mx-auto mt-2 max-w-lg text-sm text-ink-500">
                  Verified NGO profiles appear here automatically once an
                  organization is created and approved by a platform moderator.
                  Private NGO drafts and member rosters remain strictly hidden.
                </p>
                <Link
                  href="/register"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
                >
                  <span>Create an Account</span>
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* 8. TRANSPARENCY & ACCOUNTABILITY */}
        <section className="py-16 lg:py-20">
          <div className="container-page">
            <div className="grid items-center gap-10 rounded-3xl border border-surface-line bg-white p-8 shadow-card lg:grid-cols-12 lg:p-12">
              <div className="space-y-4 lg:col-span-7">
                <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
                  Transparency &amp; Accountability
                </p>
                <h2 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
                  Every Sandbox Contribution &amp; Expense Stays Auditable
                </h2>
                <p className="text-sm leading-relaxed text-ink-500 sm:text-base">
                  Review funds received, funds spent, open beneficiary
                  requirements, and verified impact reports in one public ledger.
                  Note that SOCIALSYNC uses <strong>sandbox donation simulation</strong>{" "}
                  only — no real payment cards or money transfers are processed.
                </p>
                <div className="pt-2">
                  <Link
                    href="/transparency"
                    className="inline-flex items-center gap-2 rounded-xl bg-tealbrand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-tealbrand-700"
                  >
                    <span>Explore Transparency Dashboard</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:col-span-5">
                <div className="rounded-2xl border border-surface-line bg-surface-soft p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                    Sandbox Raised
                  </p>
                  <p className="mt-2 text-2xl font-bold text-ink-900">
                    {snapshot.loaded
                      ? formatMinorCurrency(
                          snapshot.totalRaisedMinor,
                          snapshot.currency
                        )
                      : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border border-surface-line bg-surface-soft p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                    Reported Spent
                  </p>
                  <p className="mt-2 text-2xl font-bold text-ink-900">
                    {snapshot.loaded
                      ? formatMinorCurrency(
                          snapshot.totalSpentMinor,
                          snapshot.currency
                        )
                      : "—"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 9. SUCCESS STORIES (CLEARLY LABELED ILLUSTRATIVE) */}
        <section className="border-t border-surface-line bg-surface-soft py-16 lg:py-20">
          <div className="container-page space-y-10">
            <SectionHeading
              eyebrow="Workflow Highlights"
              title="How Structured Impact Reporting Looks"
              description="Illustrative sample stories demonstrating how SOCIALSYNC presents verified outcomes once real field reports are approved."
            />
            <div className="grid gap-6 md:grid-cols-3">
              {ILLUSTRATIVE_STORIES.map((story) => (
                <article
                  key={story.title}
                  className="overflow-hidden rounded-2xl border border-surface-line bg-white"
                >
                  <div className="aspect-[16/10] w-full overflow-hidden bg-surface-soft">
                    <img
                      src={story.image}
                      alt={story.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="p-5 space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-coral-600">
                      {story.tag}
                    </p>
                    <h3 className="text-lg font-bold leading-snug text-ink-900">
                      {story.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-ink-500">
                      {story.summary}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 10. FINAL CTA BANNER */}
        <section className="relative overflow-hidden bg-ink-950 py-24 text-white">
          <img
            src="/images/impact/impact-cta.jpg"
            alt="Illustrative golden-hour photograph of community members gathering together"
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover opacity-45"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-ink-950/90 via-ink-950/70 to-forest-900/75"
          />
          <div className="container-page relative z-10 max-w-3xl space-y-6 text-center mx-auto">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
              Your Support Can Create Someone&apos;s Tomorrow.
            </h2>
            <p className="mx-auto max-w-xl text-base leading-relaxed text-slate-200">
              Explore verified campaigns, test transparent sandbox support, or
              register your account to join upcoming community initiatives.
            </p>
            <div className="flex flex-col justify-center gap-3 pt-2 sm:flex-row">
              <Link
                href="/campaigns"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-coral-500 px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-coral-600"
              >
                <span>Start Donating (Sandbox)</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/register"
                className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 px-7 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
              >
                Join as Volunteer
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
