import {
  apiRequest,
  ApiClientError,
  type ApiSuccessEnvelope,
} from "@/lib/api/api-client";
import type { UserRole } from "@/features/auth/types/auth.types";
import {
  NOTIFICATION_TYPES,
  type ListNotificationsParams,
  type MarkAllReadData,
  type MarkReadData,
  type NotificationListData,
  type NotificationType,
  type SafeNotificationDto,
  type UnreadCountData,
} from "../types/notification.types";

const NOTIFICATION_TYPE_SET = new Set<string>(NOTIFICATION_TYPES);
const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

export function isValidNotificationType(value: unknown): value is NotificationType {
  return typeof value === "string" && NOTIFICATION_TYPE_SET.has(value);
}

export function isSafeNotificationDto(value: unknown): value is SafeNotificationDto {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== "string" || !candidate.id.trim()) return false;
  if (
    typeof candidate.recipientUserId !== "string" ||
    !candidate.recipientUserId.trim()
  ) {
    return false;
  }
  if (!isValidNotificationType(candidate.type)) return false;
  if (typeof candidate.title !== "string") return false;
  if (typeof candidate.message !== "string") return false;
  if (typeof candidate.isRead !== "boolean") return false;
  if (
    candidate.relatedEntityType !== undefined &&
    typeof candidate.relatedEntityType !== "string"
  ) {
    return false;
  }
  if (
    candidate.relatedEntityId !== undefined &&
    typeof candidate.relatedEntityId !== "string"
  ) {
    return false;
  }
  if (candidate.readAt !== undefined && typeof candidate.readAt !== "string") {
    return false;
  }
  if (
    candidate.createdAt !== undefined &&
    typeof candidate.createdAt !== "string"
  ) {
    return false;
  }
  return true;
}

function assertValidListData(data: unknown): NotificationListData {
  if (!data || typeof data !== "object") {
    throw new ApiClientError({
      message: "Invalid notifications response",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.items) || !obj.items.every(isSafeNotificationDto)) {
    throw new ApiClientError({
      message: "Invalid notification items received from server",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  const p = obj.pagination as Record<string, unknown> | undefined;
  if (
    !p ||
    typeof p.page !== "number" ||
    typeof p.limit !== "number" ||
    typeof p.total !== "number" ||
    typeof p.totalPages !== "number" ||
    typeof p.hasNextPage !== "boolean" ||
    typeof p.hasPrevPage !== "boolean"
  ) {
    throw new ApiClientError({
      message: "Invalid notification pagination received from server",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  return {
    items: obj.items,
    pagination: {
      page: p.page,
      limit: p.limit,
      total: p.total,
      totalPages: p.totalPages,
      hasNextPage: p.hasNextPage,
      hasPrevPage: p.hasPrevPage,
    },
  };
}

function buildListQuery(params: ListNotificationsParams = {}): string {
  const qs = new URLSearchParams();
  if (params.page !== undefined) qs.set("page", String(params.page));
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.sortOrder) qs.set("sortOrder", params.sortOrder);
  if (params.isRead !== undefined) qs.set("isRead", params.isRead ? "true" : "false");
  if (params.type && isValidNotificationType(params.type)) {
    qs.set("type", params.type);
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : "";
}

function isSafeInternalId(id: string | undefined): id is string {
  return typeof id === "string" && OBJECT_ID_REGEX.test(id);
}

/**
 * Resolves a safe, allow-listed internal navigation route for a notification
 * based on its type, entity reference, and authenticated user role.
 * Returns `null` when no safe destination exists (never returns external URLs).
 */
export function resolveNotificationDestination(
  notification: Pick<
    SafeNotificationDto,
    "type" | "relatedEntityType" | "relatedEntityId"
  >,
  role?: UserRole | null
): { href: string; label: string } | null {
  const isModOrAdmin = role === "MODERATOR" || role === "PLATFORM_ADMIN";
  const safeId = isSafeInternalId(notification.relatedEntityId)
    ? notification.relatedEntityId
    : null;

  switch (notification.type) {
    case "DONATION":
      if (role === "DONOR" && safeId) {
        return { href: `/donor/donations/${safeId}`, label: "View donation" };
      }
      if (role === "DONOR") {
        return { href: "/donor/donations", label: "View donations" };
      }
      if (role === "NGO_ADMIN") {
        return { href: "/ngo/donations", label: "View donations" };
      }
      return null;

    case "CAMPAIGN_STATUS":
      if (isModOrAdmin && safeId) {
        return { href: `/moderator/campaigns/${safeId}`, label: "Review campaign" };
      }
      if (isModOrAdmin) {
        return { href: "/moderator/campaigns", label: "Campaign queue" };
      }
      if (role === "NGO_ADMIN") {
        return { href: "/ngo/campaigns", label: "View campaigns" };
      }
      return { href: "/campaigns", label: "Explore campaigns" };

    case "VOLUNTEER_SHIFT":
      if (role === "VOLUNTEER") {
        return { href: "/volunteer/registrations", label: "My registrations" };
      }
      if (role === "NGO_ADMIN") {
        return {
          href: "/ngo/volunteers/registrations",
          label: "Manage registrations",
        };
      }
      return null;

    case "RESOURCE_REQUEST":
      return role === "DONOR" || role === "VOLUNTEER"
        ? null
        : { href: "/ngo/resources", label: "Open resources" };

    case "RESOURCE_TRANSFER":
      return role === "DONOR" || role === "VOLUNTEER"
        ? null
        : { href: "/ngo/resources", label: "Open transfers" };

    case "REQUIREMENT_SHORTAGE":
      if (role === "NGO_ADMIN") {
        return { href: "/ngo/requirements", label: "View requirements" };
      }
      return { href: "/needs", label: "View needs" };

    case "MODERATION":
      switch (notification.relatedEntityType) {
        case "NGOProfile":
          if (isModOrAdmin && safeId) {
            return { href: `/moderator/ngos/${safeId}`, label: "Review NGO" };
          }
          return { href: "/ngo/profile", label: "NGO profile" };
        case "CampaignExpense":
          return isModOrAdmin
            ? { href: "/moderator/expenses", label: "Review expenses" }
            : { href: "/ngo/expenses", label: "View expenses" };
        case "ImpactReport":
          return isModOrAdmin
            ? { href: "/moderator/impact-reports", label: "Review reports" }
            : { href: "/ngo/impact-reports", label: "View impact reports" };
        case "RequirementFulfillment":
          return isModOrAdmin
            ? { href: "/moderator/fulfillments", label: "Review fulfillments" }
            : { href: "/ngo/fulfillments", label: "View fulfillments" };
        default:
          return isModOrAdmin
            ? { href: "/moderator", label: "Moderation dashboard" }
            : null;
      }

    case "SYSTEM":
    default:
      return null;
  }
}

export const notificationApi = {
  async list(
    params: ListNotificationsParams = {},
    signal?: AbortSignal
  ): Promise<ApiSuccessEnvelope<NotificationListData>> {
    const res = await apiRequest<NotificationListData>(
      `/notifications${buildListQuery(params)}`,
      { method: "GET", withAuth: true, signal }
    );
    return {
      ...res,
      data: assertValidListData(res.data),
    };
  },

  async getUnreadCount(
    signal?: AbortSignal
  ): Promise<ApiSuccessEnvelope<UnreadCountData>> {
    const res = await apiRequest<UnreadCountData>(
      "/notifications/unread-count",
      { method: "GET", withAuth: true, signal }
    );
    const count = res.data?.unreadCount;
    if (
      typeof count !== "number" ||
      !Number.isFinite(count) ||
      count < 0
    ) {
      throw new ApiClientError({
        message: "Invalid unread notification count received from server",
        statusCode: 502,
        code: "INVALID_RESPONSE",
      });
    }
    return {
      ...res,
      data: { unreadCount: Math.floor(count) },
    };
  },

  async markAsRead(
    notificationId: string
  ): Promise<ApiSuccessEnvelope<MarkReadData>> {
    if (!notificationId || !notificationId.trim()) {
      throw new ApiClientError({
        message: "Invalid notification identifier",
        statusCode: 400,
        code: "INVALID_ID",
      });
    }
    const res = await apiRequest<MarkReadData>(
      `/notifications/${encodeURIComponent(notificationId.trim())}/read`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
      }
    );
    const notification = res.data?.notification;
    if (!isSafeNotificationDto(notification)) {
      throw new ApiClientError({
        message: "Invalid notification update response from server",
        statusCode: 502,
        code: "INVALID_RESPONSE",
      });
    }
    return {
      ...res,
      data: { notification },
    };
  },

  async markAllAsRead(): Promise<ApiSuccessEnvelope<MarkAllReadData>> {
    const res = await apiRequest<MarkAllReadData>("/notifications/read-all", {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
    });
    const updatedCount = res.data?.updatedCount;
    if (
      typeof updatedCount !== "number" ||
      !Number.isFinite(updatedCount) ||
      updatedCount < 0
    ) {
      throw new ApiClientError({
        message: "Invalid mark-all-read response from server",
        statusCode: 502,
        code: "INVALID_RESPONSE",
      });
    }
    return {
      ...res,
      data: { updatedCount: Math.floor(updatedCount) },
    };
  },
};
