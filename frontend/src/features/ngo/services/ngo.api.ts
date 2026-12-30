import { apiRequest, type ApiSuccessEnvelope } from "@/lib/api/api-client";
import type {
  AttendanceStatus,
  CreateCampaignPayload,
  CreateCampaignUpdatePayload,
  CreateExpensePayload,
  CreateImpactReportPayload,
  CreateNgoPayload,
  CreateOpportunityPayload,
  CreateRequirementPayload,
  CreateResourceListingPayload,
  CreateShiftPayload,
  NgoVerificationDetailsDto,
  PaginatedResult,
  SafeCampaignUpdateDto,
  SafeMembershipDto,
  TenantCampaignDto,
  TenantDonationDto,
  TenantExpenseDto,
  TenantImpactReportDto,
  TenantNgoDto,
  TenantOpportunityDto,
  TenantRegistrationDto,
  TenantRequirementDto,
  TenantResourceListingDto,
  TenantResourceRequestDto,
  TenantResourceTransferDto,
  TenantShiftDto,
  UpdateCampaignPayload,
  UpdateNgoPayload,
} from "../types/ngo.types";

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
 * Typed client for all Module 4 NGO Admin endpoints under `/api/v1/ngos/:ngoId/*`.
 */
export const ngoApi = {
  // Memberships & NGO Profile / Verification
  listMyMemberships(): Promise<
    ApiSuccessEnvelope<{ memberships: SafeMembershipDto[] }>
  > {
    return apiRequest("/me/memberships", { method: "GET", withAuth: true });
  },

  createNgo(
    payload: CreateNgoPayload
  ): Promise<ApiSuccessEnvelope<{ ngo: TenantNgoDto; membership: SafeMembershipDto }>> {
    return apiRequest("/ngos", {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  getNgo(ngoId: string): Promise<ApiSuccessEnvelope<{ ngo: TenantNgoDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}`, {
      method: "GET",
      withAuth: true,
    });
  },

  updateNgo(
    ngoId: string,
    payload: UpdateNgoPayload
  ): Promise<ApiSuccessEnvelope<{ ngo: TenantNgoDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}`, {
      method: "PATCH",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  getVerification(
    ngoId: string
  ): Promise<ApiSuccessEnvelope<{ verification: NgoVerificationDetailsDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/verification`, {
      method: "GET",
      withAuth: true,
    });
  },

  submitVerificationDocs(
    ngoId: string,
    documents: Array<{ docType: string; fileUrl: string }>
  ): Promise<ApiSuccessEnvelope<{ verification: NgoVerificationDetailsDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/verification`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: { documents },
    });
  },

  // Campaigns & Updates
  listCampaigns(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string; category?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantCampaignDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  getCampaign(
    ngoId: string,
    campaignId: string
  ): Promise<
    ApiSuccessEnvelope<{
      campaign: TenantCampaignDto;
      updates: SafeCampaignUpdateDto[];
    }>
  > {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}`,
      { method: "GET", withAuth: true }
    );
  },

  createCampaign(
    ngoId: string,
    payload: CreateCampaignPayload
  ): Promise<ApiSuccessEnvelope<{ campaign: TenantCampaignDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/campaigns`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  updateCampaign(
    ngoId: string,
    campaignId: string,
    payload: UpdateCampaignPayload
  ): Promise<ApiSuccessEnvelope<{ campaign: TenantCampaignDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  submitCampaign(
    ngoId: string,
    campaignId: string
  ): Promise<ApiSuccessEnvelope<{ campaign: TenantCampaignDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}/submit`,
      { method: "POST", withAuth: true, retryOnUnauthorized: false }
    );
  },

  publishCampaign(
    ngoId: string,
    campaignId: string
  ): Promise<ApiSuccessEnvelope<{ campaign: TenantCampaignDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}/publish`,
      { method: "POST", withAuth: true, retryOnUnauthorized: false }
    );
  },

  closeCampaign(
    ngoId: string,
    campaignId: string,
    status: "COMPLETED" | "CANCELLED"
  ): Promise<ApiSuccessEnvelope<{ campaign: TenantCampaignDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}/close`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { status },
      }
    );
  },

  createCampaignUpdate(
    ngoId: string,
    campaignId: string,
    payload: CreateCampaignUpdatePayload
  ): Promise<ApiSuccessEnvelope<{ update: SafeCampaignUpdateDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}/updates`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  // Donations
  listDonations(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string; campaignId?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantDonationDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/donations${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  // Volunteer Opportunities, Shifts, Registrations, Attendance
  listOpportunities(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantOpportunityDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/opportunities${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createOpportunity(
    ngoId: string,
    payload: CreateOpportunityPayload
  ): Promise<ApiSuccessEnvelope<{ opportunity: TenantOpportunityDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/opportunities`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  updateOpportunity(
    ngoId: string,
    opportunityId: string,
    payload: Partial<CreateOpportunityPayload>
  ): Promise<ApiSuccessEnvelope<{ opportunity: TenantOpportunityDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/opportunities/${encodeURIComponent(opportunityId)}`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  listOpportunityShifts(
    opportunityId: string
  ): Promise<ApiSuccessEnvelope<{ items: TenantShiftDto[] }>> {
    return apiRequest(
      `/opportunities/${encodeURIComponent(opportunityId)}/shifts`,
      { method: "GET" }
    );
  },

  createShift(
    ngoId: string,
    opportunityId: string,
    payload: CreateShiftPayload
  ): Promise<ApiSuccessEnvelope<{ shift: TenantShiftDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/opportunities/${encodeURIComponent(opportunityId)}/shifts`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  listRegistrations(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string; shiftId?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantRegistrationDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/registrations${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  updateRegistrationStatus(
    ngoId: string,
    registrationId: string,
    status: "APPROVED" | "REJECTED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
    reason?: string
  ): Promise<ApiSuccessEnvelope<{ registration: TenantRegistrationDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/registrations/${encodeURIComponent(registrationId)}`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: reason?.trim() ? { status, reason: reason.trim() } : { status },
      }
    );
  },

  recordAttendance(
    ngoId: string,
    registrationId: string,
    payload: {
      status: AttendanceStatus;
      hoursLogged: number;
      notes?: string;
    }
  ): Promise<ApiSuccessEnvelope<{ attendance: Record<string, unknown> }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/registrations/${encodeURIComponent(registrationId)}/attendance`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  // Requirements
  listRequirements(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string; category?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantRequirementDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/requirements${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createRequirement(
    ngoId: string,
    payload: CreateRequirementPayload
  ): Promise<ApiSuccessEnvelope<{ requirement: TenantRequirementDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/requirements`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  updateRequirement(
    ngoId: string,
    requirementId: string,
    payload: {
      requiredQuantity?: number;
      onHandQuantity?: number;
      urgency?: string;
      description?: string;
      status?: "CANCELLED" | "EXPIRED";
    }
  ): Promise<ApiSuccessEnvelope<{ requirement: TenantRequirementDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/requirements/${encodeURIComponent(requirementId)}`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  // Surplus Listings, Requests & Transfers
  listResourceListings(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantResourceListingDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-listings${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  listPublicResourceListings(
    params: { page?: number; limit?: number; category?: string; city?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantResourceListingDto>>> {
    return apiRequest(`/resource-listings${buildQuery(params)}`, {
      method: "GET",
    });
  },

  createResourceListing(
    ngoId: string,
    payload: CreateResourceListingPayload
  ): Promise<ApiSuccessEnvelope<{ listing: TenantResourceListingDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/resource-listings`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  updateResourceListing(
    ngoId: string,
    listingId: string,
    payload: { description?: string; totalQuantity?: number; status?: "WITHDRAWN" | "EXPIRED" }
  ): Promise<ApiSuccessEnvelope<{ listing: TenantResourceListingDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-listings/${encodeURIComponent(listingId)}`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  listResourceRequests(
    ngoId: string,
    params: { page?: number; limit?: number; approvalStatus?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantResourceRequestDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-requests${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createResourceRequest(
    ngoId: string,
    payload: {
      resourceListingId: string;
      requestedQuantity: number;
      linkedRequirementId?: string;
      justification?: string;
    }
  ): Promise<ApiSuccessEnvelope<{ request: TenantResourceRequestDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/resource-requests`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  decideResourceRequest(
    ngoId: string,
    requestId: string,
    decision: "APPROVED" | "REJECTED",
    decisionNotes?: string
  ): Promise<ApiSuccessEnvelope<{ request: TenantResourceRequestDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-requests/${encodeURIComponent(requestId)}/decide`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { decision, ...(decisionNotes ? { decisionNotes } : {}) },
      }
    );
  },

  listResourceTransfers(
    ngoId: string,
    params: { page?: number; limit?: number; status?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantResourceTransferDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-transfers${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  updateTransferStatus(
    ngoId: string,
    transferId: string,
    status: "IN_TRANSIT" | "DELIVERED" | "CANCELLED",
    trackingNotes?: string
  ): Promise<ApiSuccessEnvelope<{ transfer: TenantResourceTransferDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-transfers/${encodeURIComponent(transferId)}/status`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { status, ...(trackingNotes ? { trackingNotes } : {}) },
      }
    );
  },

  confirmTransfer(
    ngoId: string,
    transferId: string,
    trackingNotes?: string
  ): Promise<ApiSuccessEnvelope<{ transfer: TenantResourceTransferDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-transfers/${encodeURIComponent(transferId)}/confirm`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: trackingNotes ? { trackingNotes } : {},
      }
    );
  },

  // Expenses
  listExpenses(
    ngoId: string,
    params: { page?: number; limit?: number; campaignId?: string; verificationStatus?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantExpenseDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/expenses${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createExpense(
    ngoId: string,
    campaignId: string,
    payload: CreateExpensePayload
  ): Promise<ApiSuccessEnvelope<{ expense: TenantExpenseDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/campaigns/${encodeURIComponent(campaignId)}/expenses`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  voidExpense(
    ngoId: string,
    expenseId: string,
    voidReason: string
  ): Promise<ApiSuccessEnvelope<{ expense: TenantExpenseDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/expenses/${encodeURIComponent(expenseId)}/void`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { voidReason },
      }
    );
  },

  // Impact Reports
  listImpactReports(
    ngoId: string,
    params: { page?: number; limit?: number; campaignId?: string; verificationStatus?: string } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantImpactReportDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/impact-reports${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createImpactReport(
    ngoId: string,
    payload: CreateImpactReportPayload
  ): Promise<ApiSuccessEnvelope<{ report: TenantImpactReportDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/impact-reports`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  submitImpactReport(
    ngoId: string,
    reportId: string
  ): Promise<ApiSuccessEnvelope<{ report: TenantImpactReportDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/impact-reports/${encodeURIComponent(reportId)}/submit`,
      { method: "POST", withAuth: true, retryOnUnauthorized: false }
    );
  },

  getUnreadNotificationCount(): Promise<
    ApiSuccessEnvelope<{ unreadCount: number }>
  > {
    return apiRequest("/notifications/unread-count", {
      method: "GET",
      withAuth: true,
    });
  },
};
