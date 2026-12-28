"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { ErrorState } from "@/components/public/UiStates";
import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import {
  computeProgressPercent,
  formatMinorCurrency,
  formatShortDate,
} from "@/lib/format";
import type { PublicCampaignDto, PublicNgoDto } from "@/types/public.types";
import { useIdempotencyKey } from "../hooks/useDonorHooks";
import { donorApi } from "../services/donor.api";
import type { CreateSandboxDonationResult } from "../types/donor.types";
import { sandboxDonationFormSchema } from "../validators/donor.validators";
import { SandboxNoticeBanner } from "./SandboxNoticeBanner";

const PRESET_AMOUNTS_MAJOR = [100, 500, 1000, 2500, 5000] as const;

export function SandboxDonationFlow({ campaignId }: { campaignId: string }) {
  const searchParams = useSearchParams();
  const requirementId = searchParams.get("requirementId") || undefined;

  const { getKey, resetKey } = useIdempotencyKey();

  const [campaign, setCampaign] = useState<PublicCampaignDto | null>(null);
  const [ngo, setNgo] = useState<PublicNgoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [amountMajor, setAmountMajor] = useState("500");
  const [donorMessage, setDonorMessage] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [simulateOutcome, setSimulateOutcome] = useState<"SUCCEEDED" | "FAILED">("SUCCEEDED");

  const [fieldErrors, setFieldErrors] = useState<{
    amountMajor?: string;
    donorMessage?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<CreateSandboxDonationResult | null>(null);
  const lockRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await publicApi.getCampaign(campaignId);
        if (!active || !res.data?.campaign) {
          if (active) setLoadError("Campaign not found.");
          return;
        }
        const loaded = res.data.campaign;
        setCampaign(loaded);

        const ngosRes = await publicApi.listNgos({ limit: 100 }).catch(() => null);
        if (active && ngosRes?.data) {
          setNgo(
            ngosRes.data.items.find((n) => n.id === loaded.ngoProfileId) ?? null
          );
        }
      } catch (err) {
        if (active) setLoadError(mapErrorToUserMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [campaignId]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaign || lockRef.current || isSubmitting) return;

    setFieldErrors({});
    setSubmitError(null);

    const parsed = sandboxDonationFormSchema.safeParse({
      amountMajor,
      donorMessage: donorMessage.trim() || undefined,
      isAnonymous,
      simulateOutcome,
    });

    if (!parsed.success) {
      const next: { amountMajor?: string; donorMessage?: string } = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "amountMajor" && !next.amountMajor) {
          next.amountMajor = issue.message;
        }
        if (field === "donorMessage" && !next.donorMessage) {
          next.donorMessage = issue.message;
        }
      }
      setFieldErrors(next);
      return;
    }

    lockRef.current = true;
    setIsSubmitting(true);
    try {
      const idempotencyKey = getKey();
      const res = await donorApi.createSandboxDonation(
        campaign.id,
        {
          amountMinor: parsed.data.amountMajor,
          currency: campaign.currency,
          donationType: requirementId
            ? "REQUIREMENT_CONTRIBUTION"
            : "CAMPAIGN_SUPPORT",
          ...(requirementId ? { requirementId } : {}),
          isAnonymous: parsed.data.isAnonymous,
          ...(parsed.data.donorMessage
            ? { donorMessage: parsed.data.donorMessage }
            : {}),
          simulateOutcome: parsed.data.simulateOutcome,
        },
        idempotencyKey
      );

      if (res.data?.donation) {
        setResult(res.data);
      } else {
        setSubmitError("Server returned an unexpected response.");
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.statusCode === 409) {
        setSubmitError(
          err.message ||
            "This idempotency key conflicts with a previous request. Start a new attempt to change donation parameters."
        );
      } else {
        setSubmitError(mapErrorToUserMessage(err));
      }
    } finally {
      lockRef.current = false;
      setIsSubmitting(false);
    }
  }

  function handleStartNewAttempt() {
    resetKey();
    setResult(null);
    setSubmitError(null);
  }

  if (loading) {
    return (
      <div
        aria-busy="true"
        className="grid gap-6 lg:grid-cols-12"
      >
        <div className="lg:col-span-7 h-96 animate-pulse rounded-3xl bg-white border border-surface-line" />
        <div className="lg:col-span-5 h-64 animate-pulse rounded-3xl bg-white border border-surface-line" />
      </div>
    );
  }

  if (loadError || !campaign) {
    return (
      <ErrorState
        title="Campaign unavailable"
        description={
          loadError ?? "This campaign could not be found or is not accepting donations."
        }
      />
    );
  }

  // Result state view (strictly driven by backend confirmation)
  if (result) {
    const { donation, replayed } = result;
    const isSuccess = donation.status === "SUCCEEDED";
    const isFailed = donation.status === "FAILED";

    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <SandboxNoticeBanner compact />

        <section
          role="status"
          aria-live="polite"
          className={`rounded-3xl border bg-white p-8 shadow-card space-y-6 ${
            isSuccess
              ? "border-forest-200"
              : isFailed
                ? "border-red-200"
                : "border-amber-200"
          }`}
        >
          <div className="flex flex-col items-center text-center space-y-3">
            <span
              className={`flex h-14 w-14 items-center justify-center rounded-2xl ${
                isSuccess
                  ? "bg-forest-50 text-forest-700"
                  : isFailed
                    ? "bg-red-50 text-status-error"
                    : "bg-amber-50 text-amber-700"
              }`}
            >
              {isSuccess ? (
                <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
              ) : isFailed ? (
                <ShieldAlert className="h-8 w-8" aria-hidden="true" />
              ) : (
                <Clock className="h-8 w-8" aria-hidden="true" />
              )}
            </span>

            <StatusBadge status={donation.status} />

            <h2 className="text-2xl font-bold tracking-tight text-ink-900">
              {isSuccess
                ? "Sandbox Donation Successful"
                : isFailed
                  ? "Sandbox Donation Failed"
                  : "Sandbox Donation Pending"}
            </h2>
            <p className="max-w-md text-sm text-ink-500">
              {isSuccess
                ? "Your simulated donation was confirmed by the backend and added to the campaign sandbox total."
                : isFailed
                  ? donation.failureReason ||
                    "The simulated sandbox payment was declined. Campaign totals were not modified."
                  : "Your donation request is currently pending confirmation."}
            </p>
            {replayed && (
              <p className="rounded-full bg-tealbrand-50 px-3 py-1 text-xs font-semibold text-tealbrand-700">
                Idempotent replay — no duplicate donation was created.
              </p>
            )}
          </div>

          <dl className="grid gap-4 rounded-2xl border border-surface-line bg-surface-soft p-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Donation Reference
              </dt>
              <dd className="mt-1 font-mono text-xs font-semibold text-ink-900 break-all">
                {donation.id}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Transaction Reference
              </dt>
              <dd className="mt-1 font-mono text-xs font-semibold text-ink-900 break-all">
                {donation.sandboxTransactionRef}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Amount
              </dt>
              <dd className="mt-1 font-bold text-ink-900">
                {formatMinorCurrency(donation.amountMinor, donation.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Date
              </dt>
              <dd className="mt-1 text-ink-800">
                {formatShortDate(donation.donationDate)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Campaign
              </dt>
              <dd className="mt-1 font-semibold text-ink-900">{campaign.title}</dd>
            </div>
          </dl>

          <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
            {isSuccess ? (
              <Link
                href={`/donor/donations/${donation.id}`}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-forest-700"
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>View Sandbox Receipt</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleStartNewAttempt}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-forest-700"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Try Again (New Attempt)</span>
              </button>
            )}
            <Link
              href={`/campaigns/${campaign.id}`}
              className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-6 py-3 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft"
            >
              Return to Campaign
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const progress = computeProgressPercent(
    campaign.totalRaisedMinor,
    campaign.goalAmountMinor
  );
  const canDonate = campaign.status === "ACTIVE";

  return (
    <div className="space-y-6">
      <Link
        href={`/campaigns/${campaign.id}`}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-700 hover:text-forest-700"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Campaign</span>
      </Link>

      <SandboxNoticeBanner />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Donation Form */}
        <section className="lg:col-span-7 rounded-3xl border border-surface-line bg-white p-6 sm:p-8 shadow-card">
          {!canDonate ? (
            <div className="space-y-3 text-center py-8">
              <StatusBadge status={campaign.status} />
              <h2 className="text-xl font-bold text-ink-900">
                Campaign not accepting donations
              </h2>
              <p className="text-sm text-ink-500">
                Only active campaigns accept sandbox donations.
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-ink-900">
                  Contribution Details
                </h2>
                <p className="mt-1 text-xs text-ink-500">
                  Amounts are submitted in integer minor units (e.g., paise for{" "}
                  {campaign.currency}).
                </p>
              </div>

              {requirementId && (
                <div className="rounded-xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs text-tealbrand-700">
                  Linked to requirement ID{" "}
                  <code className="font-semibold">{requirementId}</code>.
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-status-error"
                      aria-hidden="true"
                    />
                    <span>{submitError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartNewAttempt}
                    className="w-fit rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    Start new attempt (new idempotency key)
                  </button>
                </div>
              )}

              {/* Presets + Amount */}
              <div className="space-y-2.5">
                <label
                  htmlFor="donate-amount"
                  className="block text-sm font-medium text-ink-900"
                >
                  Amount ({campaign.currency})
                </label>
                <div className="flex flex-wrap gap-2">
                  {PRESET_AMOUNTS_MAJOR.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        setAmountMajor(String(preset));
                        setFieldErrors((prev) => ({ ...prev, amountMajor: undefined }));
                      }}
                      className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                        amountMajor === String(preset)
                          ? "border-forest-600 bg-forest-50 text-forest-700"
                          : "border-surface-line bg-surface-soft text-ink-700 hover:border-forest-300"
                      }`}
                    >
                      {formatMinorCurrency(preset * 100, campaign.currency)}
                    </button>
                  ))}
                </div>
                <input
                  id="donate-amount"
                  name="amountMajor"
                  type="text"
                  inputMode="decimal"
                  required
                  disabled={isSubmitting}
                  value={amountMajor}
                  onChange={(e) => setAmountMajor(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.amountMajor)}
                  aria-describedby={
                    fieldErrors.amountMajor ? "donate-amount-error" : undefined
                  }
                  placeholder="Enter amount (e.g. 500)"
                  className={`block w-full rounded-xl border bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:bg-white focus:outline-none focus:ring-2 ${
                    fieldErrors.amountMajor
                      ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                      : "border-surface-line focus:border-forest-600 focus:ring-forest-100"
                  }`}
                />
                {fieldErrors.amountMajor && (
                  <p
                    id="donate-amount-error"
                    role="alert"
                    className="text-xs font-medium text-red-600"
                  >
                    {fieldErrors.amountMajor}
                  </p>
                )}
              </div>

              {/* Message */}
              <div className="space-y-1.5">
                <label
                  htmlFor="donate-message"
                  className="block text-sm font-medium text-ink-900"
                >
                  Message <span className="font-normal text-ink-400">(optional)</span>
                </label>
                <textarea
                  id="donate-message"
                  rows={3}
                  disabled={isSubmitting}
                  maxLength={500}
                  value={donorMessage}
                  onChange={(e) => setDonorMessage(e.target.value)}
                  placeholder="Write an encouraging note…"
                  className="block w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-100"
                />
                {fieldErrors.donorMessage && (
                  <p role="alert" className="text-xs font-medium text-red-600">
                    {fieldErrors.donorMessage}
                  </p>
                )}
              </div>

              {/* Anonymous toggle */}
              <label className="flex items-start gap-3 rounded-2xl border border-surface-line bg-surface-soft p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  disabled={isSubmitting}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-surface-line text-forest-600 focus:ring-forest-600"
                />
                <span className="space-y-0.5 text-xs">
                  <span className="block font-semibold text-ink-900">
                    Make this donation anonymous
                  </span>
                  <span className="block text-ink-500">
                    Your name and ID are masked from the NGO and public views.
                  </span>
                </span>
              </label>

              {/* Sandbox outcome simulation selector */}
              <fieldset className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <legend className="px-1 text-xs font-bold uppercase tracking-wider text-amber-900">
                  Sandbox Simulation Outcome
                </legend>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label
                    className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold cursor-pointer ${
                      simulateOutcome === "SUCCEEDED"
                        ? "border-forest-600 bg-white text-forest-700"
                        : "border-amber-200 bg-white/60 text-ink-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="simulateOutcome"
                      value="SUCCEEDED"
                      checked={simulateOutcome === "SUCCEEDED"}
                      disabled={isSubmitting}
                      onChange={() => setSimulateOutcome("SUCCEEDED")}
                    />
                    <span>Simulate Success</span>
                  </label>
                  <label
                    className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold cursor-pointer ${
                      simulateOutcome === "FAILED"
                        ? "border-red-500 bg-white text-red-700"
                        : "border-amber-200 bg-white/60 text-ink-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="simulateOutcome"
                      value="FAILED"
                      checked={simulateOutcome === "FAILED"}
                      disabled={isSubmitting}
                      onChange={() => setSimulateOutcome("FAILED")}
                    />
                    <span>Simulate Failure</span>
                  </label>
                </div>
              </fieldset>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-coral-500 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-coral-600 disabled:cursor-not-allowed disabled:opacity-65"
              >
                {isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? "Processing sandbox donation…"
                    : "Submit Sandbox Donation"}
                </span>
              </button>
            </form>
          )}
        </section>

        {/* Campaign summary sidebar */}
        <aside className="lg:col-span-5 rounded-3xl border border-surface-line bg-white p-6 space-y-5">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-tealbrand-700">
              {ngo?.organizationName ?? "Verified Partner NGO"}
            </p>
            <h3 className="text-xl font-bold leading-snug text-ink-900">
              {campaign.title}
            </h3>
            <p className="text-sm leading-relaxed text-ink-500">
              {campaign.summary}
            </p>
          </div>

          <div className="space-y-2">
            <ProgressBar percent={progress} label={`${campaign.title} progress`} />
            <div className="flex justify-between text-xs text-ink-600">
              <span>
                <strong className="text-ink-900">
                  {formatMinorCurrency(campaign.totalRaisedMinor, campaign.currency)}
                </strong>{" "}
                raised (sandbox)
              </span>
              <span className="font-semibold text-forest-700">{progress}%</span>
            </div>
            <p className="text-xs text-ink-500">
              Goal: {formatMinorCurrency(campaign.goalAmountMinor, campaign.currency)} ·
              Ends {formatShortDate(campaign.endDate)}
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl bg-surface-soft p-3.5 text-xs text-ink-600">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-forest-600"
              aria-hidden="true"
            />
            <span>
              Protected by idempotency keys: accidental duplicate submissions
              return the original record without double-counting campaign totals.
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
