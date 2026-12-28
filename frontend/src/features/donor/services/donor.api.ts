import { apiRequest, type ApiSuccessEnvelope } from "@/lib/api/api-client";
import type {
  CreateSandboxDonationPayload,
  CreateSandboxDonationResult,
  DonorDonationDto,
  DonorDonationSummary,
  DonorDonationsPage,
  DonorRequirementsPage,
  ListMyDonationsParams,
} from "../types/donor.types";

function buildQuery(params: Record<string, string | number | undefined>): string {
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
 * Exact wrappers around existing `/api/v1` donor & public endpoints.
 * Uses the shared in-memory Bearer token API client (never stores secrets).
 */
export const donorApi = {
  getMySummary(): Promise<
    ApiSuccessEnvelope<{ summary: DonorDonationSummary }>
  > {
    return apiRequest<{ summary: DonorDonationSummary }>(
      "/donations/me/summary",
      {
        method: "GET",
        withAuth: true,
      }
    );
  },

  listMyDonations(
    params: ListMyDonationsParams = {}
  ): Promise<ApiSuccessEnvelope<DonorDonationsPage>> {
    return apiRequest<DonorDonationsPage>(
      `/donations/me${buildQuery({
        page: params.page,
        limit: params.limit,
        status: params.status || undefined,
        campaignId: params.campaignId || undefined,
        fromDate: params.fromDate || undefined,
        toDate: params.toDate || undefined,
        sortBy: params.sortBy,
        sortOrder: params.sortOrder,
      })}`,
      {
        method: "GET",
        withAuth: true,
      }
    );
  },

  getMyDonation(
    donationId: string
  ): Promise<ApiSuccessEnvelope<{ donation: DonorDonationDto }>> {
    return apiRequest<{ donation: DonorDonationDto }>(
      `/donations/${encodeURIComponent(donationId)}`,
      {
        method: "GET",
        withAuth: true,
      }
    );
  },

  createSandboxDonation(
    campaignId: string,
    payload: CreateSandboxDonationPayload,
    idempotencyKey: string
  ): Promise<ApiSuccessEnvelope<CreateSandboxDonationResult>> {
    return apiRequest<CreateSandboxDonationResult>(
      `/campaigns/${encodeURIComponent(campaignId)}/donations`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
        body: payload,
      }
    );
  },

  listRequirements(params: {
    page?: number;
    limit?: number;
    category?: string;
    urgency?: string;
    city?: string;
    sortBy?: "urgency" | "shortageQuantity" | "requiredByDate" | "createdAt";
    sortOrder?: "asc" | "desc";
  } = {}): Promise<ApiSuccessEnvelope<DonorRequirementsPage>> {
    return apiRequest<DonorRequirementsPage>(
      `/requirements${buildQuery(params)}`,
      { method: "GET" }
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
