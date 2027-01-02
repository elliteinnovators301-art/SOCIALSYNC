"use client";

import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { notificationApi } from "../services/notification.api";
import type {
  ListNotificationsParams,
  NotificationContextValue,
  NotificationPagination,
  NotificationType,
  SafeNotificationDto,
} from "../types/notification.types";
import { mapNotificationErrorMessage } from "../utils/notification-format";

export const NotificationContext =
  createContext<NotificationContextValue | null>(null);

export const DEFAULT_NOTIFICATION_PAGE_SIZE = 20;
export const NOTIFICATION_POLL_INTERVAL_MS = 60_000;

interface ActiveFilterState {
  isRead?: boolean;
  type?: NotificationType;
  page: number;
  limit: number;
}

const DEFAULT_FILTERS: ActiveFilterState = {
  page: 1,
  limit: DEFAULT_NOTIFICATION_PAGE_SIZE,
};

function isAbortError(err: unknown): boolean {
  return (
    Boolean(err) &&
    typeof err === "object" &&
    (err as { name?: string }).name === "AbortError"
  );
}

export interface NotificationProviderProps {
  children: React.ReactNode;
  /** Override poll interval (primarily for deterministic testing). Set 0 to disable. */
  pollIntervalMs?: number;
}

export function NotificationProvider({
  children,
  pollIntervalMs = NOTIFICATION_POLL_INTERVAL_MS,
}: NotificationProviderProps) {
  const { user, isAuthenticated } = useAuth();
  const pathname = usePathname();

  const activeUserId = isAuthenticated ? (user?.id ?? null) : null;

  const [items, setItems] = useState<SafeNotificationDto[]>([]);
  const [pagination, setPagination] = useState<NotificationPagination | null>(
    null
  );
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isLoadingList, setIsLoadingList] = useState<boolean>(false);
  const [isLoadingUnread, setIsLoadingUnread] = useState<boolean>(false);
  const [isMarkingAll, setIsMarkingAll] = useState<boolean>(false);
  const [pendingReadIds, setPendingReadIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activeFilters, setActiveFilters] =
    useState<ActiveFilterState>(DEFAULT_FILTERS);

  const mountedRef = useRef(true);
  const sessionEpochRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(activeUserId);
  const lastFetchedUserIdRef = useRef<string | null>(null);
  const unreadInFlightRef = useRef(false);
  const markAllInFlightRef = useRef(false);
  const pendingReadIdsRef = useRef<Set<string>>(new Set());
  const itemsRef = useRef<SafeNotificationDto[]>([]);
  const activeFiltersRef = useRef<ActiveFilterState>(DEFAULT_FILTERS);
  const unreadAbortRef = useRef<AbortController | null>(null);
  const listAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      unreadAbortRef.current?.abort();
      listAbortRef.current?.abort();
    };
  }, []);

  // Strict cross-account isolation: wipe cached notifications whenever the
  // authenticated user changes or logs out, and invalidate all in-flight fetches.
  useEffect(() => {
    if (activeUserIdRef.current === activeUserId) {
      return;
    }
    activeUserIdRef.current = activeUserId;
    sessionEpochRef.current += 1;
    unreadAbortRef.current?.abort();
    listAbortRef.current?.abort();
    unreadInFlightRef.current = false;
    markAllInFlightRef.current = false;
    pendingReadIdsRef.current.clear();
    itemsRef.current = [];
    activeFiltersRef.current = DEFAULT_FILTERS;

    setItems([]);
    setPagination(null);
    setUnreadCount(0);
    setIsLoadingList(false);
    setIsLoadingUnread(false);
    setIsMarkingAll(false);
    setPendingReadIds(new Set());
    setListError(null);
    setActionError(null);
    setActiveFilters(DEFAULT_FILTERS);
    lastFetchedUserIdRef.current = null;
  }, [activeUserId]);

  const refreshUnreadCount = useCallback(async () => {
    const userId = activeUserIdRef.current;
    if (!userId || unreadInFlightRef.current) return;

    const epoch = sessionEpochRef.current;
    unreadInFlightRef.current = true;
    const controller = new AbortController();
    unreadAbortRef.current = controller;
    if (mountedRef.current) {
      setIsLoadingUnread(true);
    }

    try {
      const res = await notificationApi.getUnreadCount(controller.signal);
      if (
        mountedRef.current &&
        sessionEpochRef.current === epoch &&
        typeof res.data?.unreadCount === "number"
      ) {
        setUnreadCount(res.data.unreadCount);
      }
    } catch {
      // Keep badge polling non-blocking; full Notification Center surfaces errors.
    } finally {
      if (unreadAbortRef.current === controller) {
        unreadAbortRef.current = null;
      }
      if (sessionEpochRef.current === epoch) {
        unreadInFlightRef.current = false;
        if (mountedRef.current) {
          setIsLoadingUnread(false);
        }
      }
    }
  }, []);

  const fetchNotifications = useCallback(
    async (params: ListNotificationsParams = {}) => {
      const userId = activeUserIdRef.current;
      if (!userId) {
        setItems([]);
        setPagination(null);
        setListError(null);
        return;
      }

      const nextFilters: ActiveFilterState = {
        page: params.page ?? activeFiltersRef.current.page ?? 1,
        limit:
          params.limit ??
          activeFiltersRef.current.limit ??
          DEFAULT_NOTIFICATION_PAGE_SIZE,
        ...(params.isRead !== undefined ? { isRead: params.isRead } : {}),
        ...(params.type !== undefined ? { type: params.type } : {}),
      };
      activeFiltersRef.current = nextFilters;
      setActiveFilters(nextFilters);

      // Cancel any superseded list request so older filters cannot win a race.
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      const epoch = sessionEpochRef.current;

      setIsLoadingList(true);
      setListError(null);

      try {
        const res = await notificationApi.list(nextFilters, controller.signal);
        if (
          mountedRef.current &&
          sessionEpochRef.current === epoch &&
          listAbortRef.current === controller &&
          res.data
        ) {
          itemsRef.current = res.data.items;
          setItems(res.data.items);
          setPagination(res.data.pagination);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (
          mountedRef.current &&
          sessionEpochRef.current === epoch &&
          listAbortRef.current === controller
        ) {
          setListError(
            mapNotificationErrorMessage(
              err,
              "Unable to load notifications. Please try again."
            )
          );
        }
      } finally {
        if (
          mountedRef.current &&
          sessionEpochRef.current === epoch &&
          listAbortRef.current === controller
        ) {
          listAbortRef.current = null;
          setIsLoadingList(false);
        }
      }
    },
    []
  );

  const markAsRead = useCallback(
    async (
      notificationId: string,
      options?: { wasUnread?: boolean }
    ): Promise<boolean> => {
      if (!activeUserIdRef.current) return false;
      if (pendingReadIdsRef.current.has(notificationId)) return false;

      const epoch = sessionEpochRef.current;
      pendingReadIdsRef.current.add(notificationId);
      setPendingReadIds(new Set(pendingReadIdsRef.current));
      setActionError(null);

      try {
        const res = await notificationApi.markAsRead(notificationId);
        if (!mountedRef.current || sessionEpochRef.current !== epoch) {
          return false;
        }
        const updated = res.data?.notification;
        if (updated) {
          const existing = itemsRef.current.find(
            (item) => item.id === notificationId
          );
          const knownUnread = existing
            ? !existing.isRead
            : options?.wasUnread === true;
          const transitionedToRead = knownUnread && updated.isRead;

          setItems((prev) => {
            const next = prev.map((item) =>
              item.id === notificationId ? updated : item
            );
            const filtered =
              activeFiltersRef.current.isRead === false
                ? next.filter((item) => !item.isRead)
                : next;
            itemsRef.current = filtered;
            return filtered;
          });

          if (transitionedToRead) {
            setUnreadCount((prev) => Math.max(0, prev - 1));
          } else if (!existing && options?.wasUnread === undefined) {
            void refreshUnreadCount();
          }
        }
        return true;
      } catch (err) {
        if (mountedRef.current && sessionEpochRef.current === epoch) {
          setActionError(
            mapNotificationErrorMessage(
              err,
              "Could not mark this notification as read. Please try again."
            )
          );
        }
        return false;
      } finally {
        if (sessionEpochRef.current === epoch) {
          pendingReadIdsRef.current.delete(notificationId);
          if (mountedRef.current) {
            setPendingReadIds(new Set(pendingReadIdsRef.current));
          }
        }
      }
    },
    [refreshUnreadCount]
  );

  const markAllAsRead = useCallback(async (): Promise<boolean> => {
    if (!activeUserIdRef.current || markAllInFlightRef.current) return false;

    const epoch = sessionEpochRef.current;
    markAllInFlightRef.current = true;
    setIsMarkingAll(true);
    setActionError(null);

    try {
      await notificationApi.markAllAsRead();
      if (!mountedRef.current || sessionEpochRef.current !== epoch) {
        return false;
      }
      const nowIso = new Date().toISOString();
      setItems((prev) => {
        const next =
          activeFiltersRef.current.isRead === false
            ? []
            : prev.map((item) =>
                item.isRead
                  ? item
                  : { ...item, isRead: true, readAt: item.readAt ?? nowIso }
              );
        itemsRef.current = next;
        return next;
      });
      setUnreadCount(0);
      if (activeFiltersRef.current.isRead === false) {
        setPagination((prev) =>
          prev
            ? {
                ...prev,
                total: 0,
                totalPages: 0,
                hasNextPage: false,
                hasPrevPage: false,
              }
            : null
        );
      }
      return true;
    } catch (err) {
      if (mountedRef.current && sessionEpochRef.current === epoch) {
        setActionError(
          mapNotificationErrorMessage(
            err,
            "Could not mark all notifications as read. Please try again."
          )
        );
      }
      return false;
    } finally {
      if (sessionEpochRef.current === epoch) {
        markAllInFlightRef.current = false;
        if (mountedRef.current) {
          setIsMarkingAll(false);
        }
      }
    }
  }, []);

  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  // Fetch unread count immediately on login/auth change and on route transitions.
  useEffect(() => {
    if (!activeUserId) return;
    lastFetchedUserIdRef.current = activeUserId;
    void refreshUnreadCount();
  }, [activeUserId, pathname, refreshUnreadCount]);

  // Visibility-aware light polling (never overlaps an in-flight request).
  useEffect(() => {
    if (!activeUserId || pollIntervalMs <= 0) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshUnreadCount();
      }
    }, pollIntervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshUnreadCount();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeUserId, pollIntervalMs, refreshUnreadCount]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      items,
      pagination,
      unreadCount,
      isLoadingList,
      isLoadingUnread,
      isMarkingAll,
      pendingReadIds,
      listError,
      actionError,
      activeFilters,
      fetchNotifications,
      refreshUnreadCount,
      markAsRead,
      markAllAsRead,
      clearActionError,
    }),
    [
      items,
      pagination,
      unreadCount,
      isLoadingList,
      isLoadingUnread,
      isMarkingAll,
      pendingReadIds,
      listError,
      actionError,
      activeFilters,
      fetchNotifications,
      refreshUnreadCount,
      markAsRead,
      markAllAsRead,
      clearActionError,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}
