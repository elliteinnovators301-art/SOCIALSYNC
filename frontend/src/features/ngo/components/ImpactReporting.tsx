"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Send } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CampaignConsentsPanel } from "@/features/consents/components/CampaignConsentsPanel";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatMinorCurrency, formatShortDate } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { TenantCampaignDto, TenantImpactReportDto } from "../types/ngo.types";

export function ImpactReporting() {
  const { activeNgoId, memberships } = useNgoWorkspace();
  const activeRole =
    memberships.find((m) => m.ngoProfileId === activeNgoId)?.role ?? null;
  const canManageConsents =
    activeRole === "NGO_OWNER" ||
    activeRole === "NGO_ADMIN" ||
    activeRole === "CAMPAIGN_MANAGER";
  const [reports, setReports] = useState<TenantImpactReportDto[]>([]);
  const [campaigns, setCampaigns] = useState<TenantCampaignDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const [selectedConsentIds, setSelectedConsentIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [beneficiariesReached, setBeneficiariesReached] = useState("100");
  const [outcomesAchieved, setOutcomesAchieved] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [fundsReceivedMajor, setFundsReceivedMajor] = useState("0");
  const [fundsSpentMajor, setFundsSpentMajor] = useState("0");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const [repRes, campRes] = await Promise.all([
        ngoApi.listImpactReports(activeNgoId, { page: 1, limit: 50 }),
        ngoApi.listCampaigns(activeNgoId, { page: 1, limit: 50 }),
      ]);
      setReports(repRes.data?.items ?? []);
      const campItems = campRes.data?.items ?? [];
      setCampaigns(campItems);
      if (campItems.length > 0 && !campaignId) setCampaignId(campItems[0].id);
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, campaignId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || !campaignId) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await ngoApi.createImpactReport(activeNgoId, {
        campaignId,
        title: title.trim(),
        beneficiariesReached: Math.max(0, Number(beneficiariesReached) || 0),
        resourcesDistributed: [],
        outcomesAchieved: outcomesAchieved.trim(),
        supportingEvidenceUrls: [],
        ...(selectedConsentIds.length > 0
          ? { consentRecordIds: selectedConsentIds }
          : {}),
        reportingPeriodStart: new Date(periodStart).toISOString(),
        reportingPeriodEnd: new Date(periodEnd).toISOString(),
        currency: "INR",
        fundsReceivedMinor: Math.round((Number(fundsReceivedMajor) || 0) * 100),
        fundsSpentMinor: Math.round((Number(fundsSpentMajor) || 0) * 100),
      });
      setShowForm(false);
      setTitle("");
      setOutcomesAchieved("");
      setSelectedConsentIds([]);
      setFeedback("Impact report draft created.");
      await loadData();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function submitForVerification(reportId: string) {
    if (!activeNgoId) return;
    setError(null);
    setFeedback(null);
    try {
      await ngoApi.submitImpactReport(activeNgoId, reportId);
      setFeedback("Impact report submitted for moderator verification.");
      await loadData();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    }
  }

  const columns: DataTableColumn<TenantImpactReportDto>[] = [
    {
      key: "title",
      header: "Report",
      render: (r) => (
        <div>
          <p className="font-semibold text-ink-900">{r.title}</p>
          <p className="text-xs text-ink-500">
            {formatShortDate(r.reportingPeriodStart)} –{" "}
            {formatShortDate(r.reportingPeriodEnd)}
          </p>
        </div>
      ),
    },
    {
      key: "beneficiaries",
      header: "Beneficiaries",
      render: (r) => (
        <span className="font-bold text-ink-900">
          {r.beneficiariesReached.toLocaleString("en-IN")}
        </span>
      ),
    },
    {
      key: "funds",
      header: "Received / Spent",
      render: (r) => (
        <span className="text-xs text-ink-600">
          {formatMinorCurrency(r.fundsReceivedMinor, r.currency)} /{" "}
          {formatMinorCurrency(r.fundsSpentMinor, r.currency)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.verificationStatus} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? "Close Form" : "Draft Impact Report"}</span>
        </button>
      </div>

      {feedback && (
        <div role="status" className="rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {feedback}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
        >
          <h3 className="text-lg font-bold text-ink-900">Create Impact Report Draft</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              required
              value={campaignId}
              onChange={(e) => {
                setCampaignId(e.target.value);
                setSelectedConsentIds([]);
              }}
              aria-label="Campaign"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Report title *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="date"
              required
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              aria-label="Period start"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="date"
              required
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              aria-label="Period end"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="number"
              min={0}
              required
              value={beneficiariesReached}
              onChange={(e) => setBeneficiariesReached(e.target.value)}
              placeholder="Beneficiaries reached"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={fundsReceivedMajor}
                onChange={(e) => setFundsReceivedMajor(e.target.value)}
                placeholder="Received (INR)"
                className="rounded-xl border border-surface-line bg-surface-soft px-3 py-2.5 text-sm"
              />
              <input
                type="number"
                min={0}
                value={fundsSpentMajor}
                onChange={(e) => setFundsSpentMajor(e.target.value)}
                placeholder="Spent (INR)"
                className="rounded-xl border border-surface-line bg-surface-soft px-3 py-2.5 text-sm"
              />
            </div>
            <textarea
              required
              minLength={10}
              rows={3}
              value={outcomesAchieved}
              onChange={(e) => setOutcomesAchieved(e.target.value)}
              placeholder="Describe measurable outcomes achieved *"
              className="sm:col-span-2 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Save Draft</span>
            </button>
          </div>
        </form>
      )}

      {canManageConsents && activeNgoId && campaignId && (
        <CampaignConsentsPanel
          campaignId={campaignId}
          ngoId={activeNgoId}
          allowRecord={true}
          selectedConsentIds={showForm ? selectedConsentIds : undefined}
          onToggleSelectConsentId={
            showForm
              ? (id) =>
                  setSelectedConsentIds((prev) =>
                    prev.includes(id)
                      ? prev.filter((item) => item !== id)
                      : [...prev, id]
                  )
              : undefined
          }
          title="Beneficiary Consents for Selected Campaign"
        />
      )}

      <DataTable
        caption="NGO impact reports"
        columns={columns}
        data={reports}
        keyExtractor={(r) => r._id}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        emptyTitle="No impact reports yet"
        emptyDescription="Draft and submit impact reports so verified outcomes publish to the transparency dashboard."
        renderActions={(r) =>
          r.verificationStatus === "DRAFT" || r.verificationStatus === "REJECTED" ? (
            <button
              type="button"
              onClick={() => void submitForVerification(r._id)}
              className="inline-flex items-center gap-1 rounded-lg bg-tealbrand-600 px-2.5 py-1 text-xs font-semibold text-white"
            >
              <Send className="h-3 w-3" />
              <span>Submit</span>
            </button>
          ) : null
        }
      />
    </div>
  );
}
