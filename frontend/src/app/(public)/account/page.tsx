"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BadgeCheck,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Lock,
  LogOut,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { AuthGuard } from "@/features/auth/components/AuthGuard";
import { ChangePasswordForm } from "@/features/auth/components/ChangePasswordForm";
import { ProfileEditForm } from "@/features/auth/components/ProfileEditForm";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { MyConsentsSection } from "@/features/consents/components/MyConsentsSection";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { publicApi } from "@/lib/api/public.api";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import type { SafeMembershipDto } from "@/types/public.types";

function AccountSessionContent() {
  const { user, logout, logoutAll, refreshSession } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "warning";
    message: string;
  } | null>(null);

  const [memberships, setMemberships] = useState<SafeMembershipDto[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState(true);
  const [membershipsError, setMembershipsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setMembershipsLoading(true);
    setMembershipsError(null);
    publicApi
      .listMyMemberships()
      .then((res) => {
        if (active) setMemberships(res.data?.memberships ?? []);
      })
      .catch((err) => {
        if (active) setMembershipsError(mapErrorToUserMessage(err));
      })
      .finally(() => {
        if (active) setMembershipsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout() {
    setBusy(true);
    setFeedback(null);
    const result = await logout();
    setBusy(false);
    if (result.serverRevoked) {
      router.replace("/login");
    } else {
      setFeedback({
        kind: "warning",
        message:
          result.errorMessage ||
          "Signed out locally, but server revocation could not be confirmed.",
      });
    }
  }

  async function handleLogoutAll() {
    setBusy(true);
    setFeedback(null);
    const result = await logoutAll();
    setBusy(false);
    if (result.serverRevoked) {
      router.replace("/login");
    } else {
      setFeedback({
        kind: "warning",
        message:
          result.errorMessage ||
          "Could not revoke all sessions on the server. Please try again.",
      });
    }
  }

  async function handleManualRefresh() {
    setBusy(true);
    setFeedback(null);
    const ok = await refreshSession();
    setBusy(false);
    if (ok) {
      setFeedback({
        kind: "success",
        message: "Your session token was rotated successfully.",
      });
    } else {
      router.replace("/login");
    }
  }

  if (!user) return null;

  const initials = user.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="flex min-h-screen flex-col bg-surface-soft text-ink-900">
      <PublicNavbar />

      <main className="flex-1 container-page py-10 lg:py-14">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Profile Overview Header */}
          <section className="rounded-3xl border border-surface-line bg-white p-6 sm:p-8 space-y-5">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-forest-600 text-xl font-bold text-white">
                  {initials || "SS"}
                </div>
                <div className="space-y-1">
                  <h1 className="text-2xl font-bold tracking-tight text-ink-900">
                    {user.fullName}
                  </h1>
                  <p className="text-sm text-ink-500">{user.email}</p>
                  {(user.phone || user.location?.city || user.location?.state || user.location?.country) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
                      {user.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                          <span>{user.phone}</span>
                        </span>
                      )}
                      {(user.location?.city || user.location?.state || user.location?.country) && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
                          <span>
                            {[user.location?.city, user.location?.state, user.location?.country]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {user.emailVerified ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-xs font-semibold text-forest-700">
                        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Email Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Pending Verification
                      </span>
                    )}
                    <span className="rounded-full border border-surface-line bg-surface-soft px-2.5 py-0.5 text-xs font-semibold text-ink-700">
                      Global role: {humanizeLabel(user.role)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-xs font-semibold text-forest-700">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Active Session
                </span>
                <Link
                  href="/notifications"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-800 transition hover:border-forest-600 hover:text-forest-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Notifications</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setEditingProfile((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-800 transition hover:border-forest-600 hover:text-forest-700"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{editingProfile ? "Close Editor" : "Edit Profile"}</span>
                </button>
              </div>
            </div>

            {editingProfile && (
              <ProfileEditForm
                user={user}
                onUpdated={() => {
                  setFeedback({
                    kind: "success",
                    message: "Your profile has been updated.",
                  });
                  setEditingProfile(false);
                }}
                onCancel={() => setEditingProfile(false)}
              />
            )}
          </section>

          {feedback && (
            <div
              role={feedback.kind === "warning" ? "alert" : "status"}
              className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
                feedback.kind === "warning"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-forest-200 bg-forest-50 text-forest-900"
              }`}
            >
              {feedback.kind === "warning" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" aria-hidden="true" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Real NGO Memberships */}
            <section className="lg:col-span-7 rounded-3xl border border-surface-line bg-white p-6 sm:p-7 space-y-5">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-forest-700" aria-hidden="true" />
                <h2 className="text-lg font-bold text-ink-900">
                  Your NGO Memberships
                </h2>
              </div>

              {membershipsLoading ? (
                <div className="space-y-2.5" aria-busy="true">
                  <div className="h-16 animate-pulse rounded-xl bg-surface-soft" />
                  <div className="h-16 animate-pulse rounded-xl bg-surface-soft" />
                </div>
              ) : membershipsError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
                >
                  Could not load NGO memberships: {membershipsError}
                </div>
              ) : memberships.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-surface-line bg-surface-soft p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink-900">
                    No NGO memberships yet
                  </p>
                  <p className="text-xs leading-relaxed text-ink-500">
                    Your global account role does not automatically grant access
                    to private NGO workspaces. Join via an NGO invitation or
                    explore public campaigns.
                  </p>
                  <Link
                    href="/campaigns"
                    className="mt-2 inline-flex rounded-xl border border-surface-line bg-white px-4 py-2 text-xs font-semibold text-forest-700 hover:bg-forest-50"
                  >
                    Explore Public Campaigns
                  </Link>
                </div>
              ) : (
                <ul className="space-y-3">
                  {memberships.map((m) => (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-line bg-surface-soft p-4"
                    >
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-ink-900">
                          {humanizeLabel(m.role)}
                        </p>
                        <p className="text-xs text-ink-500">
                          NGO ID: <code className="text-[11px]">{m.ngoProfileId}</code>{" "}
                          · Joined {formatShortDate(m.joinedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            m.status === "ACTIVE"
                              ? "bg-forest-50 text-forest-700 border border-forest-200"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                          }`}
                        >
                          {humanizeLabel(m.status)}
                        </span>
                        <Link
                          href={`/ngos/${m.ngoProfileId}`}
                          className="rounded-lg border border-surface-line bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:border-forest-600"
                        >
                          View
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <p className="text-[11px] text-ink-400">
                NGO workspace permissions are derived exclusively from active
                server-verified memberships — never from your global account role.
              </p>
            </section>

            {/* Security & Session Controls */}
            <section className="lg:col-span-5 rounded-3xl border border-surface-line bg-white p-6 sm:p-7 space-y-5">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-tealbrand-700" aria-hidden="true" />
                <h2 className="text-lg font-bold text-ink-900">
                  Security &amp; Session
                </h2>
              </div>

              <dl className="divide-y divide-surface-line rounded-2xl border border-surface-line bg-surface-soft px-4 text-xs">
                <div className="flex items-center justify-between py-3">
                  <dt className="text-ink-500">Access token storage</dt>
                  <dd className="font-semibold text-ink-900">Memory only</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-ink-500">Refresh session</dt>
                  <dd className="font-semibold text-ink-900">HttpOnly rotating</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-ink-500">CSRF protection</dt>
                  <dd className="font-semibold text-ink-900">Session-bound HMAC</dd>
                </div>
              </dl>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleManualRefresh}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft disabled:opacity-60"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Rotate session</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLogout}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:opacity-60"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLogoutAll}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
                >
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  <span>Sign out of all devices</span>
                </button>
              </div>

              <ChangePasswordForm />
            </section>
          </div>

          <MyConsentsSection />
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}

export default function AccountPage() {
  return (
    <AuthGuard>
      <AccountSessionContent />
    </AuthGuard>
  );
}
