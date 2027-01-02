"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { formatShortDate } from "@/lib/format";
import { consentApi, isValidObjectId } from "../services/consent.api";
import {
  BENEFICIARY_CONSENT_TYPES,
  CONSENT_STATUSES,
  CONSENT_TYPES,
  type ConsentPagination,
  type ConsentRecordDto,
  type ConsentStatus,
  type ConsentType,
} from "../types/consent.types";
import {
  computeEffectiveConsents,
  CONSENT_TYPE_META,
  getConsentStatusBadgeClass,
  mapConsentErrorMessage,
} from "../utils/consent-format";

function shortId(id: string): string {
  return id.length > 6 ? `…${id.slice(-6)}` : id;
}

export interface CampaignConsentsPanelProps {
  campaignId: string;
  ngoId?: string;
  allowRecord?: boolean;
  selectedConsentIds?: readonly string[];
  onToggleSelectConsentId?: (id: string) => void;
  title?: string;
}

export function CampaignConsentsPanel({
  campaignId,
  ngoId,
  allowRecord = false,
  selectedConsentIds,
  onToggleSelectConsentId,
  title = "Campaign Consent Records",
}: CampaignConsentsPanelProps) {
  const [records, setRecords] = useState<ConsentRecordDto[]>([]);
  const [pagination, setPagination] = useState<ConsentPagination | null>(null);
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<ConsentType | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<ConsentStatus | "ALL">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [subjectUserId, setSubjectUserId] = useState("");
  const [consentType, setConsentType] = useState<ConsentType>(
    "BENEFICIARY_STORY_PUBLICATION"
  );
  const [status, setStatus] = useState<ConsentStatus>("GRANTED");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const loadRecords = useCallback(async () => {
    if (!campaignId || !isValidObjectId(campaignId)) {
      setRecords([]);
      setPagination(null);
      setLoading(false);
      setError("Invalid campaign identifier.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await consentApi.listCampaignConsents(campaignId, {
        page,
        limit: 10,
        consentType: typeFilter === "ALL" ? undefined : typeFilter,
        status: statusFilter === "ALL" ? undefined : statusFilter,
      });
      if (res.data) {
        setRecords(res.data.items);
        setPagination(res.data.pagination);
      }
    } catch (err) {
      setError(
        mapConsentErrorMessage(
          err,
          "Unable to load campaign consent records. Please try again."
        )
      );
    } finally {
      setLoading(false);
    }
  }, [campaignId, page, typeFilter, statusFilter]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const effectiveMap = useMemo(
    () => computeEffectiveConsents(records),
    [records]
  );

  async function handleRecordBeneficiary(e: React.FormEvent) {
    e.preventDefault();
    if (!ngoId || !allowRecord || saving) return;

    if (!isValidObjectId(subjectUserId)) {
      setFeedback({
        kind: "error",
        message: "Beneficiary User ID must be a valid 24-character ID.",
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      await consentApi.recordBeneficiaryConsent(ngoId, {
        subjectUserId: subjectUserId.trim(),
        consentType,
        status,
        policyVersion: "1.0",
        campaignId,
        notes: notes.trim() || undefined,
      });
      setSubjectUserId("");
      setNotes("");
      setShowForm(false);
      setFeedback({
        kind: "success",
        message: "Beneficiary consent record appended immutably.",
      });
      setPage(1);
      await loadRecords();
    } catch (err) {
      setFeedback({
        kind: "error",
        message: mapConsentErrorMessage(
          err,
          "Could not record beneficiary consent. Please try again."
        ),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-label={title}
      className="rounded-3xl border border-surface-line bg-white p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-forest-700" aria-hidden="true" />
            <h3 className="text-base font-bold text-ink-900">{title}</h3>
          </div>
          <p className="text-xs text-ink-500">
            Append-only consent history linked to this campaign. No personal
            contact details are displayed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadRecords()}
            className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-surface-soft disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
          {allowRecord && ngoId && (
            <button
              type="button"
              onClick={() => setShowForm((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl bg-forest-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-700"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showForm ? "Close" : "Record Consent"}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.kind === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-forest-200 bg-forest-50 text-forest-900"
          }`}
        >
          {feedback.kind === "error" ? (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {showForm && allowRecord && ngoId && (
        <form
          onSubmit={(e) => void handleRecordBeneficiary(e)}
          className="rounded-2xl border border-surface-line bg-surface-soft p-4 space-y-3"
        >
          <p className="text-xs font-bold text-ink-900">
            Append Beneficiary Consent Record
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="beneficiary-user-id"
                className="block text-[11px] font-semibold text-ink-700"
              >
                Beneficiary User ID
              </label>
              <input
                id="beneficiary-user-id"
                type="text"
                required
                value={subjectUserId}
                onChange={(e) => setSubjectUserId(e.target.value)}
                placeholder="24-character ObjectId"
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-xs text-ink-900"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="beneficiary-consent-type"
                className="block text-[11px] font-semibold text-ink-700"
              >
                Consent Category
              </label>
              <select
                id="beneficiary-consent-type"
                value={consentType}
                onChange={(e) => setConsentType(e.target.value as ConsentType)}
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-xs text-ink-900"
              >
                {BENEFICIARY_CONSENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CONSENT_TYPE_META[t].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="beneficiary-consent-status"
                className="block text-[11px] font-semibold text-ink-700"
              >
                Decision
              </label>
              <select
                id="beneficiary-consent-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ConsentStatus)}
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-xs text-ink-900"
              >
                {CONSENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="beneficiary-consent-notes"
                className="block text-[11px] font-semibold text-ink-700"
              >
                Notes (optional)
              </label>
              <input
                id="beneficiary-consent-notes"
                type="text"
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Consent collection context"
                className="w-full rounded-xl border border-surface-line bg-white px-3 py-2 text-xs text-ink-900"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Append Consent Record</span>
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter campaign consents by type"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as ConsentType | "ALL");
            setPage(1);
          }}
          className="rounded-xl border border-surface-line bg-surface-soft px-3 py-1.5 text-xs font-semibold text-ink-800"
        >
          <option value="ALL">All types</option>
          {CONSENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {CONSENT_TYPE_META[t].label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter campaign consents by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as ConsentStatus | "ALL");
            setPage(1);
          }}
          className="rounded-xl border border-surface-line bg-surface-soft px-3 py-1.5 text-xs font-semibold text-ink-800"
        >
          <option value="ALL">All statuses</option>
          {CONSENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div
          className="flex items-center justify-center gap-2 rounded-2xl border border-surface-line bg-surface-soft py-8 text-xs text-ink-500"
          role="status"
        >
          <Loader2 className="h-4 w-4 animate-spin text-forest-600" aria-hidden="true" />
          <span>Loading campaign consents…</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-center"
        >
          <p className="text-xs text-red-800">{error}</p>
          <button
            type="button"
            onClick={() => void loadRecords()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      ) : records.length === 0 ? (
        <div
          role="status"
          className="rounded-2xl border border-dashed border-surface-line bg-surface-soft px-4 py-6 text-center text-xs text-ink-500"
        >
          No consent records found for this campaign.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-surface-line">
          <table className="min-w-full divide-y divide-surface-line text-left text-xs">
            <thead className="bg-surface-soft text-[11px] font-semibold uppercase tracking-wide text-ink-600">
              <tr>
                {onToggleSelectConsentId && <th className="px-3 py-2">Link</th>}
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Policy</th>
                <th className="px-3 py-2">Recorded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-line bg-white">
              {records.map((rec) => {
                const effectiveKey = `${rec.consentType}:${rec.campaignId ?? ""}`;
                const latest = effectiveMap.get(effectiveKey);
                const isSelectable =
                  Boolean(onToggleSelectConsentId) &&
                  rec.status === "GRANTED" &&
                  BENEFICIARY_CONSENT_TYPES.includes(rec.consentType) &&
                  latest?.status === "GRANTED" &&
                  latest?.id === rec.id;
                const checked = Boolean(selectedConsentIds?.includes(rec.id));

                return (
                  <tr key={rec.id}>
                    {onToggleSelectConsentId && (
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Link consent ${shortId(rec.id)}`}
                          disabled={!isSelectable}
                          checked={checked}
                          onChange={() => onToggleSelectConsentId(rec.id)}
                          className="h-4 w-4 rounded border-slate-300 text-forest-600 focus:ring-forest-500 disabled:opacity-40"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 font-semibold text-ink-900">
                      {CONSENT_TYPE_META[rec.consentType].label}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getConsentStatusBadgeClass(rec.status)}`}
                      >
                        {rec.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-ink-600">
                      {shortId(rec.userId)}
                    </td>
                    <td className="px-3 py-2 text-ink-600">
                      v{rec.policyVersion}
                    </td>
                    <td className="px-3 py-2 text-ink-600">
                      {formatShortDate(rec.withdrawnAt ?? rec.consentedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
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
    </section>
  );
}
