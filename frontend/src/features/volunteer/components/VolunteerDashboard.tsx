"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Compass,
  Globe,
  MapPin,
  Sparkles,
  UserCheck,
  UserCog,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ImpactStatCard } from "@/components/public/ImpactStatCard";
import { SectionHeading } from "@/components/public/SectionHeading";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import { volunteerApi } from "../services/volunteer.api";
import type {
  VolunteerAttendanceDto,
  VolunteerOpportunityDto,
  VolunteerProfileDto,
  VolunteerRegistrationDto,
} from "../types/volunteer.types";
import { computeRuleBasedMatch } from "../validators/volunteer.validators";

export function VolunteerDashboard() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<VolunteerProfileDto | null>(null);
  const [registrations, setRegistrations] = useState<VolunteerRegistrationDto[]>([]);
  const [registrationsTotal, setRegistrationsTotal] = useState(0);
  const [attendance, setAttendance] = useState<VolunteerAttendanceDto[]>([]);
  const [attendanceTotal, setAttendanceTotal] = useState(0);
  const [opportunities, setOpportunities] = useState<VolunteerOpportunityDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRes, regsRes, attRes, oppsRes] = await Promise.allSettled([
        volunteerApi.getMyProfile(),
        volunteerApi.listMyRegistrations({
          page: 1,
          limit: 5,
          sortBy: "applicationDate",
          sortOrder: "desc",
        }),
        volunteerApi.listMyAttendance({
          page: 1,
          limit: 20,
          sortBy: "verifiedAt",
          sortOrder: "desc",
        }),
        volunteerApi.listOpportunities({
          page: 1,
          limit: 3,
          sortBy: "createdAt",
          sortOrder: "desc",
        }),
      ]);

      if (regsRes.status === "rejected" && oppsRes.status === "rejected") {
        setError(mapErrorToUserMessage(regsRes.reason));
        return;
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
        setRegistrations(regsRes.value.data.items);
        setRegistrationsTotal(regsRes.value.data.pagination.total);
      }

      if (attRes.status === "fulfilled" && attRes.value.data) {
        setAttendance(attRes.value.data.items);
        setAttendanceTotal(attRes.value.data.pagination.total);
      }

      if (oppsRes.status === "fulfilled" && oppsRes.value.data) {
        setOpportunities(oppsRes.value.data.items);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const activeRegistrationsCount = useMemo(
    () =>
      registrations.filter(
        (r) => r.status === "APPROVED" || r.status === "PENDING"
      ).length,
    [registrations]
  );

  const verifiedHours = useMemo(() => {
    if (profile && typeof profile.totalVerifiedHours === "number") {
      return profile.totalVerifiedHours;
    }
    return attendance.reduce(
      (sum, rec) =>
        rec.status === "PRESENT" || rec.status === "LATE"
          ? sum + (rec.hoursLogged || 0)
          : sum,
      0
    );
  }, [profile, attendance]);

  const oppMap = useMemo(
    () => new Map(opportunities.map((o) => [o._id, o])),
    [opportunities]
  );

  const regColumns: DataTableColumn<VolunteerRegistrationDto>[] = [
    {
      key: "opportunity",
      header: "Opportunity",
      render: (item) => {
        const opp = oppMap.get(item.opportunityId);
        return (
          <div className="min-w-0">
            <p className="font-semibold text-ink-900 line-clamp-1">
              {opp?.title ?? `Opportunity #${item.opportunityId.slice(-6)}`}
            </p>
            <p className="text-xs text-ink-500">
              Shift ID: <code className="text-[11px]">{item.shiftId.slice(-8)}</code>
            </p>
          </div>
        );
      },
    },
    {
      key: "applied",
      header: "Registered On",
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
  ];

  const firstName = user?.fullName.split(" ")[0] ?? "Volunteer";
  const isProfileComplete = Boolean(profile?.isProfileComplete);

  return (
    <div className="space-y-8">
      {/* Welcome hero */}
      <section className="rounded-3xl border border-surface-line bg-white p-6 shadow-card sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              Volunteer Hub
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              Welcome back, {firstName}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-500">
              Discover verified field and remote opportunities, reserve shift
              slots with real-time capacity tracking, and keep a verified log of
              your community impact hours.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/volunteer/opportunities"
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Browse Opportunities</span>
            </Link>
            <Link
              href="/volunteer/profile"
              className="inline-flex items-center gap-2 rounded-xl border border-surface-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft"
            >
              <UserCog className="h-4 w-4" aria-hidden="true" />
              <span>Edit Profile</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Incomplete profile prompt */}
      {!loading && !isProfileComplete && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-amber-950">
                Complete your Skills &amp; Availability profile
              </p>
              <p className="text-xs leading-relaxed text-amber-900">
                Add at least one skill and your preferred city to unlock
                explainable rule-based opportunity matching scores.
              </p>
            </div>
          </div>
          <Link
            href="/volunteer/profile"
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-700"
          >
            Complete Profile
          </Link>
        </div>
      )}

      {error ? (
        <ErrorState
          title="Unable to load volunteer dashboard"
          description={error}
          onRetry={() => void loadDashboard()}
        />
      ) : (
        <>
          {/* KPI Stats */}
          <section
            aria-label="Volunteer summary metrics"
            className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <ImpactStatCard
              label="Verified Hours"
              value={loading ? "—" : `${verifiedHours}h`}
              hint="Confirmed by NGO coordinators"
              icon={<Clock className="h-5 w-5" aria-hidden="true" />}
              tone="forest"
            />
            <ImpactStatCard
              label="Active Shifts"
              value={loading ? "—" : String(activeRegistrationsCount)}
              hint={`${registrationsTotal} total registration${registrationsTotal === 1 ? "" : "s"}`}
              icon={<CalendarCheck2 className="h-5 w-5" aria-hidden="true" />}
              tone="teal"
            />
            <ImpactStatCard
              label="Attendance Logs"
              value={loading ? "—" : String(attendanceTotal)}
              hint="Recorded check-ins & verifications"
              icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              tone="forest"
            />
            <ImpactStatCard
              label="Profile Status"
              value={loading ? "—" : isProfileComplete ? "Complete" : "Incomplete"}
              hint={
                profile?.skills.length
                  ? `${profile.skills.length} skill${profile.skills.length === 1 ? "" : "s"} listed`
                  : "Add skills & availability"
              }
              icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
              tone={isProfileComplete ? "forest" : "coral"}
            />
          </section>

          {/* Recent Registrations */}
          <section className="space-y-4">
            <SectionHeading
              eyebrow="Schedule"
              title="Recent Shift Registrations"
              action={
                <Link
                  href="/volunteer/registrations"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
                >
                  <span>View registrations &amp; attendance</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />
            <DataTable
              caption="Recent volunteer shift registrations"
              columns={regColumns}
              data={registrations}
              keyExtractor={(item) => item._id}
              loading={loading}
              loadingRows={4}
              emptyTitle="No shift registrations yet"
              emptyDescription="Browse open volunteer opportunities to pick a shift that fits your skills and weekly schedule."
              emptyAction={
                <Link
                  href="/volunteer/opportunities"
                  className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
                >
                  Explore Opportunities
                </Link>
              }
              renderActions={(item) => (
                <Link
                  href={`/volunteer/opportunities/${item.opportunityId}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-forest-700 transition hover:border-forest-600 hover:bg-forest-50"
                >
                  <span>View opportunity</span>
                </Link>
              )}
            />
          </section>
        </>
      )}

      {/* Open Opportunities Preview */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Rule-Based Discovery"
          title="Open Volunteer Opportunities"
          action={
            <Link
              href="/volunteer/opportunities"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
            >
              <span>All opportunities</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        />

        {opportunities.length === 0 ? (
          <EmptyState
            title="No open opportunities right now"
            description="New verified NGO volunteer opportunities will appear here once published."
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            {opportunities.map((opp) => {
              const match = computeRuleBasedMatch(profile, opp);
              return (
                <article
                  key={opp._id}
                  className="flex flex-col rounded-2xl border border-surface-line bg-white p-5 space-y-3.5 transition hover:border-forest-200 hover:shadow-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-ink-900 line-clamp-2">
                      {opp.title}
                    </h3>
                    {match && (
                      <span
                        title="Explainable rule-based match score (0–100)"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-0.5 text-xs font-bold text-tealbrand-700"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        {match.score}%
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-relaxed text-ink-500 line-clamp-2">
                    {opp.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-600">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                      {opp.location.city}, {opp.location.state}
                    </span>
                    {opp.location.isRemote && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2 py-0.5 text-[11px] font-semibold text-tealbrand-700">
                        <Globe className="h-3 w-3" aria-hidden="true" />
                        Remote
                      </span>
                    )}
                  </div>

                  {opp.requiredSkills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {opp.requiredSkills.slice(0, 3).map((skill) => (
                        <span
                          key={skill}
                          className="rounded-lg border border-surface-line bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-700"
                        >
                          {humanizeLabel(skill)}
                        </span>
                      ))}
                      {opp.requiredSkills.length > 3 && (
                        <span className="rounded-lg px-1.5 py-0.5 text-[11px] text-ink-400">
                          +{opp.requiredSkills.length - 3} more
                        </span>
                      )}
                    </div>
                  )}

                  <Link
                    href={`/volunteer/opportunities/${opp._id}`}
                    className="mt-auto inline-flex w-full items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-700"
                  >
                    View Shifts &amp; Apply
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
