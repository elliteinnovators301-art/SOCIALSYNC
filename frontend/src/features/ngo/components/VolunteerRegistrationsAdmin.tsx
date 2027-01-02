"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { AttendanceStatus, TenantRegistrationDto } from "../types/ngo.types";

const STATUS_TABS = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "APPROVED", label: "Approved" },
  { value: "COMPLETED", label: "Completed" },
  { value: "WITHDRAWN", label: "Withdrawn" },
  { value: "NO_SHOW", label: "No Show" },
];

export function VolunteerRegistrationsAdmin() {
  const { activeNgoId } = useNgoWorkspace();
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [registrations, setRegistrations] = useState<TenantRegistrationDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [attTarget, setAttTarget] = useState<TenantRegistrationDto | null>(null);
  const [attStatus, setAttStatus] = useState<AttendanceStatus>("PRESENT");
  const [hoursLogged, setHoursLogged] = useState("4");
  const [attNotes, setAttNotes] = useState("");
  const [recording, setRecording] = useState(false);

  const [confirmTransition, setConfirmTransition] = useState<{
    reg: TenantRegistrationDto;
    next: "COMPLETED" | "NO_SHOW";
  } | null>(null);
  const [transitioning, setTransitioning] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);

  const loadRegistrations = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ngoApi.listRegistrations(activeNgoId, {
        page,
        limit: 10,
        status: status === "ALL" ? undefined : status,
      });
      if (res.data) {
        setRegistrations(res.data.items);
        setTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, page, status]);

  useEffect(() => {
    void loadRegistrations();
  }, [loadRegistrations]);

  async function updateStatus(
    reg: TenantRegistrationDto,
    next: "APPROVED" | "REJECTED" | "COMPLETED" | "NO_SHOW"
  ) {
    if (!activeNgoId) return;
    setFeedback(null);
    setActionError(null);
    try {
      await ngoApi.updateRegistrationStatus(activeNgoId, reg._id, next);
      setFeedback(`Registration updated to ${next}.`);
      await loadRegistrations();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
      await loadRegistrations();
    }
  }

  async function handleConfirmTransition() {
    if (!activeNgoId || !confirmTransition || transitioning) return;
    setTransitioning(true);
    setTransitionError(null);
    setFeedback(null);
    setActionError(null);
    try {
      await ngoApi.updateRegistrationStatus(
        activeNgoId,
        confirmTransition.reg._id,
        confirmTransition.next
      );
      setFeedback(
        `Registration for ${confirmTransition.reg.volunteerName ?? "volunteer"} marked ${confirmTransition.next}.`
      );
      setConfirmTransition(null);
      await loadRegistrations();
    } catch (err) {
      setTransitionError(mapErrorToUserMessage(err));
    } finally {
      setTransitioning(false);
    }
  }

  async function handleRecordAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || !attTarget || recording) return;
    setRecording(true);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.recordAttendance(activeNgoId, attTarget._id, {
        status: attStatus,
        hoursLogged: Math.max(0, Number(hoursLogged) || 0),
        ...(attNotes.trim() ? { notes: attNotes.trim() } : {}),
      });
      setFeedback("Attendance recorded and volunteer verified hours updated.");
      setAttTarget(null);
      setAttNotes("");
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setRecording(false);
    }
  }

  const columns: DataTableColumn<TenantRegistrationDto>[] = [
    {
      key: "volunteer",
      header: "Volunteer / Shift",
      render: (r) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold text-ink-900">
            {r.volunteerName ?? "Volunteer unavailable"}
          </p>
          <p className="text-ink-500">
            {r.shiftTitle ?? "Shift unavailable"}
            {r.opportunityTitle ? ` · ${r.opportunityTitle}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "applied",
      header: "Applied On",
      render: (r) => (
        <span className="text-xs text-ink-600">
          {formatShortDate(r.applicationDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.status} />,
    },
  ];

  return (
    <div className="space-y-5">
      <FilterTabs
        ariaLabel="Registration status filter"
        options={STATUS_TABS}
        value={status}
        onChange={(next) => {
          setStatus(next);
          setPage(1);
        }}
      />

      {feedback && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          <CheckCircle2 className="h-4 w-4 text-forest-600" />
          <span>{feedback}</span>
        </div>
      )}
      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError}
        </div>
      )}

      {attTarget && (
        <form
          onSubmit={(e) => void handleRecordAttendance(e)}
          className="rounded-2xl border border-forest-200 bg-forest-50/60 p-5 space-y-4"
        >
          <h3 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <ClipboardCheck className="h-4 w-4 text-forest-700" />
            <span>
              Record Attendance — {attTarget.volunteerName ?? "Volunteer unavailable"}
            </span>
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={attStatus}
              onChange={(e) => setAttStatus(e.target.value as AttendanceStatus)}
              aria-label="Attendance status"
              className="rounded-xl border border-surface-line bg-white px-3 py-2 text-sm"
            >
              <option value="PRESENT">PRESENT</option>
              <option value="LATE">LATE</option>
              <option value="ABSENT">ABSENT</option>
              <option value="EXCUSED">EXCUSED</option>
            </select>
            <input
              type="number"
              min={0}
              max={24}
              step="0.5"
              value={hoursLogged}
              onChange={(e) => setHoursLogged(e.target.value)}
              placeholder="Hours logged"
              aria-label="Hours logged"
              className="rounded-xl border border-surface-line bg-white px-3 py-2 text-sm"
            />
            <input
              value={attNotes}
              onChange={(e) => setAttNotes(e.target.value)}
              placeholder="Notes (optional)"
              aria-label="Attendance notes"
              className="rounded-xl border border-surface-line bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAttTarget(null)}
              className="rounded-xl border border-surface-line bg-white px-4 py-2 text-xs font-semibold text-ink-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={recording}
              className="rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
            >
              {recording ? "Saving…" : "Save Attendance"}
            </button>
          </div>
        </form>
      )}

      <DataTable
        caption="Volunteer registrations"
        columns={columns}
        data={registrations}
        keyExtractor={(r) => r._id}
        loading={loading}
        error={error}
        onRetry={() => void loadRegistrations()}
        emptyTitle="No volunteer registrations"
        emptyDescription="Volunteer applications for your scheduled shifts will appear here."
        renderActions={(r) => (
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            {r.status === "PENDING" && (
              <>
                <button
                  type="button"
                  onClick={() => void updateStatus(r, "APPROVED")}
                  className="rounded-lg bg-forest-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-forest-700"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => void updateStatus(r, "REJECTED")}
                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700"
                >
                  Reject
                </button>
              </>
            )}
            {(r.status === "APPROVED" || r.status === "COMPLETED") && (
              <button
                type="button"
                onClick={() => setAttTarget(r)}
                className="rounded-lg border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-1 text-xs font-semibold text-tealbrand-700 hover:bg-tealbrand-100"
              >
                Attendance
              </button>
            )}
            {r.status === "APPROVED" && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTransitionError(null);
                    setConfirmTransition({ reg: r, next: "COMPLETED" });
                  }}
                  className="rounded-lg border border-forest-200 bg-forest-50 px-2.5 py-1 text-xs font-semibold text-forest-700 hover:bg-forest-100"
                >
                  Complete
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTransitionError(null);
                    setConfirmTransition({ reg: r, next: "NO_SHOW" });
                  }}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  No Show
                </button>
              </>
            )}
          </div>
        )}
      />

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      )}

      {confirmTransition && (
        <ConfirmDecisionModal
          open={true}
          title={
            confirmTransition.next === "COMPLETED"
              ? "Mark Registration Completed"
              : "Mark Volunteer No Show"
          }
          description={
            confirmTransition.next === "COMPLETED"
              ? `Finalize ${confirmTransition.reg.volunteerName ?? "this volunteer"}'s registration as COMPLETED? Completed registrations cannot be reopened.`
              : `Mark ${confirmTransition.reg.volunteerName ?? "this volunteer"} as NO_SHOW? This terminal status cannot be reverted to APPROVED.`
          }
          actionLabel={
            confirmTransition.next === "COMPLETED"
              ? "Mark Completed"
              : "Mark No Show"
          }
          tone={confirmTransition.next === "COMPLETED" ? "forest" : "warning"}
          showNotes={false}
          isSubmitting={transitioning}
          error={transitionError}
          onConfirm={() => void handleConfirmTransition()}
          onClose={() => {
            if (!transitioning) {
              setConfirmTransition(null);
              setTransitionError(null);
            }
          }}
        />
      )}
    </div>
  );
}
