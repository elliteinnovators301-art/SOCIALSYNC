"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Loader2, ExternalLink } from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useOptionalNotifications } from "../hooks/useNotifications";
import {
  notificationApi,
  resolveNotificationDestination,
} from "../services/notification.api";
import type { SafeNotificationDto } from "../types/notification.types";
import {
  formatRelativeTimestamp,
  formatUnreadBadgeDisplay,
  formatUnreadBadgeLabel,
  mapNotificationErrorMessage,
  NOTIFICATION_TYPE_META,
} from "../utils/notification-format";

const POPOVER_PREVIEW_LIMIT = 5;

export function NotificationBellButton() {
  const { user, isAuthenticated } = useAuth();
  const ctx = useOptionalNotifications();
  const activeUserId = isAuthenticated ? (user?.id ?? null) : null;

  const [fallbackUnread, setFallbackUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [previewItems, setPreviewItems] = useState<SafeNotificationDto[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const epochRef = useRef(0);
  const panelId = useId();
  const headingId = useId();

  // Standalone fallback when rendered without NotificationProvider (e.g. isolated layout tests).
  useEffect(() => {
    if (ctx) return;
    epochRef.current += 1;
    const epoch = epochRef.current;
    if (!activeUserId) {
      setFallbackUnread(0);
      setPreviewItems([]);
      setPreviewError(null);
      return;
    }
    const controller = new AbortController();
    notificationApi
      .getUnreadCount(controller.signal)
      .then((res) => {
        if (epochRef.current === epoch && typeof res.data?.unreadCount === "number") {
          setFallbackUnread(res.data.unreadCount);
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [ctx, activeUserId]);

  const unreadCount = ctx ? ctx.unreadCount : fallbackUnread;

  // Reset popover preview whenever the authenticated user changes.
  useEffect(() => {
    setOpen(false);
    setPreviewItems([]);
    setPreviewError(null);
  }, [activeUserId]);

  const loadPreview = useCallback(async () => {
    if (!activeUserId) return;
    const epoch = epochRef.current;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await notificationApi.list({
        page: 1,
        limit: POPOVER_PREVIEW_LIMIT,
      });
      if (epochRef.current === epoch && res.data) {
        setPreviewItems(res.data.items);
      }
    } catch (err) {
      if (epochRef.current === epoch) {
        setPreviewError(
          mapNotificationErrorMessage(err, "Unable to load recent notifications.")
        );
      }
    } finally {
      if (epochRef.current === epoch) {
        setPreviewLoading(false);
      }
    }
  }, [activeUserId]);

  useEffect(() => {
    if (!open) return;

    void loadPreview();

    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, loadPreview]);

  async function handleMarkItemRead(notificationId: string) {
    if (busyId) return;
    setBusyId(notificationId);
    setPreviewError(null);
    try {
      if (ctx) {
        const target = previewItems.find((item) => item.id === notificationId);
        const ok = await ctx.markAsRead(notificationId, {
          wasUnread: target ? !target.isRead : undefined,
        });
        if (ok) {
          setPreviewItems((prev) =>
            prev.map((item) =>
              item.id === notificationId
                ? { ...item, isRead: true, readAt: item.readAt ?? new Date().toISOString() }
                : item
            )
          );
        }
      } else {
        const res = await notificationApi.markAsRead(notificationId);
        if (res.data?.notification) {
          let wasUnread = false;
          setPreviewItems((prev) =>
            prev.map((item) => {
              if (item.id === notificationId) {
                if (!item.isRead) wasUnread = true;
                return res.data!.notification;
              }
              return item;
            })
          );
          if (wasUnread) {
            setFallbackUnread((prev) => Math.max(0, prev - 1));
          }
        }
      }
    } catch (err) {
      setPreviewError(
        mapNotificationErrorMessage(
          err,
          "Could not mark notification as read."
        )
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setPreviewError(null);
    try {
      if (ctx) {
        const ok = await ctx.markAllAsRead();
        if (ok) {
          const nowIso = new Date().toISOString();
          setPreviewItems((prev) =>
            prev.map((item) =>
              item.isRead ? item : { ...item, isRead: true, readAt: item.readAt ?? nowIso }
            )
          );
        }
      } else {
        await notificationApi.markAllAsRead();
        const nowIso = new Date().toISOString();
        setPreviewItems((prev) =>
          prev.map((item) =>
            item.isRead ? item : { ...item, isRead: true, readAt: item.readAt ?? nowIso }
          )
        );
        setFallbackUnread(0);
      }
    } catch (err) {
      setPreviewError(
        mapNotificationErrorMessage(
          err,
          "Could not mark all notifications as read."
        )
      );
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={formatUnreadBadgeLabel(unreadCount)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-xs font-semibold text-ink-700 transition hover:border-forest-600 hover:bg-white hover:text-forest-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
      >
        <Bell className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
        <span aria-hidden="true">{formatUnreadBadgeDisplay(unreadCount)}</span>
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-labelledby={headingId}
          className="fixed inset-x-3 top-16 z-50 max-h-[80vh] overflow-hidden rounded-2xl border border-surface-line bg-white shadow-elevated sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-surface-line px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <h2
                id={headingId}
                className="text-sm font-bold text-ink-900 truncate"
              >
                Notifications
              </h2>
              {unreadCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-semibold text-forest-800">
                  {unreadCount} unread
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-forest-700 transition hover:bg-forest-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 disabled:opacity-50"
              >
                {markingAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {previewLoading ? (
              <div
                className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-ink-500"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="h-4 w-4 animate-spin text-forest-600" aria-hidden="true" />
                <span>Loading notifications…</span>
              </div>
            ) : previewError ? (
              <div className="space-y-3 px-4 py-6 text-center" role="alert">
                <p className="text-xs text-red-700">{previewError}</p>
                <button
                  type="button"
                  onClick={() => void loadPreview()}
                  className="inline-flex items-center rounded-lg border border-surface-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
                >
                  Retry
                </button>
              </div>
            ) : previewItems.length === 0 ? (
              <div className="px-4 py-8 text-center" role="status">
                <p className="text-sm font-semibold text-ink-800">
                  All caught up
                </p>
                <p className="mt-1 text-xs text-ink-500">
                  You have no notifications yet.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-surface-line" role="list">
                {previewItems.map((item) => {
                  const meta = NOTIFICATION_TYPE_META[item.type];
                  const dest = resolveNotificationDestination(item, user?.role);
                  const isBusy = busyId === item.id;
                  return (
                    <li
                      key={item.id}
                      className={`px-4 py-3 transition ${
                        item.isRead ? "bg-white" : "bg-forest-50/40"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            item.isRead ? "bg-slate-200" : "bg-forest-600"
                          }`}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="text-[11px] text-ink-500">
                              <span className="sr-only">
                                {item.isRead ? "Read" : "Unread"},{" "}
                              </span>
                              {formatRelativeTimestamp(item.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-ink-900">
                            {item.title}
                          </p>
                          <p className="line-clamp-2 text-xs leading-relaxed text-ink-600">
                            {item.message}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            {dest && (
                              <Link
                                href={dest.href}
                                onClick={() => setOpen(false)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 rounded"
                              >
                                <span>{dest.label}</span>
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </Link>
                            )}
                            {!item.isRead && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleMarkItemRead(item.id)}
                                className="text-[11px] font-semibold text-ink-700 hover:text-forest-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600 rounded disabled:opacity-50"
                              >
                                {isBusy ? "Saving…" : "Mark as read"}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-surface-line bg-surface-soft px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="inline-flex items-center justify-center rounded-lg px-3 py-1 text-xs font-semibold text-forest-800 transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600"
            >
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
