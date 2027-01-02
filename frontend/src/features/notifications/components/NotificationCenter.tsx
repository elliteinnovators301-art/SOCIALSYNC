"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { formatShortDate } from "@/lib/format";
import { useNotifications } from "../hooks/useNotifications";
import { resolveNotificationDestination } from "../services/notification.api";
import {
  NOTIFICATION_TYPES,
  type NotificationType,
} from "../types/notification.types";
import {
  formatRelativeTimestamp,
  NOTIFICATION_TYPE_META,
} from "../utils/notification-format";

type ReadFilterTab = "ALL" | "UNREAD" | "READ";

export function NotificationCenter() {
  const { user, isAuthenticated } = useAuth();
  const {
    items,
    pagination,
    unreadCount,
    isLoadingList,
    isMarkingAll,
    pendingReadIds,
    listError,
    actionError,
    fetchNotifications,
    refreshUnreadCount,
    markAsRead,
    markAllAsRead,
    clearActionError,
  } = useNotifications();

  const [readTab, setReadTab] = useState<ReadFilterTab>("ALL");
  const [selectedType, setSelectedType] = useState<NotificationType | "ALL">(
    "ALL"
  );
  const [page, setPage] = useState(1);

  const isReadParam =
    readTab === "UNREAD" ? false : readTab === "READ" ? true : undefined;
  const typeParam = selectedType === "ALL" ? undefined : selectedType;

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    void fetchNotifications({
      page,
      limit: 20,
      isRead: isReadParam,
      type: typeParam,
    });
  }, [isAuthenticated, user?.id, page, isReadParam, typeParam, fetchNotifications]);

  function handleTabChange(nextTab: ReadFilterTab) {
    setReadTab(nextTab);
    setPage(1);
  }

  function handleTypeChange(value: string) {
    setSelectedType(
      value === "ALL" ? "ALL" : (value as NotificationType)
    );
    setPage(1);
  }

  function handleRefresh() {
    void Promise.all([
      fetchNotifications({
        page,
        limit: 20,
        isRead: isReadParam,
        type: typeParam,
      }),
      refreshUnreadCount(),
    ]);
  }

  const hasActiveFilters = readTab !== "ALL" || selectedType !== "ALL";
  const dashboardHref =
    user?.role === "MODERATOR" || user?.role === "PLATFORM_ADMIN"
      ? "/moderator"
      : user?.role === "NGO_ADMIN"
        ? "/ngo"
        : user?.role === "VOLUNTEER"
          ? "/volunteer"
          : "/donor";

  return (
    <section
      aria-label="Notification Center"
      className="mx-auto w-full max-w-4xl space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-ink-900">
              Notifications
            </h1>
            {unreadCount > 0 && (
              <span
                className="inline-flex items-center rounded-full bg-forest-600 px-2.5 py-0.5 text-xs font-semibold text-white"
                aria-label={`${unreadCount} unread notifications`}
              >
                {unreadCount} unread
              </span>
            )}
          </div>
          <p className="text-sm text-ink-500">
            Stay updated on campaigns, donations, volunteer shifts, resource
            requests, transfers, and moderation activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={dashboardHref}
            className="inline-flex items-center rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
          >
            Back to Workspace
          </Link>
          <button
            type="button"
            disabled={isLoadingList}
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingList ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={isMarkingAll || unreadCount === 0}
            onClick={() => void markAllAsRead()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-forest-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-forest-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isMarkingAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Mark all as read</span>
          </button>
        </div>
      </div>

      {/* Inline action error banner */}
      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={clearActionError}
            aria-label="Dismiss error"
            className="rounded-lg p-1 text-red-700 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Filter toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-surface-line bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter notifications by read status"
          className="inline-flex rounded-xl bg-surface-soft p-1"
        >
          {(
            [
              { id: "ALL", label: "All" },
              { id: "UNREAD", label: "Unread" },
              { id: "READ", label: "Read" },
            ] as const
          ).map((tab) => {
            const active = readTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(tab.id)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 ${
                  active
                    ? "bg-white text-forest-800 shadow-sm"
                    : "text-ink-600 hover:text-ink-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="notification-type-filter"
            className="text-xs font-semibold text-ink-600"
          >
            Type
          </label>
          <select
            id="notification-type-filter"
            value={selectedType}
            onChange={(e) => handleTypeChange(e.target.value)}
            className="rounded-xl border border-surface-line bg-surface-soft px-3 py-1.5 text-xs font-semibold text-ink-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-100"
          >
            <option value="ALL">All types</option>
            {NOTIFICATION_TYPES.map((type) => (
              <option key={type} value={type}>
                {NOTIFICATION_TYPE_META[type].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main list panel */}
      <div className="overflow-hidden rounded-2xl border border-surface-line bg-white">
        {isLoadingList ? (
          <div
            className="flex flex-col items-center justify-center gap-2.5 px-6 py-16 text-sm text-ink-500"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="h-6 w-6 animate-spin text-forest-600" aria-hidden="true" />
            <span>Loading notifications…</span>
          </div>
        ) : listError ? (
          <div className="space-y-4 px-6 py-14 text-center" role="alert">
            <AlertCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink-900">
                Could not load notifications
              </p>
              <p className="text-sm text-ink-500">{listError}</p>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              className="inline-flex items-center rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
            >
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="space-y-2 px-6 py-16 text-center" role="status">
            <Bell className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
            <p className="text-sm font-semibold text-ink-900">
              {hasActiveFilters
                ? "No notifications match your filters"
                : "You are all caught up"}
            </p>
            <p className="text-xs text-ink-500">
              {hasActiveFilters
                ? "Try switching tabs or clearing the notification type filter."
                : "New activity alerts will appear here as they arrive."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setReadTab("ALL");
                  setSelectedType("ALL");
                  setPage(1);
                }}
                className="mt-2 inline-flex items-center rounded-xl border border-surface-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-800 hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-surface-line" role="list">
            {items.map((item) => {
              const meta = NOTIFICATION_TYPE_META[item.type];
              const dest = resolveNotificationDestination(item, user?.role);
              const isBusy = pendingReadIds.has(item.id);

              return (
                <li
                  key={item.id}
                  className={`p-4 transition sm:p-5 ${
                    item.isRead ? "bg-white" : "bg-forest-50/40"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                        item.isRead ? "bg-slate-200" : "bg-forest-600"
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="sr-only">
                            {item.isRead ? "Read notification" : "Unread notification"}
                          </span>
                        </div>
                        <time
                          dateTime={item.createdAt}
                          title={formatShortDate(item.createdAt)}
                          className="text-xs text-ink-500"
                        >
                          {formatRelativeTimestamp(item.createdAt)}
                        </time>
                      </div>

                      <div className="space-y-1">
                        <h2
                          className={`text-sm ${
                            item.isRead
                              ? "font-semibold text-ink-800"
                              : "font-bold text-ink-900"
                          }`}
                        >
                          {item.title}
                        </h2>
                        <p className="text-sm leading-relaxed text-ink-600">
                          {item.message}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-0.5">
                        {dest && (
                          <Link
                            href={dest.href}
                            className="inline-flex items-center gap-1 rounded-lg border border-forest-200 bg-white px-3 py-1.5 text-xs font-semibold text-forest-800 transition hover:bg-forest-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
                          >
                            <span>{dest.label}</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        )}
                        {!item.isRead ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void markAsRead(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:border-forest-600 hover:text-forest-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{isBusy ? "Saving…" : "Mark as read"}</span>
                          </button>
                        ) : (
                          item.readAt && (
                            <span className="text-xs text-ink-400">
                              Read {formatShortDate(item.readAt)}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-line bg-surface-soft px-4 py-3 sm:px-5">
            <p className="text-xs text-ink-600">
              Page <span className="font-semibold">{pagination.page}</span> of{" "}
              <span className="font-semibold">{pagination.totalPages}</span>{" "}
              ({pagination.total} total)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!pagination.hasPrevPage || isLoadingList}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={!pagination.hasNextPage || isLoadingList}
                onClick={() => setPage((prev) => prev + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
