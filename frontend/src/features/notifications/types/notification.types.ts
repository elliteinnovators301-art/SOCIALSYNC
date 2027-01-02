export const NOTIFICATION_TYPES = [
  "CAMPAIGN_STATUS",
  "DONATION",
  "VOLUNTEER_SHIFT",
  "REQUIREMENT_SHORTAGE",
  "RESOURCE_REQUEST",
  "RESOURCE_TRANSFER",
  "MODERATION",
  "SYSTEM",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Mirrors backend `SafeNotificationDto` (`notification.service.ts`).
 * Internal persistence fields (`_id`, `__v`, `updatedAt`, `dedupeKey`) are excluded.
 */
export interface SafeNotificationDto {
  id: string;
  recipientUserId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  isRead: boolean;
  readAt?: string;
  createdAt?: string;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface NotificationListData {
  items: SafeNotificationDto[];
  pagination: NotificationPagination;
}

export interface UnreadCountData {
  unreadCount: number;
}

export interface MarkReadData {
  notification: SafeNotificationDto;
}

export interface MarkAllReadData {
  updatedCount: number;
}

export interface ListNotificationsParams {
  page?: number;
  limit?: number;
  sortOrder?: "asc" | "desc";
  isRead?: boolean;
  type?: NotificationType;
}

export interface NotificationContextValue {
  items: SafeNotificationDto[];
  pagination: NotificationPagination | null;
  unreadCount: number;
  isLoadingList: boolean;
  isLoadingUnread: boolean;
  isMarkingAll: boolean;
  pendingReadIds: ReadonlySet<string>;
  listError: string | null;
  actionError: string | null;
  activeFilters: {
    isRead?: boolean;
    type?: NotificationType;
    page: number;
    limit: number;
  };
  fetchNotifications: (params?: ListNotificationsParams) => Promise<void>;
  refreshUnreadCount: () => Promise<void>;
  markAsRead: (
    notificationId: string,
    options?: { wasUnread?: boolean }
  ) => Promise<boolean>;
  markAllAsRead: () => Promise<boolean>;
  clearActionError: () => void;
}
