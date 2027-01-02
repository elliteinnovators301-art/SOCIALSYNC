"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Plus } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  OpportunityStatus,
  TenantCampaignDto,
  TenantOpportunityDto,
  VolunteerRegistrationMode,
} from "../types/ngo.types";

const REGISTRATION_MODE_LABELS: Record<VolunteerRegistrationMode, string> = {
  INSTANT_CONFIRMATION: "Instant Confirmation",
  NGO_APPROVAL_REQUIRED: "NGO Approval Required",
};

export function OpportunityManagement() {
  const { activeNgoId } = useNgoWorkspace();
  const [opportunities, setOpportunities] = useState<TenantOpportunityDto[]>([]);
  const [campaigns, setCampaigns] = useState<TenantCampaignDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [country, setCountry] = useState("India");
  const [venue, setVenue] = useState("");
  const [isRemote, setIsRemote] = useState(false);
  const [requiredVolunteers, setRequiredVolunteers] = useState("10");
  const [status, setStatus] = useState<OpportunityStatus>("OPEN");
  const [registrationMode, setRegistrationMode] =
    useState<VolunteerRegistrationMode>("INSTANT_CONFIRMATION");
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [updatingModeId, setUpdatingModeId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const [oppsRes, campsRes] = await Promise.all([
        ngoApi.listOpportunities(activeNgoId, { page: 1, limit: 50 }),
        ngoApi.listCampaigns(activeNgoId, { page: 1, limit: 50 }),
      ]);
      setOpportunities(oppsRes.data?.items ?? []);
      setCampaigns(campsRes.data?.items ?? []);
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId) return;
    setFormErr(null);
    setSaving(true);
    try {
      const res = await ngoApi.createOpportunity(activeNgoId, {
        ...(campaignId ? { campaignId } : {}),
        title: title.trim(),
        description: description.trim(),
        requiredSkills: skillsText
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        location: {
          city: city.trim(),
          state: stateName.trim(),
          country: country.trim(),
          ...(venue.trim() ? { venue: venue.trim() } : {}),
          isRemote,
        },
        requiredVolunteers: Math.max(1, Number(requiredVolunteers) || 1),
        status,
        registrationMode,
      });
      if (res.data?.opportunity) {
        setOpportunities((prev) => [res.data!.opportunity, ...prev]);
      }
      setShowForm(false);
      setTitle("");
      setDescription("");
      setSkillsText("");
      setVenue("");
      setRegistrationMode("INSTANT_CONFIRMATION");
    } catch (err) {
      setFormErr(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(opp: TenantOpportunityDto) {
    if (!activeNgoId) return;
    setActionError(null);
    const next: OpportunityStatus = opp.status === "OPEN" ? "CLOSED" : "OPEN";
    try {
      await ngoApi.updateOpportunity(activeNgoId, opp._id, { status: next });
      setOpportunities((prev) =>
        prev.map((item) => (item._id === opp._id ? { ...item, status: next } : item))
      );
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    }
  }

  async function handleModeChange(
    opp: TenantOpportunityDto,
    nextMode: VolunteerRegistrationMode
  ) {
    if (!activeNgoId || updatingModeId === opp._id) return;
    const currentMode = opp.registrationMode ?? "INSTANT_CONFIRMATION";
    if (nextMode === currentMode) return;
    setUpdatingModeId(opp._id);
    setActionError(null);
    try {
      const res = await ngoApi.updateOpportunity(activeNgoId, opp._id, {
        registrationMode: nextMode,
      });
      const persistedMode = res.data?.opportunity?.registrationMode ?? nextMode;
      setOpportunities((prev) =>
        prev.map((item) =>
          item._id === opp._id
            ? { ...item, registrationMode: persistedMode }
            : item
        )
      );
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setUpdatingModeId(null);
    }
  }

  const columns: DataTableColumn<TenantOpportunityDto>[] = [
    {
      key: "title",
      header: "Opportunity",
      cellClassName: "min-w-[160px]",
      render: (o) => (
        <div>
          <p className="font-semibold text-ink-900">{o.title}</p>
          <p className="text-xs text-ink-500">
            {o.location.city}, {o.location.state}
            {o.location.isRemote ? " · Remote" : ""}
          </p>
        </div>
      ),
    },
    {
      key: "registrationMode",
      header: "Registration Mode",
      cellClassName: "min-w-[195px]",
      render: (o) => {
        const mode: VolunteerRegistrationMode =
          o.registrationMode ?? "INSTANT_CONFIRMATION";
        const isUpdating = updatingModeId === o._id;
        return (
          <div className="flex flex-col gap-1.5">
            <span
              className={`inline-flex w-fit items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                mode === "NGO_APPROVAL_REQUIRED"
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-forest-200 bg-forest-50 text-forest-700"
              }`}
            >
              {REGISTRATION_MODE_LABELS[mode]}
            </span>
            <select
              aria-label={`Registration mode for ${o.title}`}
              value={mode}
              disabled={isUpdating}
              onChange={(e) =>
                void handleModeChange(
                  o,
                  e.target.value as VolunteerRegistrationMode
                )
              }
              className="w-fit max-w-full rounded-lg border border-surface-line bg-surface-soft px-2 py-1 text-xs font-medium text-ink-800 focus:border-forest-600 focus:bg-white focus:outline-none disabled:opacity-60"
            >
              <option value="INSTANT_CONFIRMATION">Instant Confirmation</option>
              <option value="NGO_APPROVAL_REQUIRED">NGO Approval Required</option>
            </select>
          </div>
        );
      },
    },
    {
      key: "volunteers",
      header: "Target Volunteers",
      render: (o) => <span className="font-semibold">{o.requiredVolunteers}</span>,
    },
    {
      key: "skills",
      header: "Skills",
      render: (o) => (
        <span className="text-xs text-ink-600">
          {o.requiredSkills.length > 0 ? o.requiredSkills.join(", ") : "Open to all"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (o) => <StatusBadge status={o.status} />,
    },
  ];

  return (
    <div className="space-y-5">
      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError}
        </div>
      )}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? "Close Form" : "New Opportunity"}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
        >
          <h3 className="text-lg font-bold text-ink-900">Create Volunteer Opportunity</h3>
          {formErr && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {formErr}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              required
              minLength={5}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Opportunity Title *"
              aria-label="Opportunity title"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              aria-label="Linked campaign"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              <option value="">No linked campaign</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <textarea
              required
              minLength={10}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Role description and responsibilities *"
              aria-label="Opportunity description"
              className="sm:col-span-2 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Required skills (comma-separated, e.g., first aid, logistics)"
              aria-label="Required skills"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="number"
              min={1}
              required
              value={requiredVolunteers}
              onChange={(e) => setRequiredVolunteers(e.target.value)}
              placeholder="Volunteers needed"
              aria-label="Required volunteers"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City *"
              aria-label="City"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="State *"
              aria-label="State"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Country *"
              aria-label="Country"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Venue (optional)"
              aria-label="Venue"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as OpportunityStatus)}
              aria-label="Status"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              <option value="OPEN">OPEN</option>
              <option value="DRAFT">DRAFT</option>
            </select>
            <div className="space-y-1">
              <label
                htmlFor="opp-registration-mode"
                className="text-xs font-medium text-ink-600"
              >
                Registration Mode
              </label>
              <select
                id="opp-registration-mode"
                aria-label="Registration Mode"
                value={registrationMode}
                onChange={(e) =>
                  setRegistrationMode(e.target.value as VolunteerRegistrationMode)
                }
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              >
                <option value="INSTANT_CONFIRMATION">Instant Confirmation</option>
                <option value="NGO_APPROVAL_REQUIRED">NGO Approval Required</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-ink-700">
              <input
                type="checkbox"
                checked={isRemote}
                onChange={(e) => setIsRemote(e.target.checked)}
                className="h-4 w-4 rounded border-surface-line text-forest-600"
              />
              <span>Remote friendly</span>
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Publish Opportunity</span>
            </button>
          </div>
        </form>
      )}

      <DataTable
        caption="NGO volunteer opportunities"
        columns={columns}
        data={opportunities}
        keyExtractor={(o) => o._id}
        minWidthClassName="min-w-[740px]"
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        emptyTitle="No volunteer opportunities yet"
        emptyDescription="Create an opportunity to start scheduling shifts and accepting volunteers."
        renderActions={(o) => (
          <div className="inline-flex items-center gap-1.5">
            <Link
              href={`/ngo/volunteers/shifts?opportunityId=${encodeURIComponent(o._id)}`}
              className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-forest-700 hover:border-forest-600"
            >
              Shifts
            </Link>
            <button
              type="button"
              onClick={() => void toggleStatus(o)}
              className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:bg-surface-soft"
            >
              {o.status === "OPEN" ? "Close" : "Reopen"}
            </button>
          </div>
        )}
      />
    </div>
  );
}
