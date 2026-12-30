import { apiRequest, type ApiSuccessEnvelope } from "@/lib/api/api-client";
import type {
  ListOpportunitiesParams,
  OpportunityDetailResult,
  UpsertVolunteerProfilePayload,
  VolunteerAttendancePage,
  VolunteerOpportunitiesPage,
  VolunteerProfileDto,
  VolunteerRegistrationDto,
  VolunteerRegistrationsPage,
  VolunteerShiftDto,
} from "../types/volunteer.types";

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
 * Typed wrappers around `/api/v1` volunteer & public opportunity endpoints.
 * Reuses the shared in-memory Bearer token API client (never stores secrets).
 */
export const volunteerApi = {
  listOpportunities(
    params: ListOpportunitiesParams = {}
  ): Promise<ApiSuccessEnvelope<VolunteerOpportunitiesPage>> {
    return apiRequest<VolunteerOpportunitiesPage>(
      `/opportunities${buildQuery({
        page: params.page,
        limit: params.limit,
        city: params.city || undefined,
        skill: params.skill || undefined,
        sortBy: params.sortBy,
        sortOrder: params.sortOrder,
      })}`,
      { method: "GET" }
    );
  },

  getOpportunity(
    opportunityId: string
  ): Promise<ApiSuccessEnvelope<OpportunityDetailResult>> {
    return apiRequest<OpportunityDetailResult>(
      `/opportunities/${encodeURIComponent(opportunityId)}`,
      { method: "GET" }
    );
  },

  listOpportunityShifts(
    opportunityId: string
  ): Promise<ApiSuccessEnvelope<{ items: VolunteerShiftDto[] }>> {
    return apiRequest<{ items: VolunteerShiftDto[] }>(
      `/opportunities/${encodeURIComponent(opportunityId)}/shifts`,
      { method: "GET" }
    );
  },

  getMyProfile(): Promise<ApiSuccessEnvelope<{ profile: VolunteerProfileDto }>> {
    return apiRequest<{ profile: VolunteerProfileDto }>(
      "/volunteers/me/profile",
      {
        method: "GET",
        withAuth: true,
      }
    );
  },

  upsertMyProfile(
    payload: UpsertVolunteerProfilePayload
  ): Promise<ApiSuccessEnvelope<{ profile: VolunteerProfileDto }>> {
    return apiRequest<{ profile: VolunteerProfileDto }>(
      "/volunteers/me/profile",
      {
        method: "PUT",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  registerForShift(
    opportunityId: string,
    shiftId: string,
    initialStatus: "PENDING" | "APPROVED" = "APPROVED"
  ): Promise<ApiSuccessEnvelope<{ registration: VolunteerRegistrationDto }>> {
    return apiRequest<{ registration: VolunteerRegistrationDto }>(
      `/opportunities/${encodeURIComponent(opportunityId)}/shifts/${encodeURIComponent(shiftId)}/register`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { initialStatus },
      }
    );
  },

  listMyRegistrations(
    params: { page?: number; limit?: number; sortBy?: "applicationDate" | "status"; sortOrder?: "asc" | "desc" } = {}
  ): Promise<ApiSuccessEnvelope<VolunteerRegistrationsPage>> {
    return apiRequest<VolunteerRegistrationsPage>(
      `/volunteers/me/registrations${buildQuery(params)}`,
      {
        method: "GET",
        withAuth: true,
      }
    );
  },

  withdrawRegistration(
    registrationId: string,
    reason?: string
  ): Promise<ApiSuccessEnvelope<{ registration: VolunteerRegistrationDto }>> {
    return apiRequest<{ registration: VolunteerRegistrationDto }>(
      `/volunteers/me/registrations/${encodeURIComponent(registrationId)}/withdraw`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: reason?.trim() ? { reason: reason.trim() } : {},
      }
    );
  },

  listMyAttendance(
    params: { page?: number; limit?: number; sortBy?: "verifiedAt" | "status"; sortOrder?: "asc" | "desc" } = {}
  ): Promise<ApiSuccessEnvelope<VolunteerAttendancePage>> {
    return apiRequest<VolunteerAttendancePage>(
      `/volunteers/me/attendance${buildQuery(params)}`,
      {
        method: "GET",
        withAuth: true,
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
