"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ExternalLink,
  Mail,
  MapPin,
  PackageOpen,
  Users,
} from "lucide-react";
import { CampaignCard } from "@/components/public/CampaignCard";
import { ProgressBar, VerificationBadge } from "@/components/public/ProgressAndBadge";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import {
  formatShortDate,
  getNgoCoverFallback,
  humanizeLabel,
  isSafeDisplayImageUrl,
} from "@/lib/format";
import type {
  PublicCampaignDto,
  PublicNgoDto,
  PublicOpportunityDto,
  PublicRequirementDto,
} from "@/types/public.types";

function isSafeExternalUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export default function PublicNgoProfilePage() {
  const params = useParams<{ ngoId: string }>();
  const ngoId = typeof params?.ngoId === "string" ? params.ngoId : "";

  const [ngo, setNgo] = useState<PublicNgoDto | null>(null);
  const [campaigns, setCampaigns] = useState<PublicCampaignDto[]>([]);
  const [opportunities, setOpportunities] = useState<PublicOpportunityDto[]>([]);
  const [requirements, setRequirements] = useState<PublicRequirementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ngoId) return;
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        // Backend has no public GET /api/v1/ngos/:ngoId route yet; query verified directory.
        const [ngosRes, campsRes, oppsRes, reqsRes] = await Promise.all([
          publicApi.listNgos({ limit: 100 }),
          publicApi.listCampaigns({ ngoProfileId: ngoId, limit: 50 }),
          publicApi.listOpportunities({ limit: 100 }),
          publicApi.listRequirements({ limit: 100 }),
        ]);

        if (!active) return;
        if (
          !ngosRes.data ||
          !campsRes.data ||
          !oppsRes.data ||
          !reqsRes.data
        ) {
          setError("Received an unexpected empty response from the server.");
          return;
        }
        const matched =
          ngosRes.data.items.find((item) => item.id === ngoId) ?? null;
        if (!matched) {
          setNgo(null);
          return;
        }
        setNgo(matched);
        setCampaigns(campsRes.data.items);
        setOpportunities(
          oppsRes.data.items.filter((o) => o.ngoProfileId === ngoId)
        );
        setRequirements(
          reqsRes.data.items.filter((r) => r.ngoProfileId === ngoId)
        );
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
  }, [ngoId]);

  const activeCampaigns = campaigns.filter(
    (c) => c.status === "ACTIVE" || c.status === "APPROVED"
  );
  const completedCampaigns = campaigns.filter((c) => c.status === "COMPLETED");

  const initials = ngo
    ? ngo.organizationName
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? "")
        .join("")
    : "NG";

  return (
    <div className="flex min-h-screen flex-col bg-surface-soft text-ink-900">
      <PublicNavbar />

      <main className="flex-1">
        {loading ? (
          <div className="container-page py-12 space-y-6" aria-busy="true">
            <div className="h-56 w-full animate-pulse rounded-3xl bg-surface-line" />
            <div className="h-10 w-64 animate-pulse rounded bg-surface-line" />
            <div className="h-40 w-full animate-pulse rounded-2xl bg-white" />
          </div>
        ) : error ? (
          <div className="container-page py-12">
            <ErrorState description={error} />
          </div>
        ) : !ngo ? (
          <div className="container-page py-16">
            <EmptyState
              title="NGO profile not found"
              description="Only publicly verified NGO profiles are visible here. Unverified, suspended, or private NGO records are hidden."
              action={
                <Link
                  href="/campaigns"
                  className="rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
                >
                  Explore Public Campaigns
                </Link>
              }
            />
          </div>
        ) : (
          <div className="pb-16">
            {/* Large cover photo header */}
            <div className="relative h-56 w-full overflow-hidden bg-forest-900 sm:h-72">
              <img
                src={getNgoCoverFallback(0)}
                alt={`Illustrative showcase banner for ${ngo.organizationName}`}
                className="h-full w-full object-cover opacity-80"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-ink-950/75 via-ink-950/25 to-transparent"
              />
              <div className="container-page relative z-10 flex h-full items-start pt-6">
                <Link
                  href="/#ngos"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/90 px-3.5 py-2 text-xs font-semibold text-ink-900 backdrop-blur-sm transition hover:bg-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back to NGOs</span>
                </Link>
              </div>
            </div>

            <div className="container-page space-y-10">
              {/* NGO identity card overlapping cover */}
              <section className="relative -mt-14 rounded-3xl border border-surface-line bg-white p-6 shadow-card sm:p-8">
                <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-forest-600 text-2xl font-bold text-white shadow-sm">
                      {isSafeDisplayImageUrl(ngo.logoUrl) ? (
                        <img
                          src={ngo.logoUrl}
                          alt={`${ngo.organizationName} logo`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span>{initials}</span>
                      )}
                    </div>
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
                          {ngo.organizationName}
                        </h1>
                        <VerificationBadge status={ngo.verificationStatus} />
                      </div>
                      <p className="inline-flex items-center gap-1.5 text-sm text-ink-500">
                        <MapPin className="h-4 w-4 text-forest-600" aria-hidden="true" />
                        {ngo.address.city}, {ngo.address.state},{" "}
                        {ngo.address.country}
                      </p>
                      {ngo.focusAreas.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ngo.focusAreas.map((area) => (
                            <span
                              key={area}
                              className="rounded-full bg-surface-soft px-3 py-1 text-xs font-medium text-ink-700"
                            >
                              {humanizeLabel(area)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Public contact details only */}
                  <div className="flex flex-col gap-2 text-xs text-ink-600 md:items-end">
                    {ngo.contactEmail && (
                      <a
                        href={`mailto:${ngo.contactEmail}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2 font-medium text-ink-800 hover:border-forest-600"
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{ngo.contactEmail}</span>
                      </a>
                    )}
                    {isSafeExternalUrl(ngo.websiteUrl) && (
                      <a
                        href={ngo.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-2 font-medium text-forest-700 hover:bg-forest-50"
                      >
                        <span>Visit Website</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="mt-6 border-t border-surface-line pt-6">
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-400">
                    Mission &amp; Overview
                  </h2>
                  <p className="mt-2 max-w-4xl text-sm leading-relaxed text-ink-700 sm:text-base">
                    {ngo.description}
                  </p>
                </div>
              </section>

              {/* Active Campaigns */}
              <section className="space-y-5">
                <h2 className="text-2xl font-bold text-ink-900">
                  Active Campaigns ({activeCampaigns.length})
                </h2>
                {activeCampaigns.length === 0 ? (
                  <EmptyState
                    title="No active campaigns right now"
                    description="Approved and active campaigns published by this NGO will appear here automatically."
                  />
                ) : (
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {activeCampaigns.map((c) => (
                      <CampaignCard
                        key={c.id}
                        campaign={c}
                        ngoName={ngo.organizationName}
                        isNgoVerified={ngo.verificationStatus === "VERIFIED"}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Completed Campaigns */}
              {completedCampaigns.length > 0 && (
                <section className="space-y-5">
                  <h2 className="text-2xl font-bold text-ink-900">
                    Completed Campaigns ({completedCampaigns.length})
                  </h2>
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {completedCampaigns.map((c) => (
                      <CampaignCard
                        key={c.id}
                        campaign={c}
                        ngoName={ngo.organizationName}
                        isNgoVerified={ngo.verificationStatus === "VERIFIED"}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Volunteer Opportunities */}
              <section className="space-y-5">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-tealbrand-700" aria-hidden="true" />
                  <h2 className="text-2xl font-bold text-ink-900">
                    Open Volunteer Opportunities ({opportunities.length})
                  </h2>
                </div>
                {opportunities.length === 0 ? (
                  <EmptyState
                    title="No open volunteer roles"
                    description="Check back later for upcoming shifts and skill-based volunteer opportunities from this NGO."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {opportunities.map((opp) => (
                      <article
                        key={opp._id}
                        className="rounded-2xl border border-surface-line bg-white p-5 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-bold text-ink-900">
                            {opp.title}
                          </h3>
                          <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-semibold text-forest-700">
                            {opp.requiredVolunteers} needed
                          </span>
                        </div>
                        <p className="text-sm text-ink-600 line-clamp-2">
                          {opp.description}
                        </p>
                        <p className="text-xs text-ink-500">
                          {opp.location.isRemote
                            ? "Remote"
                            : `${opp.location.city}, ${opp.location.state}`}
                        </p>
                        {opp.requiredSkills.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {opp.requiredSkills.map((skill) => (
                              <span
                                key={skill}
                                className="rounded-full bg-surface-soft px-2.5 py-0.5 text-[11px] font-medium text-ink-700"
                              >
                                {humanizeLabel(skill)}
                              </span>
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {/* Public Requirements */}
              <section className="space-y-5">
                <div className="flex items-center gap-2">
                  <PackageOpen className="h-5 w-5 text-coral-600" aria-hidden="true" />
                  <h2 className="text-2xl font-bold text-ink-900">
                    Public Resource Needs ({requirements.length})
                  </h2>
                </div>
                {requirements.length === 0 ? (
                  <EmptyState
                    title="No public requirements listed"
                    description="Open supply and resource shortages published by this NGO will display here."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {requirements.map((req) => {
                      const fulfilledTotal =
                        req.onHandQuantity + req.fulfilledQuantity;
                      const pct =
                        req.requiredQuantity > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (fulfilledTotal / req.requiredQuantity) * 100
                              )
                            )
                          : 0;
                      return (
                        <article
                          key={req._id}
                          className="rounded-2xl border border-surface-line bg-white p-5 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-base font-bold text-ink-900">
                                {req.resourceName}
                              </h3>
                              <p className="text-xs text-ink-500">
                                Needed by {formatShortDate(req.requiredByDate)} ·{" "}
                                {req.location.city}
                              </p>
                            </div>
                            <span className="rounded-full bg-coral-50 px-2.5 py-0.5 text-[11px] font-semibold text-coral-600">
                              {humanizeLabel(req.urgency)}
                            </span>
                          </div>
                          <ProgressBar percent={pct} tone="teal" />
                          <div className="flex flex-wrap justify-between gap-2 text-xs text-ink-600">
                            <span>
                              {fulfilledTotal} / {req.requiredQuantity} {req.unit} covered
                            </span>
                            <span className="font-semibold text-coral-600">
                              Shortage: {req.shortageQuantity} {req.unit}
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
