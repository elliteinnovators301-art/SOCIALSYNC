import { ApiClientError } from "@/lib/api/api-client";
import { formatShortDate } from "@/lib/format";
import type { NotificationType } from "../types/notification.types";

export interface NotificationTypeMeta {
  label: string;
  badgeClass: string;
}

export const NOTIFICATION_TYPE_META: Readonly<
  Record<NotificationType, NotificationTypeMeta>
> = {
  CAMPAIGN_STATUS: {
    label: "Campaign",
    badgeClass: "bg-forest-50 text-forest-800 border-forest-200",
  },
  DONATION: {
    label: "Donation",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  VOLUNTEER_SHIFT: {
    label: "Volunteer",
    badgeClass: "bg-tealbrand-50 text-tealbrand-800 border-tealbrand-200",
  },
  REQUIREMENT_SHORTAGE: {
    label: "Shortage",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
  },
  RESOURCE_REQUEST: {
    label: "Resource Request",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  RESOURCE_TRANSFER: {
    label: "Transfer",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
  MODERATION: {
    label: "Moderation",
    badgeClass: "bg-purple-50 text-purple-800 border-purple-200",
  },
  SYSTEM: {
    label: "System",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

/**
 * Preserves the exact accessible label expected by layout regression tests
 * (including `phase3.moderator.test.tsx:208` -> "4 unread notifications").
 */
export function formatUnreadBadgeLabel(count: number): string {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return safeCount > 0
    ? `${safeCount} unread notifications`
    : "No unread notifications";
}

export function formatUnreadBadgeDisplay(count: number): string {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return safeCount > 99 ? "99+" : String(safeCount);
}

export function formatRelativeTimestamp(
  isoString: string | undefined,
  nowMs: number = Date.now()
): string {
  if (!isoString) return "—";
  const date = new Date(isoString);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return "—";

  const diffSec = Math.floor((nowMs - ts) / 1000);
  if (diffSec < 0) return formatShortDate(isoString);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatShortDate(isoString);
}

/**
 * Maps notification API failures to safe user-facing messages without exposing
 * raw backend error strings, stack traces, or internal identifiers.
 */
export function mapNotificationErrorMessage(
  error: unknown,
  fallback = "Unable to load notifications right now. Please try again."
): string {
  if (error instanceof ApiClientError) {
    if (error.isNetworkError) {
      return "Unable to reach the server. Please check your connection and try again.";
    }
    if (error.statusCode === 401) {
      return "Your session has expired. Please sign in again.";
    }
    if (error.statusCode === 403) {
      return "You do not have permission to access these notifications.";
    }
    if (error.statusCode === 404) {
      return "This notification could not be found.";
    }
    if (error.statusCode === 429) {
      return "Too many requests. Please wait a moment and try again.";
    }
    return fallback;
  }
  return fallback;
}
