import type { UserRole } from "@/features/auth/types/auth.types";
import { apiRequest, type ApiSuccessEnvelope } from "@/lib/api/api-client";
import type {
  CampaignStatus,
  VerificationStatus,
} from "@/types/public.types";
import type {
  AccountStatus,
  AdminUserDto,
  AdminUsersPage,
  DecideCampaignPayload,
  DecideNgoVerificationPayload,
  ExpenseVerificationStatus,
  FulfillmentVerificationStatus,
  ImpactReportModerationStatus,
  ModerationCampaignDetailResult,
  ModerationCampaignListItem,
  ModerationCampaignsPage,
  ModerationExpenseReceiptDto,
  ModerationExpensesPage,
  ModerationFulfillmentsPage,
  ModerationImpactReportsPage,
  ModerationNgosPage,
  NgoVerificationDetailsDto,
  PlatformAuditLogsPage,
  UpdateUserRolePayload,
  UpdateUserStatusPayload,
  VerifyExpensePayload,
  VerifyFulfillmentPayload,
  VerifyImpactReportPayload,
} from "../types/moderator.types";

function buildQuery(
  params: Record<string, string | number | undefined>
): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && String(v).trim() !== "") {
      sp.set(k, String(v).trim());
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

/**
 * Typed wrappers around existing `/api/v1/moderation/*` and `/api/v1/admin/*`
 * endpoints. Reuses the shared API client (in-memory Bearer token + single-flight
 * refresh) without duplicating auth or token logic.
 */
export const moderatorApi = {
  listNgos(
    params: {
      page?: number;
      limit?: number;
      verificationStatus?: VerificationStatus;
      city?: string;
      sortBy?: "createdAt" | "organizationName" | "verificationStatus";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<ModerationNgosPage>> {
    return apiRequest<ModerationNgosPage>(
      `/moderation/ngos${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  getNgo(
    ngoId: string
  ): Promise<ApiSuccessEnvelope<{ verification: NgoVerificationDetailsDto }>> {
    return apiRequest<{ verification: NgoVerificationDetailsDto }>(
      `/moderation/ngos/${encodeURIComponent(ngoId)}`,
      { method: "GET", withAuth: true }
    );
  },

  decideNgoVerification(
    ngoId: string,
    payload: DecideNgoVerificationPayload
  ): Promise<ApiSuccessEnvelope<{ verification: NgoVerificationDetailsDto }>> {
    return apiRequest<{ verification: NgoVerificationDetailsDto }>(
      `/moderation/ngos/${encodeURIComponent(ngoId)}/verify`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  listCampaigns(
    params: {
      page?: number;
      limit?: number;
      status?: CampaignStatus;
      sortBy?: "createdAt" | "submittedAt" | "status";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<ModerationCampaignsPage>> {
    return apiRequest<ModerationCampaignsPage>(
      `/moderation/campaigns${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  getCampaign(
    campaignId: string
  ): Promise<ApiSuccessEnvelope<ModerationCampaignDetailResult>> {
    return apiRequest<ModerationCampaignDetailResult>(
      `/moderation/campaigns/${encodeURIComponent(campaignId)}`,
      { method: "GET", withAuth: true }
    );
  },

  decideCampaign(
    campaignId: string,
    payload: DecideCampaignPayload
  ): Promise<ApiSuccessEnvelope<{ campaign: ModerationCampaignListItem }>> {
    return apiRequest<{ campaign: ModerationCampaignListItem }>(
      `/moderation/campaigns/${encodeURIComponent(campaignId)}/decide`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  listFulfillments(
    params: {
      page?: number;
      limit?: number;
      verificationStatus?: FulfillmentVerificationStatus;
      requirementId?: string;
      ngoProfileId?: string;
      sortBy?: "fulfillmentDate" | "createdAt" | "verificationStatus";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<ModerationFulfillmentsPage>> {
    return apiRequest<ModerationFulfillmentsPage>(
      `/moderation/fulfillments${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  verifyFulfillment(
    fulfillmentId: string,
    payload: VerifyFulfillmentPayload
  ): Promise<ApiSuccessEnvelope<Record<string, unknown>>> {
    const body: VerifyFulfillmentPayload = payload.notes?.trim()
      ? { decision: payload.decision, notes: payload.notes.trim() }
      : { decision: payload.decision };
    return apiRequest<Record<string, unknown>>(
      `/moderation/fulfillments/${encodeURIComponent(fulfillmentId)}/verify`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body,
      }
    );
  },

  listExpenses(
    params: {
      page?: number;
      limit?: number;
      verificationStatus?: ExpenseVerificationStatus;
      ngoProfileId?: string;
      campaignId?: string;
      sortBy?: "expenseDate" | "amountMinor" | "createdAt" | "verificationStatus";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<ModerationExpensesPage>> {
    return apiRequest<ModerationExpensesPage>(
      `/moderation/expenses${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  getExpenseReceipt(
    expenseId: string
  ): Promise<ApiSuccessEnvelope<ModerationExpenseReceiptDto>> {
    return apiRequest<ModerationExpenseReceiptDto>(
      `/moderation/expenses/${encodeURIComponent(expenseId)}/receipt`,
      { method: "GET", withAuth: true }
    );
  },

  verifyExpense(
    expenseId: string,
    payload: VerifyExpensePayload
  ): Promise<ApiSuccessEnvelope<{ expense: Record<string, unknown> }>> {
    return apiRequest<{ expense: Record<string, unknown> }>(
      `/moderation/expenses/${encodeURIComponent(expenseId)}/verify`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { decision: payload.decision },
      }
    );
  },

  listImpactReports(
    params: {
      page?: number;
      limit?: number;
      verificationStatus?: ImpactReportModerationStatus;
      ngoProfileId?: string;
      campaignId?: string;
      sortBy?: "createdAt" | "publishedAt" | "verificationStatus";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<ModerationImpactReportsPage>> {
    return apiRequest<ModerationImpactReportsPage>(
      `/moderation/impact-reports${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  verifyImpactReport(
    reportId: string,
    payload: VerifyImpactReportPayload
  ): Promise<ApiSuccessEnvelope<{ report: Record<string, unknown> }>> {
    return apiRequest<{ report: Record<string, unknown> }>(
      `/moderation/impact-reports/${encodeURIComponent(reportId)}/verify`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { decision: payload.decision },
      }
    );
  },

  listAuditLogs(
    params: {
      page?: number;
      limit?: number;
      action?: string;
      entityType?: string;
      ngoProfileId?: string;
      sortBy?: "timestamp";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<PlatformAuditLogsPage>> {
    return apiRequest<PlatformAuditLogsPage>(
      `/admin/audit-logs${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  listUsers(
    params: {
      page?: number;
      limit?: number;
      role?: UserRole;
      accountStatus?: AccountStatus;
      sortBy?: "createdAt" | "email" | "fullName";
      sortOrder?: "asc" | "desc";
    } = {}
  ): Promise<ApiSuccessEnvelope<AdminUsersPage>> {
    return apiRequest<AdminUsersPage>(`/admin/users${buildQuery(params)}`, {
      method: "GET",
      withAuth: true,
    });
  },

  updateUserStatus(
    userId: string,
    payload: UpdateUserStatusPayload
  ): Promise<ApiSuccessEnvelope<{ user: AdminUserDto }>> {
    const body: UpdateUserStatusPayload = payload.reason?.trim()
      ? { accountStatus: payload.accountStatus, reason: payload.reason.trim() }
      : { accountStatus: payload.accountStatus };
    return apiRequest<{ user: AdminUserDto }>(
      `/admin/users/${encodeURIComponent(userId)}/status`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body,
      }
    );
  },

  updateUserRole(
    userId: string,
    payload: UpdateUserRolePayload
  ): Promise<ApiSuccessEnvelope<{ user: AdminUserDto }>> {
    const body: UpdateUserRolePayload = payload.reason?.trim()
      ? { role: payload.role, reason: payload.reason.trim() }
      : { role: payload.role };
    return apiRequest<{ user: AdminUserDto }>(
      `/admin/users/${encodeURIComponent(userId)}/role`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body,
      }
    );
  },

  getUnreadNotificationCount(): Promise<
    ApiSuccessEnvelope<{ unreadCount: number }>
  > {
    return apiRequest<{ unreadCount: number }>("/notifications/unread-count", {
      method: "GET",
      withAuth: true,
    });
  },
};
