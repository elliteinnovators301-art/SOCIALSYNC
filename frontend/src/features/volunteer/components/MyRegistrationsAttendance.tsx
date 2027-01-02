"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Pagination } from "@/components/public/UiStates";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate } from "@/lib/format";
import { volunteerApi } from "../services/volunteer.api";
import type {
  RegistrationStatus,
  VolunteerAttendanceDto,
  VolunteerRegistrationDto,
} from "../types/volunteer.types";
import { formatDateTimeShort } from "../validators/volunteer.validators";

type ActiveTab = "registrations" | "attendance";

const STATUS_FILTER_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "APPROVED", label: "Approved" },
  { value: "PENDING", label: "Pending" },
  { value: "COMPLETED", label: "Completed" },
  { value: "WITHDRAWN", label: "Withdrawn" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "NO_SHOW", label: "No Show" },
];

export function MyRegistrationsAttendance() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("registrations");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const [registrations, setRegistrations] = useState<VolunteerRegistrationDto[]>([]);
  const [regPage, setRegPage] = useState(1);
  const [regTotalPages, setRegTotalPages] = useState(1);
  const [regTotal, setRegTotal] = useState(0);

  const [attendance, setAttendance] = useState<VolunteerAttendanceDto[]>([]);
  const [attPage, setAttPage] = useState(1);
  const [attTotalPages, setAttTotalPages] = useState(1);
  const [attTotal, setAttTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [withdrawTarget, setWithdrawTarget] =
    useState<VolunteerRegistrationDto | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [regRes, attRes] = await Promise.all([
        volunteerApi.listMyRegistrations({
          page: regPage,
          limit: 10,
          sortBy: "applicationDate",
          sortOrder: "desc",
        }),
        volunteerApi.listMyAttendance({
          page: attPage,
          limit: 10,
          sortBy: "verifiedAt",
          sortOrder: "desc",
        }),
      ]);

      if (regRes.data) {
        setRegistrations(regRes.data.items);
        setRegTotalPages(Math.max(1, regRes.data.pagination.totalPages));
        setRegTotal(regRes.data.pagination.total);
      }
      if (attRes.data) {
        setAttendance(attRes.data.items);
        setAttTotalPages(Math.max(1, attRes.data.pagination.totalPages));
        setAttTotal(attRes.data.pagination.total);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [regPage, attPage]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredRegistrations = useMemo(() => {
    if (statusFilter === "ALL") return registrations;
    return registrations.filter(
      (r) => r.status === (statusFilter as RegistrationStatus)
    );
  }, [registrations, statusFilter]);

  const pageHoursTotal = useMemo(
    () =>
      attendance.reduce(
        (sum, rec) =>
          rec.status === "PRESENT" || rec.status === "LATE"
            ? sum + (rec.hoursLogged || 0)
            : sum,
        0
      ),
    [attendance]
  );

  async function handleConfirmWithdraw(reason: string) {
    if (!withdrawTarget || withdrawing) return;
    setWithdrawing(true);
    setWithdrawError(null);
    setFeedback(null);
    try {
      const res = await volunteerApi.withdrawRegistration(
        withdrawTarget._id,
        reason
      );
      if (res.data?.registration) {
        setRegistrations((prev) =>
          prev.map((item) =>
            item._id === withdrawTarget._id
              ? { ...item, ...res.data!.registration }
              : item
          )
        );
      }
      setFeedback(
        "Your registration has been withdrawn and the shift slot has been released."
      );
      setWithdrawTarget(null);
    } catch (err) {
      setWithdrawError(mapErrorToUserMessage(err));
    } finally {
      setWithdrawing(false);
    }
  }

  const registrationColumns: DataTableColumn<VolunteerRegistrationDto>[] = [
    {
      key: "ids",
      header: "Opportunity / Shift",
      render: (item) => (
        <div className="space-y-0.5">
          <Link
            href={`/volunteer/opportunities/${item.opportunityId}`}
            className="font-semibold text-forest-700 hover:underline"
          >
            {item.opportunityTitle ?? "Opportunity unavailable"}
          </Link>
          <p className="text-xs text-ink-500">
            {item.shiftTitle ?? "Shift unavailable"}
          </p>
        </div>
      ),
    },
    {
      key: "applied",
      header: "Applied On",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(item.applicationDate)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (item) => <StatusBadge status={item.status} />,
    },
    {
      key: "notes",
      header: "Details",
      render: (item) =>
        item.cancelReason ? (
          <span className="text-xs text-ink-500 line-clamp-2">
            Reason: {item.cancelReason}
          </span>
        ) : item.approvedAt ? (
          <span className="text-xs text-ink-500">
            Approved {formatShortDate(item.approvedAt)}
          </span>
        ) : (
          <span className="text-xs text-ink-400">—</span>
        ),
    },
  ];

  const attendanceColumns: DataTableColumn<VolunteerAttendanceDto>[] = [
    {
      key: "shift",
      header: "Shift",
      render: (item) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold text-ink-900">
            {item.shiftTitle ?? "Shift unavailable"}
          </p>
          {item.opportunityTitle && (
            <p className="text-ink-500">{item.opportunityTitle}</p>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Attendance",
      render: (item) => <StatusBadge status={item.status} />,
    },
    {
      key: "hours",
      header: "Hours Logged",
      render: (item) => (
        <span className="font-bold text-ink-900">{item.hoursLogged}h</span>
      ),
    },
    {
      key: "window",
      header: "Check-in / Out",
      render: (item) => (
        <div className="space-y-0.5 text-xs text-ink-600">
          <p>In: {formatDateTimeShort(item.checkInTime)}</p>
          <p>Out: {formatDateTimeShort(item.checkOutTime)}</p>
        </div>
      ),
    },
    {
      key: "verified",
      header: "Verified On",
      render: (item) => (
        <div className="space-y-0.5 text-xs text-ink-600">
          <p>{formatShortDate(item.verifiedAt)}</p>
          {item.notes && (
            <p className="text-ink-500 line-clamp-1">{item.notes}</p>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-forest-600"
            aria-hidden="true"
          />
          <span>{feedback}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <FilterTabs<ActiveTab>
          ariaLabel="Registrations and attendance tabs"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              value: "registrations",
              label: "My Registrations",
              count: regTotal,
            },
            {
              value: "attendance",
              label: "Attendance History",
              count: attTotal,
            },
          ]}
        />

        <div className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs text-ink-600">
          <Clock className="h-4 w-4 text-forest-700" aria-hidden="true" />
          <span>
            Verified hours (this page):{" "}
            <strong className="text-ink-900">{pageHoursTotal}h</strong>
          </span>
        </div>
      </div>

      {activeTab === "registrations" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const selected = statusFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    selected
                      ? "border-forest-200 bg-forest-50 text-forest-700"
                      : "border-surface-line bg-white text-ink-600 hover:bg-surface-soft"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <DataTable
            caption="My volunteer shift registrations"
            columns={registrationColumns}
            data={filteredRegistrations}
            keyExtractor={(item) => item._id}
            loading={loading}
            error={error}
            onRetry={() => void loadData()}
            emptyTitle="No registrations found"
            emptyDescription={
              statusFilter === "ALL"
                ? "You have not registered for any volunteer shifts yet."
                : "No registrations match the selected status filter."
            }
            emptyAction={
              statusFilter === "ALL" ? (
                <Link
                  href="/volunteer/opportunities"
                  className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
                >
                  Browse Opportunities
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setStatusFilter("ALL")}
                  className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
                >
                  Show All
                </button>
              )
            }
            renderActions={(item) =>
              item.status === "APPROVED" || item.status === "PENDING" ? (
                <button
                  type="button"
                  onClick={() => {
                    setWithdrawError(null);
                    setWithdrawTarget(item);
                  }}
                  className="inline-flex items-center rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                >
                  Withdraw
                </button>
              ) : (
                <Link
                  href={`/volunteer/opportunities/${item.opportunityId}`}
                  className="inline-flex items-center rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:border-forest-600"
                >
                  View
                </Link>
              )
            }
          />

          {regTotalPages > 1 && (
            <Pagination
              page={regPage}
              totalPages={regTotalPages}
              onPageChange={setRegPage}
            />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <DataTable
            caption="My verified volunteer attendance history"
            columns={attendanceColumns}
            data={attendance}
            keyExtractor={(item) => item._id}
            loading={loading}
            error={error}
            onRetry={() => void loadData()}
            emptyTitle="No attendance records yet"
            emptyDescription="Once an NGO coordinator verifies your attendance for a completed shift, it will appear here along with your logged hours."
          />

          {attTotalPages > 1 && (
            <Pagination
              page={attPage}
              totalPages={attTotalPages}
              onPageChange={setAttPage}
            />
          )}
        </div>
      )}

      {withdrawTarget && (
        <ConfirmDecisionModal
          open={Boolean(withdrawTarget)}
          title="Withdraw Shift Registration"
          description="Are you sure you want to withdraw from this shift? Your reserved slot will be released immediately for other volunteers."
          actionLabel="Withdraw Registration"
          cancelLabel="Keep Registration"
          tone="danger"
          showNotes
          requireNotes={false}
          maxNotesLength={500}
          notesLabel="Reason for withdrawing"
          notesPlaceholder="Optional note for the NGO coordinator…"
          isSubmitting={withdrawing}
          error={withdrawError}
          onConfirm={(notes) => void handleConfirmWithdraw(notes)}
          onClose={() => {
            if (!withdrawing) {
              setWithdrawTarget(null);
              setWithdrawError(null);
            }
          }}
        />
      )}
    </div>
  );
}
