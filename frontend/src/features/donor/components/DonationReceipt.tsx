"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer, ShieldCheck } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ErrorState } from "@/components/public/UiStates";
import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";
import {
  formatMinorCurrency,
  formatShortDate,
  humanizeLabel,
} from "@/lib/format";
import { donorApi } from "../services/donor.api";
import type { DonorDonationDto } from "../types/donor.types";
import { SandboxNoticeBanner } from "./SandboxNoticeBanner";

export function DonationReceipt({ donationId }: { donationId: string }) {
  const [donation, setDonation] = useState<DonorDonationDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);

  const loadReceipt = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsNotFound(false);
    try {
      const res = await donorApi.getMyDonation(donationId);
      if (res.data?.donation) {
        setDonation(res.data.donation);
      } else {
        setIsNotFound(true);
        setError("Donation record not found.");
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.statusCode === 404) {
        setIsNotFound(true);
        setError(
          "This donation could not be found or does not belong to your account."
        );
      } else {
        setError(mapErrorToUserMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [donationId]);

  useEffect(() => {
    void loadReceipt();
  }, [loadReceipt]);

  function handlePrint() {
    if (typeof window !== "undefined") {
      window.print();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/donor/donations"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-700 hover:text-forest-700"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Donation History</span>
        </Link>

        {donation && (
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-900 transition hover:border-forest-600 hover:text-forest-700"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Print Sandbox Receipt</span>
          </button>
        )}
      </div>

      {loading ? (
        <div
          aria-busy="true"
          className="h-96 animate-pulse rounded-3xl border border-surface-line bg-white"
        />
      ) : error || !donation ? (
        <ErrorState
          title={isNotFound ? "Donation not found" : "Unable to load receipt"}
          description={error ?? "Donation record unavailable."}
          onRetry={isNotFound ? undefined : () => void loadReceipt()}
        />
      ) : (
        <article className="mx-auto max-w-3xl overflow-hidden rounded-3xl border border-surface-line bg-white shadow-card print:border-slate-300 print:shadow-none">
          {/* Header */}
          <div className="border-b border-surface-line bg-surface-soft px-6 py-6 sm:px-8 print:bg-white">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-forest-600 text-white print:border print:border-forest-600">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-lg font-bold tracking-tight text-ink-900">
                    SOCIALSYNC
                  </p>
                  <p className="text-xs font-semibold uppercase tracking-wider text-tealbrand-700">
                    Sandbox Donation Receipt
                  </p>
                </div>
              </div>
              <StatusBadge status={donation.status} />
            </div>

            <div className="mt-5">
              <SandboxNoticeBanner emphasis="receipt" />
            </div>
          </div>

          {/* Watermark + primary amount */}
          <div className="relative px-6 py-8 sm:px-8 space-y-6">
            <div
              aria-hidden="true"
              className="pointer-events-none select-none rounded-xl border border-dashed border-amber-300 bg-amber-50/40 px-4 py-2 text-center text-xs font-bold uppercase tracking-[0.2em] text-amber-800"
            >
              SANDBOX — NOT A VALID TAX RECEIPT
            </div>

            <div className="flex flex-col gap-1 border-b border-surface-line pb-6 text-center sm:text-left">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                Simulated Donation Amount
              </p>
              <p className="text-4xl font-bold tracking-tight text-ink-900">
                {formatMinorCurrency(donation.amountMinor, donation.currency)}
              </p>
              <p className="text-xs text-ink-500">
                Currency: {donation.currency} · {humanizeLabel(donation.donationType)}
              </p>
            </div>

            {/* Structured receipt ledger */}
            <dl className="grid gap-x-8 gap-y-5 text-sm sm:grid-cols-2">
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
                  Campaign
                </dt>
                <dd className="mt-1 font-semibold text-ink-900">
                  {donation.campaign?.title ?? "Campaign"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Recipient NGO
                </dt>
                <dd className="mt-1 font-semibold text-ink-900">
                  {donation.ngo?.organizationName ?? "Verified Partner NGO"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Donation Date
                </dt>
                <dd className="mt-1 text-ink-800">
                  {formatShortDate(donation.donationDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Privacy Preference
                </dt>
                <dd className="mt-1 text-ink-800">
                  {donation.isAnonymous
                    ? "Anonymous (identity masked from NGO & public)"
                    : "Standard donor attribution"}
                </dd>
              </div>
            </dl>

            {donation.donorMessage && (
              <div className="rounded-2xl border border-surface-line bg-surface-soft p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Donor Message
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-700">
                  {donation.donorMessage}
                </p>
              </div>
            )}

            {donation.status === "FAILED" && donation.failureReason && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                <p className="font-bold">Failure Reason</p>
                <p className="mt-1 text-xs">{donation.failureReason}</p>
              </div>
            )}

            {donation.status === "REVERSED" && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 space-y-1">
                <p className="font-bold">Donation Reversed</p>
                {donation.reversalReason && (
                  <p className="text-xs">Reason: {donation.reversalReason}</p>
                )}
                {donation.reversedAt && (
                  <p className="text-xs">
                    Reversed on: {formatShortDate(donation.reversedAt)}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-3 border-t border-surface-line pt-5 print:hidden">
              {donation.campaign && (
                <Link
                  href={`/campaigns/${donation.campaign.id}`}
                  className="inline-flex items-center rounded-xl border border-surface-line bg-white px-4 py-2 text-xs font-semibold text-ink-900 hover:border-forest-600"
                >
                  View Campaign
                </Link>
              )}
              <Link
                href="/donor/donations"
                className="inline-flex items-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-700"
              >
                All Donations
              </Link>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
