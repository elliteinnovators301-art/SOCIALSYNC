"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  FileCheck2,
  Info,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { ImageGallery } from "@/components/public/AuthAndGallery";
import { CampaignCard } from "@/components/public/CampaignCard";
import { ProgressBar, VerificationBadge } from "@/components/public/ProgressAndBadge";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import {
  CATEGORY_LABELS,
  computeProgressPercent,
  formatMinorCurrency,
  formatShortDate,
  getCampaignCoverUrl,
  humanizeLabel,
  isSafeDisplayImageUrl,
} from "@/lib/format";
import type {
  PublicCampaignDto,
  PublicImpactReportDto,
  PublicNgoDto,
  SafeCampaignUpdateDto,
} from "@/types/public.types";

export default function CampaignDetailPage() {
  const params = useParams<{ campaignId: string }>();
  const campaignId = typeof params?.campaignId === "string" ? params.campaignId : "";
  const { isAuthenticated } = useAuth();

  const [campaign, setCampaign] = useState<PublicCampaignDto | null>(null);
  const [updates, setUpdates] = useState<SafeCampaignUpdateDto[]>([]);
  const [impactReports, setImpactReports] = useState<PublicImpactReportDto[]>([]);
  const [related, setRelated] = useState<PublicCampaignDto[]>([]);
  const [ngo, setNgo] = useState<PublicNgoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [supportNoticeOpen, setSupportNoticeOpen] = useState(false);

  useEffect(() => {
    if (!campaignId) return;
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await publicApi.getCampaign(campaignId);
        if (!active) return;
        if (!res.data?.campaign) {
          setError("This campaign could not be found or is not publicly visible.");
          return;
        }
        const loadedCampaign = res.data.campaign;
        setCampaign(loadedCampaign);
        setUpdates(res.data.updates ?? []);

        const [impactRes, relatedRes, ngosRes] = await Promise.allSettled([
          publicApi.listCampaignImpactReports(campaignId, 1, 10),
          publicApi.listCampaigns({ category: loadedCampaign.category, limit: 4 }),
          publicApi.listNgos({ limit: 100 }),
        ]);

        if (!active) return;
        if (impactRes.status === "fulfilled" && impactRes.value.data) {
          setImpactReports(impactRes.value.data.items);
        }
        if (relatedRes.status === "fulfilled" && relatedRes.value.data) {
          setRelated(
            relatedRes.value.data.items
              .filter((c) => c.id !== loadedCampaign.id)
              .slice(0, 3)
          );
        }
        if (ngosRes.status === "fulfilled" && ngosRes.value.data) {
          setNgo(
            ngosRes.value.data.items.find(
              (n) => n.id === loadedCampaign.ngoProfileId
            ) ?? null
          );
        }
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
  }, [campaignId]);

  const progress = campaign
    ? computeProgressPercent(campaign.totalRaisedMinor, campaign.goalAmountMinor)
    : 0;

  return (
    <div className="flex min-h-screen flex-col bg-surface-soft text-ink-900">
      <PublicNavbar />

      <main className="flex-1 container-page py-8 lg:py-12">
        <Link
          href="/campaigns"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-700 hover:text-forest-700 transition"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Campaigns</span>
        </Link>

        {loading ? (
          <div className="grid gap-8 lg:grid-cols-12" aria-busy="true">
            <div className="lg:col-span-8 space-y-5">
              <div className="aspect-[16/10] w-full animate-pulse rounded-2xl bg-surface-line" />
              <div className="h-8 w-3/4 animate-pulse rounded bg-surface-line" />
              <div className="h-24 w-full animate-pulse rounded-2xl bg-white" />
            </div>
            <div className="lg:col-span-4">
              <div className="h-80 w-full animate-pulse rounded-2xl bg-white" />
            </div>
          </div>
        ) : error || !campaign ? (
          <ErrorState
            title="Campaign unavailable"
            description={
              error ||
              "This campaign could not be found or is not publicly visible."
            }
          />
        ) : (
          <div className="space-y-14">
            <div className="grid items-start gap-8 lg:grid-cols-12">
              {/* Left editorial column */}
              <div className="space-y-8 lg:col-span-8">
                <ImageGallery
                  images={(campaign.images ?? []).filter((img) =>
                    isSafeDisplayImageUrl(img.url)
                  )}
                  fallbackUrl={getCampaignCoverUrl(campaign)}
                  title={campaign.title}
                />

                <div className="rounded-2xl border border-surface-line bg-white p-6 sm:p-8 space-y-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-forest-50 px-3 py-1 text-xs font-semibold text-forest-700">
                      {CATEGORY_LABELS[campaign.category] ?? "Community"}
                    </span>
                    <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-semibold text-ink-700">
                      {humanizeLabel(campaign.status)}
                    </span>
                  </div>

                  <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
                    {campaign.title}
                  </h1>
                  <p className="text-base font-medium text-ink-700">
                    {campaign.summary}
                  </p>

                  <div className="flex flex-wrap gap-5 border-y border-surface-line py-4 text-xs text-ink-500">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-forest-600" aria-hidden="true" />
                      {campaign.location.city}, {campaign.location.state},{" "}
                      {campaign.location.country}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-4 w-4 text-forest-600" aria-hidden="true" />
                      {formatShortDate(campaign.startDate)} –{" "}
                      {formatShortDate(campaign.endDate)}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-lg font-bold text-ink-900">
                      About This Campaign
                    </h2>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-ink-700 sm:text-base">
                      {campaign.description}
                    </p>
                  </div>
                </div>

                {/* Progress Updates Timeline */}
                <section className="rounded-2xl border border-surface-line bg-white p-6 sm:p-8 space-y-5">
                  <h2 className="text-xl font-bold text-ink-900">
                    Campaign Updates
                  </h2>
                  {updates.length === 0 ? (
                    <EmptyState
                      title="No updates published yet"
                      description="Field milestones and progress updates from the owning NGO will appear here once posted."
                    />
                  ) : (
                    <ol className="space-y-4 border-l-2 border-forest-100 pl-5">
                      {updates.map((upd) => (
                        <li key={upd.id} className="relative space-y-1.5">
                          <span
                            aria-hidden="true"
                            className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-forest-600"
                          />
                          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
                            <span>{formatShortDate(upd.updateDate)}</span>
                            {upd.milestoneLabel && (
                              <span className="rounded-full bg-tealbrand-50 px-2 py-0.5 font-semibold text-tealbrand-700">
                                {upd.milestoneLabel}
                              </span>
                            )}
                          </div>
                          <h3 className="text-base font-bold text-ink-900">
                            {upd.title}
                          </h3>
                          <p className="text-sm leading-relaxed text-ink-600">
                            {upd.description}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                {/* Verified Impact Reports */}
                <section className="rounded-2xl border border-surface-line bg-white p-6 sm:p-8 space-y-5">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-5 w-5 text-forest-700" aria-hidden="true" />
                    <h2 className="text-xl font-bold text-ink-900">
                      Verified Impact Reports
                    </h2>
                  </div>
                  {impactReports.length === 0 ? (
                    <EmptyState
                      title="No verified impact reports yet"
                      description="Only moderator-verified impact reports are displayed publicly on campaign pages."
                    />
                  ) : (
                    <div className="space-y-4">
                      {impactReports.map((report) => (
                        <article
                          key={report._id}
                          className="rounded-2xl border border-surface-line bg-surface-soft p-5 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-base font-bold text-ink-900">
                              {report.title}
                            </h3>
                            <VerificationBadge status="VERIFIED" />
                          </div>
                          <p className="text-xs text-ink-500">
                            Period: {formatShortDate(report.reportingPeriodStart)}{" "}
                            – {formatShortDate(report.reportingPeriodEnd)}
                          </p>
                          <p className="text-sm text-ink-700">
                            {report.outcomesAchieved}
                          </p>
                          <div className="grid gap-3 pt-2 sm:grid-cols-3 text-xs">
                            <div className="rounded-xl bg-white p-3 border border-surface-line">
                              <span className="text-ink-500">Beneficiaries</span>
                              <p className="mt-1 text-base font-bold text-ink-900">
                                {report.beneficiariesReached.toLocaleString("en-IN")}
                              </p>
                            </div>
                            <div className="rounded-xl bg-white p-3 border border-surface-line">
                              <span className="text-ink-500">Funds Received</span>
                              <p className="mt-1 text-base font-bold text-ink-900">
                                {formatMinorCurrency(
                                  report.fundsReceivedMinor,
                                  report.currency
                                )}
                              </p>
                            </div>
                            <div className="rounded-xl bg-white p-3 border border-surface-line">
                              <span className="text-ink-500">Funds Spent</span>
                              <p className="mt-1 text-base font-bold text-ink-900">
                                {formatMinorCurrency(
                                  report.fundsSpentMinor,
                                  report.currency
                                )}
                              </p>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Right sticky support card */}
              <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-5">
                <div className="rounded-2xl border border-surface-line bg-white p-6 space-y-5 shadow-card">
                  <div className="space-y-1">
                    <p className="text-3xl font-bold tracking-tight text-ink-900">
                      {formatMinorCurrency(
                        campaign.totalRaisedMinor,
                        campaign.currency
                      )}
                    </p>
                    <p className="text-xs text-ink-500">
                      raised (sandbox) of{" "}
                      <strong className="text-ink-900">
                        {formatMinorCurrency(
                          campaign.goalAmountMinor,
                          campaign.currency
                        )}
                      </strong>{" "}
                      goal
                    </p>
                  </div>

                  <ProgressBar percent={progress} label={`${campaign.title} funding progress`} />

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-surface-soft p-2.5">
                      <p className="text-sm font-bold text-ink-900">{progress}%</p>
                      <p className="text-[11px] text-ink-500">Funded</p>
                    </div>
                    <div className="rounded-xl bg-surface-soft p-2.5">
                      <p className="text-sm font-bold text-ink-900">
                        {campaign.successfulDonationCount}
                      </p>
                      <p className="text-[11px] text-ink-500">Donations</p>
                    </div>
                    <div className="rounded-xl bg-surface-soft p-2.5">
                      <p className="text-sm font-bold text-ink-900">
                        {formatShortDate(campaign.endDate).split(" ").slice(0, 2).join(" ")}
                      </p>
                      <p className="text-[11px] text-ink-500">Deadline</p>
                    </div>
                  </div>

                  {isAuthenticated ? (
                    <button
                      type="button"
                      onClick={() => setSupportNoticeOpen((v) => !v)}
                      className="flex w-full items-center justify-center rounded-xl bg-coral-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-coral-600"
                    >
                      Support Campaign (Sandbox)
                    </button>
                  ) : (
                    <Link
                      href={`/login?next=${encodeURIComponent(`/campaigns/${campaign.id}`)}`}
                      className="flex w-full items-center justify-center rounded-xl bg-coral-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-coral-600"
                    >
                      Sign in to Support (Sandbox)
                    </Link>
                  )}

                  {supportNoticeOpen && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                    >
                      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        Donor pledge workflows are part of the Donor Dashboard
                        module. SOCIALSYNC uses sandbox simulation only — no real
                        payments are accepted.
                      </span>
                    </div>
                  )}

                  <div className="flex items-start gap-2 rounded-xl bg-surface-soft p-3 text-xs text-ink-500">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" aria-hidden="true" />
                    <span>
                      Sandbox donation simulation only. Funds shown are test
                      pledge records, not real monetary transfers.
                    </span>
                  </div>
                </div>

                {/* Owning NGO Card */}
                <div className="rounded-2xl border border-surface-line bg-white p-5 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                    Organized By
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-base font-bold text-ink-900">
                      {ngo?.organizationName || "Verified Partner NGO"}
                    </p>
                    <VerificationBadge status={ngo?.verificationStatus ?? "VERIFIED"} />
                  </div>
                  {ngo && (
                    <p className="text-xs leading-relaxed text-ink-500 line-clamp-3">
                      {ngo.description}
                    </p>
                  )}
                  <Link
                    href={`/ngos/${campaign.ngoProfileId}`}
                    className="inline-flex w-full items-center justify-center rounded-xl border border-surface-line bg-surface-soft px-4 py-2 text-xs font-semibold text-forest-700 transition hover:bg-forest-50"
                  >
                    View NGO Profile
                  </Link>
                </div>
              </aside>
            </div>

            {/* Related Campaigns */}
            {related.length > 0 && (
              <section className="space-y-6 pt-4 border-t border-surface-line">
                <h2 className="text-2xl font-bold text-ink-900">
                  Related Campaigns
                </h2>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {related.map((rel) => (
                    <CampaignCard key={rel.id} campaign={rel} />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
