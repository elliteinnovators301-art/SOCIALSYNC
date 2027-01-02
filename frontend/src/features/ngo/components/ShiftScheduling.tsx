"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Calendar, Loader2, MapPin, Plus } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { TenantOpportunityDto, TenantShiftDto } from "../types/ngo.types";

export function ShiftScheduling() {
  const { activeNgoId } = useNgoWorkspace();
  const searchParams = useSearchParams();
  const requestedOppId = (searchParams.get("opportunityId") ?? "").trim();

  const [opportunities, setOpportunities] = useState<TenantOpportunityDto[]>([]);
  const [selectedOppId, setSelectedOppId] = useState("");
  const [requestedOppMissing, setRequestedOppMissing] = useState(false);
  const [shifts, setShifts] = useState<TenantShiftDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [location, setLocation] = useState("");
  const [maxCapacity, setMaxCapacity] = useState("10");
  const [saving, setSaving] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadOpportunities = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    setRequestedOppMissing(false);
    try {
      const res = await ngoApi.listOpportunities(activeNgoId, { page: 1, limit: 50 });
      const items = res.data?.items ?? [];
      setOpportunities(items);
      if (requestedOppId) {
        const matched = items.find((o) => o._id === requestedOppId);
        if (matched) {
          setSelectedOppId(matched._id);
          setRequestedOppMissing(false);
        } else {
          setRequestedOppMissing(true);
          setSelectedOppId(items[0]?._id ?? "");
        }
      } else {
        setSelectedOppId((prev) =>
          prev && items.some((o) => o._id === prev)
            ? prev
            : (items[0]?._id ?? "")
        );
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, requestedOppId]);

  const loadShifts = useCallback(async (oppId: string) => {
    if (!activeNgoId || !oppId) {
      setShifts([]);
      return;
    }
    try {
      const res = await ngoApi.listOpportunityShifts(activeNgoId, oppId);
      setShifts(res.data?.items ?? []);
      setError(null);
    } catch (err) {
      setShifts([]);
      setError(mapErrorToUserMessage(err));
    }
  }, [activeNgoId]);

  useEffect(() => {
    void loadOpportunities();
  }, [loadOpportunities]);

  useEffect(() => {
    if (selectedOppId) {
      void loadShifts(selectedOppId);
    }
  }, [selectedOppId, loadShifts]);

  async function handleCreateShift(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || !selectedOppId) return;
    setFormErr(null);
    setFormMsg(null);
    if (!startTime || !endTime || new Date(endTime) <= new Date(startTime)) {
      setFormErr("Shift end time must be later than start time.");
      return;
    }

    setSaving(true);
    try {
      const res = await ngoApi.createShift(activeNgoId, selectedOppId, {
        title: title.trim(),
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
        location: location.trim(),
        maxCapacity: Math.max(1, Number(maxCapacity) || 1),
      });
      if (res.data?.shift) {
        setShifts((prev) => [...prev, res.data!.shift]);
      }
      setTitle("");
      setLocation("");
      setFormMsg("Shift created successfully.");
    } catch (err) {
      setFormErr(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load shifts"
        description={error}
        onRetry={() => void loadOpportunities()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {requestedOppMissing && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>
            The requested volunteer opportunity could not be found in this NGO
            workspace. Showing the default available opportunity instead.
          </span>
        </div>
      )}
      <section className="rounded-3xl border border-surface-line bg-white p-6 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="shift-opp" className="text-sm font-semibold text-ink-900">
            Select Volunteer Opportunity
          </label>
          <select
            id="shift-opp"
            value={selectedOppId}
            onChange={(e) => setSelectedOppId(e.target.value)}
            className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
          >
            {opportunities.length === 0 ? (
              <option value="">No opportunities created yet</option>
            ) : (
              opportunities.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.title} ({o.status})
                </option>
              ))
            )}
          </select>
        </div>
      </section>

      {selectedOppId && (
        <form
          onSubmit={(e) => void handleCreateShift(e)}
          className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
        >
          <h3 className="text-lg font-bold text-ink-900 flex items-center gap-2">
            <Plus className="h-4 w-4 text-forest-700" />
            <span>Create New Shift</span>
          </h3>
          {formMsg && (
            <div role="status" className="rounded-xl border border-forest-200 bg-forest-50 p-3 text-sm text-forest-900">
              {formMsg}
            </div>
          )}
          {formErr && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {formErr}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Shift title (e.g., Morning Distribution) *"
              aria-label="Shift title"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              required
              minLength={2}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location / Venue *"
              aria-label="Shift location"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <div className="space-y-1">
              <label htmlFor="shift-start" className="text-xs font-medium text-ink-600">
                Start Time *
              </label>
              <input
                id="shift-start"
                type="datetime-local"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="shift-end" className="text-xs font-medium text-ink-600">
                End Time *
              </label>
              <input
                id="shift-end"
                type="datetime-local"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="shift-cap" className="text-xs font-medium text-ink-600">
                Max Capacity *
              </label>
              <input
                id="shift-cap"
                type="number"
                min={1}
                required
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Schedule Shift</span>
            </button>
          </div>
        </form>
      )}

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-ink-900">
          Scheduled Shifts ({shifts.length})
        </h3>
        {!loading && shifts.length === 0 ? (
          <EmptyState
            title="No shifts scheduled"
            description="Create a shift above so volunteers can reserve slots."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {shifts.map((s) => {
              const pct =
                s.maxCapacity > 0
                  ? Math.min(100, Math.round((s.confirmedCount / s.maxCapacity) * 100))
                  : 0;
              return (
                <article
                  key={s._id}
                  className="rounded-2xl border border-surface-line bg-white p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-bold text-ink-900">{s.title}</h4>
                    <StatusBadge status={s.status} />
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-xs text-ink-600">
                    <Calendar className="h-3.5 w-3.5 text-ink-400" />
                    <span>
                      {new Date(s.startTime).toLocaleString()} –{" "}
                      {new Date(s.endTime).toLocaleTimeString()}
                    </span>
                  </p>
                  <p className="inline-flex items-center gap-1.5 text-xs text-ink-600">
                    <MapPin className="h-3.5 w-3.5 text-ink-400" />
                    <span>{s.location}</span>
                  </p>
                  <div className="space-y-1">
                    <ProgressBar
                      percent={pct}
                      label={`${s.title} volunteer capacity: ${s.confirmedCount} of ${s.maxCapacity} confirmed`}
                      tone="forest"
                    />
                    <p className="text-xs text-ink-500">
                      {s.confirmedCount} / {s.maxCapacity} confirmed slots
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
