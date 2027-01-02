"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  X,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import type { UserRole } from "@/features/auth/types/auth.types";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import { moderatorApi } from "../services/moderator.api";
import { classifyModerationError } from "../services/moderator.errors";
import type {
  AccountStatus,
  AdminUserDto,
  ManageableAccountStatus,
} from "../types/moderator.types";

const ALL_ROLES: readonly UserRole[] = [
  "PLATFORM_ADMIN",
  "MODERATOR",
  "NGO_ADMIN",
  "DONOR",
  "VOLUNTEER",
];

const ALL_STATUSES: readonly AccountStatus[] = [
  "ACTIVE",
  "PENDING_VERIFICATION",
  "SUSPENDED",
  "DEACTIVATED",
];

const MANAGEABLE_STATUSES: readonly ManageableAccountStatus[] = [
  "ACTIVE",
  "SUSPENDED",
  "DEACTIVATED",
];

type UserSortBy = "createdAt" | "email" | "fullName";

const PAGE_SIZE = 20;

function canManageUserStatus(
  actor: { id: string; role: UserRole } | null,
  target: AdminUserDto
): boolean {
  if (!actor) return false;
  if (actor.id === target.id) return false;
  if (actor.role === "PLATFORM_ADMIN") return true;
  if (actor.role === "MODERATOR") {
    return target.role !== "PLATFORM_ADMIN" && target.role !== "MODERATOR";
  }
  return false;
}

function canManageUserRole(
  actor: { id: string; role: UserRole } | null,
  target: AdminUserDto
): boolean {
  if (!actor) return false;
  return actor.role === "PLATFORM_ADMIN" && actor.id !== target.id;
}

function validateOptionalReason(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length < 3) {
    return "Reason must be at least 3 characters when provided.";
  }
  if (trimmed.length > 500) {
    return "Reason must not exceed 500 characters.";
  }
  return null;
}

export function UserManagement() {
  const { user: currentUser } = useAuth();

  const [roleFilter, setRoleFilter] = useState<"" | UserRole>("");
  const [statusFilter, setStatusFilter] = useState<"" | AccountStatus>("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [sortBy, setSortBy] = useState<UserSortBy>("createdAt");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AdminUserDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Status modal state
  const [statusTarget, setStatusTarget] = useState<AdminUserDto | null>(null);
  const [nextStatus, setNextStatus] =
    useState<ManageableAccountStatus>("SUSPENDED");
  const [statusReason, setStatusReason] = useState("");
  const [statusValidationError, setStatusValidationError] = useState<
    string | null
  >(null);
  const [statusSubmitError, setStatusSubmitError] = useState<string | null>(
    null
  );

  // Role modal state
  const [roleTarget, setRoleTarget] = useState<AdminUserDto | null>(null);
  const [nextRole, setNextRole] = useState<UserRole>("DONOR");
  const [roleReason, setRoleReason] = useState("");
  const [roleValidationError, setRoleValidationError] = useState<string | null>(
    null
  );
  const [roleSubmitError, setRoleSubmitError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const reqIdRef = useRef(0);
  const submitLockRef = useRef(false);

  const statusTitleId = useId();
  const statusDescId = useId();
  const statusWarningId = useId();
  const statusReasonErrorId = useId();

  const roleTitleId = useId();
  const roleDescId = useId();
  const roleWarningId = useId();
  const roleReasonErrorId = useId();

  const statusDialogRef = useRef<HTMLDivElement>(null);
  const statusSelectRef = useRef<HTMLSelectElement>(null);
  const roleDialogRef = useRef<HTMLDivElement>(null);
  const roleSelectRef = useRef<HTMLSelectElement>(null);

  const loadUsers = useCallback(async () => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);
    setError(null);

    try {
      const res = await moderatorApi.listUsers({
        page,
        limit: PAGE_SIZE,
        sortBy,
        sortOrder,
        role: roleFilter || undefined,
        accountStatus: statusFilter || undefined,
        search: appliedSearch || undefined,
      });

      if (reqIdRef.current !== reqId) return;

      if (!res.data) {
        setItems([]);
        setTotal(0);
        setTotalPages(0);
        setHasNextPage(false);
        setHasPrevPage(false);
        setError("Unexpected response format from user directory API.");
        return;
      }

      setItems(res.data.items);
      setTotal(res.data.pagination.total);
      setTotalPages(res.data.pagination.totalPages);
      setHasNextPage(res.data.pagination.hasNextPage);
      setHasPrevPage(res.data.pagination.hasPrevPage);
    } catch (err) {
      if (reqIdRef.current !== reqId) return;
      setError(classifyModerationError(err).message);
      setItems([]);
    } finally {
      if (reqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [page, sortBy, sortOrder, roleFilter, statusFilter, appliedSearch]);

  useEffect(() => {
    void loadUsers();
    return () => {
      reqIdRef.current += 1;
    };
  }, [loadUsers]);

  useEffect(() => {
    if (!statusTarget && !roleTarget) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting && !submitLockRef.current) {
        setStatusTarget(null);
        setRoleTarget(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [statusTarget, roleTarget, submitting]);

  function openStatusModal(target: AdminUserDto) {
    const defaultNext: ManageableAccountStatus =
      target.accountStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setStatusTarget(target);
    setNextStatus(defaultNext);
    setStatusReason("");
    setStatusValidationError(null);
    setStatusSubmitError(null);
    setSuccessMessage(null);
  }

  function openRoleModal(target: AdminUserDto) {
    const fallback: UserRole =
      target.role === "DONOR" ? "VOLUNTEER" : "DONOR";
    setRoleTarget(target);
    setNextRole(fallback);
    setRoleReason("");
    setRoleValidationError(null);
    setRoleSubmitError(null);
    setSuccessMessage(null);
  }

  async function handleStatusSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!statusTarget || submitting || submitLockRef.current) return;

    if (nextStatus === statusTarget.accountStatus) {
      setStatusValidationError("Select a different target account status.");
      return;
    }
    const reasonErr = validateOptionalReason(statusReason);
    if (reasonErr) {
      setStatusValidationError(reasonErr);
      return;
    }

    setStatusValidationError(null);
    setStatusSubmitError(null);
    submitLockRef.current = true;
    setSubmitting(true);

    try {
      await moderatorApi.updateUserStatus(statusTarget.id, {
        accountStatus: nextStatus,
        ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
      });
      setSuccessMessage(
        `Account status for ${statusTarget.fullName} updated to ${nextStatus}.`
      );
      setStatusTarget(null);
      await loadUsers();
    } catch (err) {
      setStatusSubmitError(classifyModerationError(err).message);
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }

  async function handleRoleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!roleTarget || submitting || submitLockRef.current) return;

    if (nextRole === roleTarget.role) {
      setRoleValidationError("Select a different target platform role.");
      return;
    }
    const reasonErr = validateOptionalReason(roleReason);
    if (reasonErr) {
      setRoleValidationError(reasonErr);
      return;
    }

    setRoleValidationError(null);
    setRoleSubmitError(null);
    submitLockRef.current = true;
    setSubmitting(true);

    try {
      await moderatorApi.updateUserRole(roleTarget.id, {
        role: nextRole,
        ...(roleReason.trim() ? { reason: roleReason.trim() } : {}),
      });
      setSuccessMessage(
        `Platform role for ${roleTarget.fullName} updated to ${humanizeLabel(nextRole)}. Existing sessions were revoked.`
      );
      setRoleTarget(null);
      await loadUsers();
    } catch (err) {
      setRoleSubmitError(classifyModerationError(err).message);
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }

  function handleClearFilters() {
    setRoleFilter("");
    setStatusFilter("");
    setSortBy("createdAt");
    setSortOrder("desc");
    setPage(1);
  }

  const actorInfo = currentUser
    ? { id: currentUser.id, role: currentUser.role }
    : null;
  const isPlatformAdmin = currentUser?.role === "PLATFORM_ADMIN";

  useDialogFocus(statusDialogRef, {
    open: Boolean(statusTarget),
    initialFocusRef: statusSelectRef,
  });

  useDialogFocus(roleDialogRef, {
    open: Boolean(roleTarget && isPlatformAdmin),
    initialFocusRef: roleSelectRef,
  });

  const statusWarningVisible =
    nextStatus === "SUSPENDED" || nextStatus === "DEACTIVATED";
  const statusDescriptionIds = statusWarningVisible
    ? `${statusDescId} ${statusWarningId}`
    : statusDescId;

  const hasFilters = Boolean(
    roleFilter || statusFilter || sortBy !== "createdAt" || sortOrder !== "desc"
  );

  const columns: DataTableColumn<AdminUserDto>[] = [
    {
      key: "user",
      header: "User",
      render: (item) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-900">
            {item.fullName}
            {currentUser?.id === item.id && (
              <span className="ml-2 inline-flex items-center rounded-full border border-tealbrand-100 bg-tealbrand-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-tealbrand-700">
                You
              </span>
            )}
          </p>
          <p className="text-xs text-ink-500">{item.email}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (item) => (
        <StatusBadge
          status={item.role}
          label={humanizeLabel(item.role)}
          tone={
            item.role === "PLATFORM_ADMIN"
              ? "error"
              : item.role === "MODERATOR"
                ? "info"
                : "neutral"
          }
          showIcon={false}
        />
      ),
    },
    {
      key: "status",
      header: "Account Status",
      render: (item) => <StatusBadge status={item.accountStatus} />,
    },
    {
      key: "verified",
      header: "Email Verified",
      render: (item) => (
        <span
          className={`inline-flex items-center gap-1 text-xs font-semibold ${
            item.emailVerified ? "text-forest-700" : "text-ink-500"
          }`}
        >
          {item.emailVerified ? "Verified" : "Unverified"}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "Created",
      render: (item) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(item.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-tealbrand-100 bg-tealbrand-50 px-4 py-3 text-xs leading-relaxed text-tealbrand-700 sm:text-sm"
      >
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-tealbrand-600"
          aria-hidden="true"
        />
        <p>
          {isPlatformAdmin ? (
            <>
              <span className="font-semibold">Platform Admin permissions:</span>{" "}
              You can manage account status and platform roles for other users.
              Self-modification is prohibited and all changes are audited with
              immediate session revocation on suspension, deactivation, or role
              changes.
            </>
          ) : (
            <>
              <span className="font-semibold">Moderator permissions:</span> You
              can manage account status for non-platform users only (Donor,
              Volunteer, NGO Admin). Platform role assignment and actions on
              your own, peer Moderator, or Platform Admin accounts are
              restricted.
            </>
          )}
        </p>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-800"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-forest-700"
            aria-hidden="true"
          />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-surface-line bg-white p-4 space-y-4 sm:p-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedSearch(searchInput.trim());
            setPage(1);
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="min-w-[220px] flex-1 space-y-1">
            <label
              htmlFor="users-search-input"
              className="block text-xs font-semibold text-ink-700"
            >
              Search by name or email
            </label>
            <input
              id="users-search-input"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              maxLength={120}
              placeholder="e.g., Meera or meera@example.org"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-700"
          >
            Search
          </button>
          {(appliedSearch || searchInput) && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setAppliedSearch("");
                setPage(1);
              }}
              className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft"
            >
              Clear
            </button>
          )}
        </form>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label
              htmlFor="users-role-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              Role
            </label>
            <select
              id="users-role-filter"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as "" | UserRole);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            >
              <option value="">All roles</option>
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {humanizeLabel(r)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="users-status-filter"
              className="block text-xs font-semibold text-ink-700"
            >
              Account Status
            </label>
            <select
              id="users-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "" | AccountStatus);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            >
              <option value="">All statuses</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanizeLabel(s)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="users-sort-by"
              className="block text-xs font-semibold text-ink-700"
            >
              Sort By
            </label>
            <select
              id="users-sort-by"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as UserSortBy);
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            >
              <option value="createdAt">Created Date</option>
              <option value="fullName">Full Name</option>
              <option value="email">Email</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="users-sort-order"
              className="block text-xs font-semibold text-ink-700"
            >
              Order
            </label>
            <select
              id="users-sort-order"
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as "asc" | "desc");
                setPage(1);
              }}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft"
              >
                Clear filters
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <DataTable
        caption="Platform user accounts directory"
        columns={columns}
        data={items}
        keyExtractor={(item) => item.id}
        loading={loading}
        loadingRows={6}
        error={error}
        onRetry={() => void loadUsers()}
        emptyTitle="No users found"
        emptyDescription="No accounts match the selected role and account-status filters."
        minWidthClassName="min-w-[820px]"
        renderActions={(item) => {
          const allowStatus = canManageUserStatus(actorInfo, item);
          const allowRole = canManageUserRole(actorInfo, item);
          if (!allowStatus && !allowRole) {
            return (
              <span className="text-xs font-medium text-ink-400">
                {currentUser?.id === item.id ? "Self" : "Restricted"}
              </span>
            );
          }
          return (
            <div className="inline-flex items-center gap-1.5">
              {allowStatus && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => openStatusModal(item)}
                  className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-800 transition hover:bg-surface-soft disabled:opacity-45"
                >
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Manage status</span>
                </button>
              )}
              {allowRole && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => openRoleModal(item)}
                  className="inline-flex items-center gap-1 rounded-xl border border-forest-200 bg-forest-50 px-2.5 py-1.5 text-xs font-semibold text-forest-700 transition hover:bg-forest-100 disabled:opacity-45"
                >
                  <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Assign role</span>
                </button>
              )}
            </div>
          );
        }}
      />

      {!error && total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-surface-line bg-white px-4 py-3 text-xs text-ink-600 sm:flex-row sm:px-5">
          <p>
            Page <span className="font-semibold text-ink-900">{page}</span> of{" "}
            <span className="font-semibold text-ink-900">
              {Math.max(1, totalPages)}
            </span>{" "}
            · <span className="font-semibold text-ink-900">{total}</span>{" "}
            {total === 1 ? "user" : "users"}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hasPrevPage || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3 py-1.5 font-semibold text-ink-800 transition hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={!hasNextPage || loading}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3 py-1.5 font-semibold text-ink-800 transition hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Account Status Modal */}
      {statusTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-busy={submitting || undefined}
          aria-labelledby={statusTitleId}
          aria-describedby={statusDescriptionIds}
        >
          <div
            className="fixed inset-0 bg-ink-950/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => {
              if (!submitting && !submitLockRef.current) setStatusTarget(null);
            }}
          />
          <div
            ref={statusDialogRef}
            tabIndex={-1}
            className="relative z-10 w-full max-w-lg rounded-2xl border border-surface-line bg-white p-6 shadow-elevated space-y-5 focus:outline-none"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 id={statusTitleId} className="text-lg font-bold text-ink-900">
                  Update account status
                </h2>
                <p id={statusDescId} className="text-sm text-ink-500">
                  {statusTarget.fullName} ({statusTarget.email}) · Current:{" "}
                  <span className="font-semibold text-ink-800">
                    {humanizeLabel(statusTarget.accountStatus)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStatusTarget(null)}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-soft hover:text-ink-900 disabled:opacity-45"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleStatusSubmit(e)}
              noValidate
              className="space-y-4"
            >
              {statusSubmitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-error"
                    aria-hidden="true"
                  />
                  <span>{statusSubmitError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="target-account-status"
                  className="block text-sm font-semibold text-ink-900"
                >
                  Target account status
                </label>
                <select
                  ref={statusSelectRef}
                  id="target-account-status"
                  value={nextStatus}
                  disabled={submitting}
                  onChange={(e) => {
                    setNextStatus(e.target.value as ManageableAccountStatus);
                    setStatusValidationError(null);
                  }}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
                >
                  {MANAGEABLE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanizeLabel(s)}
                    </option>
                  ))}
                </select>
              </div>

              {statusWarningVisible && (
                <div
                  id={statusWarningId}
                  className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <span>
                    Setting status to <strong>{nextStatus}</strong> immediately
                    revokes all active sessions for this user.
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="status-reason"
                  className="block text-sm font-semibold text-ink-900"
                >
                  Reason (optional)
                </label>
                <textarea
                  id="status-reason"
                  rows={3}
                  value={statusReason}
                  disabled={submitting}
                  maxLength={500}
                  aria-invalid={Boolean(statusValidationError)}
                  aria-describedby={
                    statusValidationError ? statusReasonErrorId : undefined
                  }
                  onChange={(e) => {
                    setStatusReason(e.target.value);
                    setStatusValidationError(null);
                  }}
                  placeholder="Optional reason (3–500 characters) for audit history…"
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
                />
              </div>

              {statusValidationError && (
                <p
                  id={statusReasonErrorId}
                  role="alert"
                  className="text-xs font-medium text-status-error"
                >
                  {statusValidationError}
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStatusTarget(null)}
                  className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-800 hover:bg-surface-soft disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  {submitting && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>Confirm status update</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Platform Role Modal (PLATFORM_ADMIN only) */}
      {roleTarget && isPlatformAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-busy={submitting || undefined}
          aria-labelledby={roleTitleId}
          aria-describedby={`${roleDescId} ${roleWarningId}`}
        >
          <div
            className="fixed inset-0 bg-ink-950/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => {
              if (!submitting && !submitLockRef.current) setRoleTarget(null);
            }}
          />
          <div
            ref={roleDialogRef}
            tabIndex={-1}
            className="relative z-10 w-full max-w-lg rounded-2xl border border-surface-line bg-white p-6 shadow-elevated space-y-5 focus:outline-none"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 id={roleTitleId} className="text-lg font-bold text-ink-900">
                  Assign platform role
                </h2>
                <p id={roleDescId} className="text-sm text-ink-500">
                  {roleTarget.fullName} ({roleTarget.email}) · Current:{" "}
                  <span className="font-semibold text-ink-800">
                    {humanizeLabel(roleTarget.role)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRoleTarget(null)}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-soft hover:text-ink-900 disabled:opacity-45"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div
              id={roleWarningId}
              className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <span>
                <strong>Session revocation warning:</strong> Changing a
                user&apos;s platform role immediately revokes all existing
                sessions and requires them to sign in again.
              </span>
            </div>

            <form
              onSubmit={(e) => void handleRoleSubmit(e)}
              noValidate
              className="space-y-4"
            >
              {roleSubmitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-error"
                    aria-hidden="true"
                  />
                  <span>{roleSubmitError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="target-platform-role"
                  className="block text-sm font-semibold text-ink-900"
                >
                  Target platform role
                </label>
                <select
                  ref={roleSelectRef}
                  id="target-platform-role"
                  value={nextRole}
                  disabled={submitting}
                  onChange={(e) => {
                    setNextRole(e.target.value as UserRole);
                    setRoleValidationError(null);
                  }}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {humanizeLabel(r)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="role-reason"
                  className="block text-sm font-semibold text-ink-900"
                >
                  Reason (optional)
                </label>
                <textarea
                  id="role-reason"
                  rows={3}
                  value={roleReason}
                  disabled={submitting}
                  maxLength={500}
                  aria-invalid={Boolean(roleValidationError)}
                  aria-describedby={
                    roleValidationError ? roleReasonErrorId : undefined
                  }
                  onChange={(e) => {
                    setRoleReason(e.target.value);
                    setRoleValidationError(null);
                  }}
                  placeholder="Optional reason (3–500 characters) for audit history…"
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-forest-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-forest-600/20"
                />
              </div>

              {roleValidationError && (
                <p
                  id={roleReasonErrorId}
                  role="alert"
                  className="text-xs font-medium text-status-error"
                >
                  {roleValidationError}
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setRoleTarget(null)}
                  className="rounded-xl border border-surface-line bg-white px-4 py-2 text-sm font-semibold text-ink-800 hover:bg-surface-soft disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  {submitting && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>Confirm role assignment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
