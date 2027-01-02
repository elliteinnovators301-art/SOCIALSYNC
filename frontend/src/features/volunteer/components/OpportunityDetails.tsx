"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Globe,
  MapPin,
  Sparkles,
  Users,
} from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ProgressBar } from "@/components/public/ProgressAndBadge";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import { volunteerApi } from "../services/volunteer.api";
import type {
  VolunteerOpportunityDto,
  VolunteerProfileDto,
  VolunteerRegistrationDto,
  VolunteerShiftDto,
} from "../types/volunteer.types";
import {
  computeRuleBasedMatch,
  formatShiftTimeRange,
  getRemainingSeats,
} from "../validators/volunteer.validators";

export interface OpportunityDetailsProps {
  opportunityId: string;
}

export function OpportunityDetails({ opportunityId }: OpportunityDetailsProps) {
  const [opportunity, setOpportunity] = useState<VolunteerOpportunityDto | null>(null);
  const [shifts, setShifts] = useState<VolunteerShiftDto[]>([]);
  const [profile, setProfile] = useState<VolunteerProfileDto | null>(null);
  const [myRegistrations, setMyRegistrations] = useState<VolunteerRegistrationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedShift, setSelectedShift] = useState<VolunteerShiftDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [successTone, setSuccessTone] = useState<"APPROVED" | "PENDING">("APPROVED");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detailRes, profileRes, regsRes] = await Promise.allSettled([
        volunteerApi.getOpportunity(opportunityId),
        volunteerApi.getMyProfile(),
        volunteerApi.listMyRegistrations({ page: 1, limit: 100 }),
      ]);

      if (detailRes.status === "rejected") {
        setError(mapErrorToUserMessage(detailRes.reason));
        return;
      }

      if (detailRes.value.data) {
        setOpportunity(detailRes.value.data.opportunity);
        setShifts(detailRes.value.data.shifts ?? []);
      }

      if (profileRes.status === "fulfilled" && profileRes.value.data?.profile) {
        setProfile(profileRes.value.data.profile);
      } else if (
        profileRes.status === "rejected" &&
        profileRes.reason instanceof ApiClientError &&
        profileRes.reason.statusCode === 404
      ) {
        setProfile(null);
      }

      if (regsRes.status === "fulfilled" && regsRes.value.data) {
        setMyRegistrations(regsRes.value.data.items);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [opportunityId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeRegByShiftId = useMemo(() => {
    const map = new Map<string, VolunteerRegistrationDto>();
    for (const reg of myRegistrations) {
      if (reg.status === "PENDING" || reg.status === "APPROVED") {
        map.set(reg.shiftId, reg);
      }
    }
    return map;
  }, [myRegistrations]);

  const match = useMemo(
    () => (opportunity ? computeRuleBasedMatch(profile, opportunity) : null),
    [profile, opportunity]
  );

  async function handleConfirmRegistration() {
    if (!selectedShift || !opportunity || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    setSuccessMessage(null);
    try {
      const res = await volunteerApi.registerForShift(
        opportunity._id,
        selectedShift._id
      );
      const created = res.data?.registration;
      if (created) {
        setMyRegistrations((prev) => [created, ...prev]);
        if (created.status === "APPROVED") {
          setShifts((prev) =>
            prev.map((s) =>
              s._id === selectedShift._id
                ? { ...s, confirmedCount: s.confirmedCount + 1 }
                : s
            )
          );
          setSuccessTone("APPROVED");
          setSuccessMessage(
            `You are registered for "${selectedShift.title}". View or manage it anytime under My Registrations.`
          );
        } else {
          setSuccessTone("PENDING");
          setSuccessMessage(
            `Your application for "${selectedShift.title}" is pending NGO approval. Your slot will be confirmed once approved.`
          );
        }
      }
      setSelectedShift(null);
    } catch (err) {
      setSubmitError(mapErrorToUserMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div aria-busy="true" className="space-y-6">
        <div className="h-44 animate-pulse rounded-3xl border border-surface-line bg-white p-6" />
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-44 animate-pulse rounded-2xl border border-surface-line bg-white" />
          <div className="h-44 animate-pulse rounded-2xl border border-surface-line bg-white" />
        </div>
      </div>
    );
  }

  if (error || !opportunity) {
    return (
      <div className="space-y-4">
        <Link
          href="/volunteer/opportunities"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Opportunities</span>
        </Link>
        <ErrorState
          title="Opportunity not available"
          description={error ?? "This volunteer opportunity could not be found or is no longer open."}
          onRetry={() => void loadData()}
        />
      </div>
    );
  }

  const registrationMode = opportunity.registrationMode ?? "INSTANT_CONFIRMATION";
  const requiresApproval = registrationMode === "NGO_APPROVAL_REQUIRED";

  return (
    <div className="space-y-6">
      <Link
        href="/volunteer/opportunities"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Opportunities</span>
      </Link>

      {successMessage && (
        <div
          role="status"
          className={`flex flex-col gap-3 rounded-2xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between ${
            successTone === "PENDING"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-forest-200 bg-forest-50 text-forest-900"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                successTone === "PENDING" ? "text-amber-600" : "text-forest-600"
              }`}
              aria-hidden="true"
            />
            <span>{successMessage}</span>
          </div>
          <Link
            href="/volunteer/registrations"
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-700"
          >
            My Registrations
          </Link>
        </div>
      )}

      {/* Main opportunity overview */}
      <section className="rounded-3xl border border-surface-line bg-white p-6 shadow-card sm:p-8 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={opportunity.status} />
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  requiresApproval
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-forest-200 bg-forest-50 text-forest-700"
                }`}
              >
                {requiresApproval ? "NGO Approval Required" : "Instant Confirmation"}
              </span>
              {opportunity.location.isRemote && (
                <span className="inline-flex items-center gap-1 rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-0.5 text-xs font-semibold text-tealbrand-700">
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Remote Friendly
                </span>
              )}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              {opportunity.title}
            </h2>
          </div>

          {match && (
            <div className="rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-right">
              <p className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-tealbrand-700">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Rule-Based Match
              </p>
              <p className="text-2xl font-bold text-ink-900">{match.score}%</p>
            </div>
          )}
        </div>

        <p className="text-sm leading-relaxed text-ink-700 whitespace-pre-line">
          {opportunity.description}
        </p>

        <p
          className={`rounded-xl border px-4 py-2.5 text-xs leading-relaxed ${
            requiresApproval
              ? "border-amber-200 bg-amber-50/70 text-amber-900"
              : "border-forest-200 bg-forest-50/70 text-forest-900"
          }`}
        >
          {requiresApproval
            ? "NGO approval is required for this opportunity. Submitting an application does not reserve a shift slot until an NGO administrator approves it."
            : "Instant confirmation is enabled for this opportunity. Your shift slot is reserved immediately upon registration."}
        </p>

        <div className="grid gap-4 rounded-2xl border border-surface-line bg-surface-soft p-4 sm:grid-cols-3 text-sm">
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Location
              </p>
              <p className="font-medium text-ink-900">
                {opportunity.location.city}, {opportunity.location.state},{" "}
                {opportunity.location.country}
              </p>
              {opportunity.location.venue && (
                <p className="text-xs text-ink-500">{opportunity.location.venue}</p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Users className="mt-0.5 h-4 w-4 shrink-0 text-tealbrand-700" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Volunteers Needed
              </p>
              <p className="font-medium text-ink-900">
                {opportunity.requiredVolunteers} role
                {opportunity.requiredVolunteers === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Scheduled Shifts
              </p>
              <p className="font-medium text-ink-900">
                {shifts.length} available
              </p>
            </div>
          </div>
        </div>

        {/* Required skills & explainable match reasons */}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500">
              Required Skills
            </h3>
            {opportunity.requiredSkills.length === 0 ? (
              <p className="text-sm text-ink-500">
                No specific skills required — everyone is welcome to apply.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {opportunity.requiredSkills.map((skill) => {
                  const matched = match?.matchedSkills.includes(
                    skill.trim().toLowerCase()
                  );
                  return (
                    <span
                      key={skill}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${
                        matched
                          ? "border-forest-200 bg-forest-50 text-forest-700"
                          : "border-surface-line bg-surface-soft text-ink-700"
                      }`}
                    >
                      {matched && (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {humanizeLabel(skill)}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {match ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                Why This Matches You
              </h3>
              <ul className="space-y-1.5 text-xs text-ink-600">
                {match.reasons.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tealbrand-700"
                      aria-hidden="true"
                    />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-surface-line bg-surface-soft p-4 text-xs text-ink-600">
              <p className="font-semibold text-ink-900">Want a match score?</p>
              <p className="mt-1">
                Complete your{" "}
                <Link
                  href="/volunteer/profile"
                  className="font-semibold text-forest-700 underline"
                >
                  Skills &amp; Availability profile
                </Link>{" "}
                to see an explainable rule-based score for this role.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Shifts selection */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-xl font-bold text-ink-900">Select a Shift</h3>
            <p className="text-sm text-ink-500">
              Shift capacity is enforced atomically on the server to prevent overbooking.
            </p>
          </div>
        </div>

        {shifts.length === 0 ? (
          <EmptyState
            title="No scheduled shifts yet"
            description="The NGO coordinator has not opened shifts for this opportunity yet. Please check back later."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {shifts.map((shift) => {
              const { dateLabel, timeLabel, durationHours } = formatShiftTimeRange(
                shift.startTime,
                shift.endTime
              );
              const remaining = getRemainingSeats(
                shift.maxCapacity,
                shift.confirmedCount
              );
              const isFull = remaining === 0;
              const fillPercent =
                shift.maxCapacity > 0
                  ? Math.min(
                      100,
                      Math.round((shift.confirmedCount / shift.maxCapacity) * 100)
                    )
                  : 100;
              const existingReg = activeRegByShiftId.get(shift._id);

              return (
                <article
                  key={shift._id}
                  className="flex flex-col rounded-2xl border border-surface-line bg-white p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h4 className="text-base font-bold text-ink-900">
                        {shift.title}
                      </h4>
                      <p className="inline-flex items-center gap-1.5 text-xs text-ink-600">
                        <Calendar className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                        <span>{dateLabel}</span>
                      </p>
                    </div>
                    {existingReg ? (
                      <StatusBadge
                        status={existingReg.status}
                        label={
                          existingReg.status === "PENDING"
                            ? "Pending Approval"
                            : "Registered"
                        }
                      />
                    ) : isFull ? (
                      <StatusBadge status="CANCELLED" label="Full Capacity" />
                    ) : (
                      <StatusBadge status="OPEN" label={`${remaining} left`} />
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs text-ink-600">
                    <p className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                      <span>
                        {timeLabel} ({durationHours}h)
                      </span>
                    </p>
                    <p className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                      <span>{shift.location}</span>
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-500">
                        Capacity: <strong>{shift.confirmedCount}</strong> /{" "}
                        {shift.maxCapacity} confirmed
                      </span>
                      <span className="font-semibold text-ink-700">
                        {fillPercent}%
                      </span>
                    </div>
                    <ProgressBar
                      percent={fillPercent}
                      label={`${shift.title} volunteer capacity: ${shift.confirmedCount} of ${shift.maxCapacity} confirmed`}
                      tone={isFull ? "coral" : "forest"}
                    />
                  </div>

                  <div className="mt-auto pt-1">
                    {existingReg ? (
                      <Link
                        href="/volunteer/registrations"
                        className="inline-flex w-full items-center justify-center rounded-xl border border-forest-200 bg-forest-50 px-4 py-2.5 text-sm font-semibold text-forest-700 transition hover:bg-forest-100"
                      >
                        Manage My Registration
                      </Link>
                    ) : isFull ? (
                      <button
                        type="button"
                        disabled
                        className="inline-flex w-full cursor-not-allowed items-center justify-center rounded-xl border border-surface-line bg-surface-soft px-4 py-2.5 text-sm font-semibold text-ink-400"
                      >
                        Shift Full — No Slots Remaining
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSubmitError(null);
                          setSelectedShift(shift);
                        }}
                        className="inline-flex w-full items-center justify-center rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
                      >
                        {requiresApproval ? "Apply for Shift" : "Register for Shift"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {selectedShift && (
        <ConfirmDecisionModal
          open={Boolean(selectedShift)}
          title={
            requiresApproval
              ? "Confirm Shift Application"
              : "Confirm Shift Registration"
          }
          description={
            requiresApproval
              ? `Submit a volunteer application for "${selectedShift.title}" at ${selectedShift.location}? Your slot will be confirmed once the NGO approves your application.`
              : `Reserve a volunteer slot for "${selectedShift.title}" at ${selectedShift.location}? You can withdraw later from My Registrations if your plans change.`
          }
          actionLabel={
            requiresApproval ? "Submit Application" : "Confirm Registration"
          }
          cancelLabel="Keep Browsing"
          tone="forest"
          showNotes={false}
          isSubmitting={submitting}
          error={submitError}
          onConfirm={() => void handleConfirmRegistration()}
          onClose={() => {
            if (!submitting) {
              setSelectedShift(null);
              setSubmitError(null);
            }
          }}
        />
      )}

      {/* Helpful note on capacity enforcement */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-surface-line bg-white px-4 py-3 text-xs text-ink-500">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-tealbrand-700" aria-hidden="true" />
        <span>
          Duplicate active registrations for the same shift are blocked
          automatically. If a shift fills up right as you confirm, you will
          receive a clear notice and can select another available shift.
        </span>
      </div>
    </div>
  );
}
