"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { formatShortDate } from "@/lib/format";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { consentApi } from "../services/consent.api";
import type {
  ConsentPagination,
  ConsentRecordDto,
  ConsentStatus,
  ConsentType,
} from "../types/consent.types";
import {
  computeEffectiveConsents,
  CONSENT_TYPE_META,
  getConsentStatusBadgeClass,
  mapConsentErrorMessage,
} from "../utils/consent-format";

const SELF_MANAGEABLE_TYPES: readonly ConsentType[] = [
  "PUBLIC_DONOR_DISPLAY",
  "PUBLIC_VOLUNTEER_PROFILE",
  "COMMUNICATIONS",
];

const HISTORY_PAGE_SIZE = 10;

export function MyConsentsSection() {
  const { user, isAuthenticated } = useAuth();
  const activeUserId = isAuthenticated ? (user?.id ?? null) : null;

  const [history, setHistory] = useState<ConsentRecordDto[]>([]);
  const [pagination, setPagination] = useState<ConsentPagination | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const [busyType, setBusyType] = useState<ConsentType | null>(null);

  const epochRef = useRef(0);

  const loadConsents = useCallback(
    async (targetPage: number) => {
      if (!activeUserId) {
        setHistory([]);
        setPagination(null);
        setLoading(false);
        return;
      }
      const epoch = epochRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await consentApi.listMyConsents({
          page: targetPage,
          limit: HISTORY_PAGE_SIZE,
        });
        if (epochRef.current === epoch && res.data) {
          setHistory(res.data.items);
          setPagination(res.data.pagination);
        }
      } catch (err) {
        if (epochRef.current === epoch) {
          setError(
            mapConsentErrorMessage(
              err,
              "Unable to load your consent history. Please try again."
            )
          );
        }
      } finally {
        if (epochRef.current === epoch) {
          setLoading(false);
        }
      }
    },
    [activeUserId]
  );

  useEffect(() => {
    epochRef.current += 1;
    setHistory([]);
    setPagination(null);
    setActionFeedback(null);
    void loadConsents(page);
  }, [activeUserId, page, loadConsents]);

  const effectiveMap = useMemo(
    () => computeEffectiveConsents(history),
    [history]
  );

  async function handleConsentDecision(
    consentType: ConsentType,
    status: ConsentStatus
  ) {
    if (busyType) return;
    setBusyType(consentType);
    setActionFeedback(null);
    try {
      await consentApi.recordMyConsent({
        consentType,
        status,
        policyVersion: "1.0",
      });
      setActionFeedback({
        kind: "success",
        message: `${CONSENT_TYPE_META[consentType].label} recorded as ${status.toLowerCase()}. Historical entries remain immutable.`,
      });
      if (page !== 1) {
        setPage(1);
      } else {
        await loadConsents(1);
      }
    } catch (err) {
      setActionFeedback({
        kind: "error",
        message: mapConsentErrorMessage(
          err,
          "Could not record your consent decision. Please try again."
        ),
      });
    } finally {
      setBusyType(null);
    }
  }

  const termsRecord = effectiveMap.get("DATA_PROCESSING_TERMS:");

  return (
    <section
      aria-labelledby="my-consents-heading"
      className="rounded-3xl border border-surface-line bg-white p-6 sm:p-7 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-forest-700" aria-hidden="true" />
            <h2
              id="my-consents-heading"
              className="text-lg font-bold text-ink-900"
            >
              Privacy &amp; Consent Records
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-ink-500">
            Consent records are strictly append-only. Recording a grant or
            withdrawal adds a new versioned entry without altering past history.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadConsents(page)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {actionFeedback && (
        <div
          role={actionFeedback.kind === "error" ? "alert" : "status"}
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            actionFeedback.kind === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-forest-200 bg-forest-50 text-forest-900"
          }`}
        >
          {actionFeedback.kind === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" aria-hidden="true" />
          )}
          <span>{actionFeedback.message}</span>
        </div>
      )}

      {/* Core platform terms (read-only status) */}
      <div className="rounded-2xl border border-surface-line bg-surface-soft p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-ink-900">
              {CONSENT_TYPE_META.DATA_PROCESSING_TERMS.label}
            </p>
            <p className="text-xs text-ink-500">
              {CONSENT_TYPE_META.DATA_PROCESSING_TERMS.description}
            </p>
          </div>
          {termsRecord ? (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getConsentStatusBadgeClass(termsRecord.status)}`}
            >
              {termsRecord.status} (v{termsRecord.policyVersion})
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-ink-600">
              Not recorded
            </span>
          )}
        </div>
      </div>

      {/* Self-manageable consent categories */}
      <div className="grid gap-3 sm:grid-cols-3">
        {SELF_MANAGEABLE_TYPES.map((type) => {
          const meta = CONSENT_TYPE_META[type];
          const current = effectiveMap.get(`${type}:`);
          const isBusy = busyType === type;
          const isGranted = current?.status === "GRANTED";

          return (
            <div
              key={type}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-surface-line bg-white p-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="text-xs font-bold text-ink-900">{meta.label}</p>
                  {current ? (
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getConsentStatusBadgeClass(current.status)}`}
                    >
                      {current.status}
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full border border-slate-200 bg-surface-soft px-2 py-0.5 text-[10px] font-semibold text-ink-600">
                      Not recorded
                    </span>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-ink-500">
                  {meta.description}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {!isGranted ? (
                  <button
                    type="button"
                    disabled={Boolean(busyType)}
                    onClick={() => void handleConsentDecision(type, "GRANTED")}
                    className="inline-flex items-center gap-1 rounded-lg bg-forest-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:opacity-50"
                  >
                    {isBusy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                    <span>Grant</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busyType)}
                    onClick={() => void handleConsentDecision(type, "WITHDRAWN")}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50"
                  >
                    {isBusy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                    <span>Withdraw</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Append-only history */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-ink-900">
          Consent History (Append-Only)
        </h3>

        {loading ? (
          <div
            className="flex items-center justify-center gap-2 rounded-2xl border border-surface-line bg-surface-soft py-8 text-xs text-ink-500"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="h-4 w-4 animate-spin text-forest-600" aria-hidden="true" />
            <span>Loading consent history…</span>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-center"
          >
            <p className="text-xs text-red-800">{error}</p>
            <button
              type="button"
              onClick={() => void loadConsents(page)}
              className="inline-flex items-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              Retry
            </button>
          </div>
        ) : history.length === 0 ? (
          <div
            role="status"
            className="rounded-2xl border border-dashed border-surface-line bg-surface-soft px-4 py-8 text-center"
          >
            <p className="text-xs font-semibold text-ink-800">
              No consent history records yet
            </p>
            <p className="mt-1 text-xs text-ink-500">
              New consent grants or withdrawals you submit will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-surface-line">
            <table className="min-w-full divide-y divide-surface-line text-left text-xs">
              <thead className="bg-surface-soft text-[11px] font-semibold uppercase tracking-wide text-ink-600">
                <tr>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Policy</th>
                  <th className="px-4 py-2.5">Recorded</th>
                  <th className="px-4 py-2.5">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-line bg-white">
                {history.map((record) => (
                  <tr key={record.id}>
                    <td className="px-4 py-2.5 font-semibold text-ink-900">
                      {CONSENT_TYPE_META[record.consentType].label}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getConsentStatusBadgeClass(record.status)}`}
                      >
                        {record.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-ink-600">
                      v{record.policyVersion}
                    </td>
                    <td className="px-4 py-2.5 text-ink-600">
                      {formatShortDate(record.withdrawnAt ?? record.consentedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-ink-500">
                      {record.notes || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination && pagination.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-xs text-ink-500">
              Page {pagination.page} of {pagination.totalPages} ({pagination.total}{" "}
              records)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!pagination.hasPrevPage || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:bg-surface-soft disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={!pagination.hasNextPage || loading}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:bg-surface-soft disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
