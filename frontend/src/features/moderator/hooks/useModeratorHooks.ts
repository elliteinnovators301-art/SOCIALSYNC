"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { moderatorApi } from "../services/moderator.api";
import type {
  ModerationActivityState,
  ModerationMetricState,
  ModerationQueueKey,
} from "../types/moderator.types";

const INITIAL_METRICS: Record<ModerationQueueKey, ModerationMetricState> = {
  ngos: { key: "ngos", count: null, loading: true, error: null },
  campaigns: { key: "campaigns", count: null, loading: true, error: null },
  fulfillments: {
    key: "fulfillments",
    count: null,
    loading: true,
    error: null,
  },
  expenses: { key: "expenses", count: null, loading: true, error: null },
  impactReports: {
    key: "impactReports",
    count: null,
    loading: true,
    error: null,
  },
};

const INITIAL_ACTIVITY: ModerationActivityState = {
  items: [],
  total: 0,
  loading: true,
  error: null,
};

function extractTotal(
  settled: PromiseSettledResult<{ data?: { pagination?: { total?: number } } }>
): { count: number | null; error: string | null } {
  if (settled.status === "rejected") {
    return { count: null, error: mapErrorToUserMessage(settled.reason) };
  }
  const total = settled.value.data?.pagination?.total;
  if (typeof total !== "number" || !Number.isFinite(total)) {
    return { count: null, error: "Count unavailable from API response." };
  }
  return { count: total, error: null };
}

/**
 * Fetches exact pending counts via `limit=1` pagination totals and recent
 * platform audit activity independently so a single endpoint failure never
 * blocks unrelated dashboard sections.
 */
export function useModeratorDashboard(activityLimit = 8) {
  const [metrics, setMetrics] =
    useState<Record<ModerationQueueKey, ModerationMetricState>>(INITIAL_METRICS);
  const [activity, setActivity] =
    useState<ModerationActivityState>(INITIAL_ACTIVITY);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;
    setIsRefreshing(true);

    setMetrics({
      ngos: { key: "ngos", count: null, loading: true, error: null },
      campaigns: { key: "campaigns", count: null, loading: true, error: null },
      fulfillments: {
        key: "fulfillments",
        count: null,
        loading: true,
        error: null,
      },
      expenses: { key: "expenses", count: null, loading: true, error: null },
      impactReports: {
        key: "impactReports",
        count: null,
        loading: true,
        error: null,
      },
    });
    setActivity((prev) => ({ ...prev, loading: true, error: null }));

    const [
      ngosRes,
      campaignsRes,
      fulfillmentsRes,
      expensesRes,
      impactReportsRes,
      auditRes,
    ] = await Promise.allSettled([
      moderatorApi.listNgos({
        page: 1,
        limit: 1,
        verificationStatus: "PENDING",
      }),
      moderatorApi.listCampaigns({
        page: 1,
        limit: 1,
        status: "PENDING_APPROVAL",
      }),
      moderatorApi.listFulfillments({
        page: 1,
        limit: 1,
        verificationStatus: "PENDING",
      }),
      moderatorApi.listExpenses({
        page: 1,
        limit: 1,
        verificationStatus: "PENDING",
      }),
      moderatorApi.listImpactReports({
        page: 1,
        limit: 1,
        verificationStatus: "PENDING",
      }),
      moderatorApi.listAuditLogs({
        page: 1,
        limit: activityLimit,
        sortBy: "timestamp",
        sortOrder: "desc",
      }),
    ]);

    if (requestIdRef.current !== reqId) return;

    const ngoMetric = extractTotal(ngosRes);
    const campMetric = extractTotal(campaignsRes);
    const fulMetric = extractTotal(fulfillmentsRes);
    const expMetric = extractTotal(expensesRes);
    const impMetric = extractTotal(impactReportsRes);

    setMetrics({
      ngos: { key: "ngos", loading: false, ...ngoMetric },
      campaigns: { key: "campaigns", loading: false, ...campMetric },
      fulfillments: { key: "fulfillments", loading: false, ...fulMetric },
      expenses: { key: "expenses", loading: false, ...expMetric },
      impactReports: { key: "impactReports", loading: false, ...impMetric },
    });

    if (auditRes.status === "rejected") {
      setActivity({
        items: [],
        total: 0,
        loading: false,
        error: mapErrorToUserMessage(auditRes.reason),
      });
    } else if (auditRes.value.data) {
      setActivity({
        items: auditRes.value.data.items,
        total: auditRes.value.data.pagination.total,
        loading: false,
        error: null,
      });
    } else {
      setActivity({
        items: [],
        total: 0,
        loading: false,
        error: "Audit activity unavailable from API response.",
      });
    }

    setIsRefreshing(false);
  }, [activityLimit]);

  useEffect(() => {
    void load();
    return () => {
      requestIdRef.current += 1;
    };
  }, [load]);

  const anyLoading =
    Object.values(metrics).some((m) => m.loading) || activity.loading;

  return { metrics, activity, anyLoading, isRefreshing, refresh: load };
}

/** Non-blocking unread notification count indicator for Moderator workspace. */
export function useModeratorUnreadCount(enabled = true): number {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    moderatorApi
      .getUnreadNotificationCount()
      .then((res) => {
        if (active && typeof res.data?.unreadCount === "number") {
          setUnreadCount(res.data.unreadCount);
        }
      })
      .catch(() => {
        // Non-blocking badge: never disrupt moderator workspace.
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  return unreadCount;
}
