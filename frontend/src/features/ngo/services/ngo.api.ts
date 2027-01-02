import { apiRequest, type ApiSuccessEnvelope } from "@/lib/api/api-client";
import type {
  AcceptInvitationResponse,
  AttendanceStatus,
  CancelResourceRequestResponse,
  CreateCampaignPayload,
  CreateCampaignUpdatePayload,
  CreateContributionPayload,
  CreateExpensePayload,
  CreateFulfillmentPayload,
  CreateImpactReportPayload,
  CreateInvitationResponse,
  CreateNgoPayload,
  CreateOpportunityPayload,
  CreateRequirementPayload,
  CreateResourceListingPayload,
  CreateShiftPayload,
  EligibleDonationOptionDto,
  EligibleRequirementOptionDto,
  NgoInvitableRole,
  NgoVerificationDetailsDto,
  PaginatedResult,
  SafeCampaignUpdateDto,
  SafeInvitationDto,
  SafeMembershipDto,
  TenantCampaignDto,
  TenantContributionDto,
  TenantDonationDto,
  TenantExpenseDto,
  TenantFulfillmentDto,
  TenantImpactReportDto,
  TenantMemberDto,
  TenantNgoDto,
  TenantOpportunityDto,
  TenantRegistrationDto,
  TenantRequirementDto,
  TenantResourceListingDto,
  TenantResourceRequestDto,
  TenantResourceTransferDto,
  TenantShiftDto,
  UpdateCampaignPayload,
  UpdateContributionStatusPayload,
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

  listEligibleDonationOptions(
    ngoId: string
  ): Promise<ApiSuccessEnvelope<{ items: EligibleDonationOptionDto[] }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/donations/eligible-options`,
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
    ngoIdOrOppId: string,
    opportunityId?: string
  ): Promise<ApiSuccessEnvelope<{ items: TenantShiftDto[] }>> {
    const path = opportunityId
      ? `/ngos/${encodeURIComponent(ngoIdOrOppId)}/opportunities/${encodeURIComponent(opportunityId)}/shifts`
      : `/opportunities/${encodeURIComponent(ngoIdOrOppId)}/shifts`;
    return apiRequest(path, {
      method: "GET",
      ...(opportunityId ? { withAuth: true } : {}),
    });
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

  listEligibleRequirementOptions(
    ngoId: string
  ): Promise<ApiSuccessEnvelope<{ items: EligibleRequirementOptionDto[] }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/requirements/eligible-options`,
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

  cancelResourceRequest(
    ngoId: string,
    requestId: string
  ): Promise<ApiSuccessEnvelope<CancelResourceRequestResponse>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/resource-requests/${encodeURIComponent(requestId)}/cancel`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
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

  // Contributions & Requirement Fulfillments
  createContribution(
    ngoId: string,
    payload: CreateContributionPayload
  ): Promise<ApiSuccessEnvelope<{ contribution: TenantContributionDto }>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/contributions`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  updateContributionStatus(
    ngoId: string,
    contributionId: string,
    payload: UpdateContributionStatusPayload
  ): Promise<ApiSuccessEnvelope<{ contribution: TenantContributionDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/contributions/${encodeURIComponent(contributionId)}/status`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  listContributions(
    ngoId: string,
    params: {
      page?: number;
      limit?: number;
      requirementId?: string;
      status?: string;
      contributionType?: string;
    } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantContributionDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/contributions${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  listFulfillments(
    ngoId: string,
    params: {
      page?: number;
      limit?: number;
      verificationStatus?: string;
      requirementId?: string;
    } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantFulfillmentDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/fulfillments${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createFulfillment(
    ngoId: string,
    requirementId: string,
    payload: CreateFulfillmentPayload
  ): Promise<ApiSuccessEnvelope<{ fulfillment: Record<string, unknown> }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/requirements/${encodeURIComponent(requirementId)}/fulfillments`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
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

  // Team Members & Invitations
  listMembers(
    ngoId: string,
    params: { page?: number; limit?: number } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<TenantMemberDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/members${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  updateMemberRole(
    ngoId: string,
    membershipId: string,
    payload: { newRole: NgoInvitableRole; expectedVersion: number }
  ): Promise<ApiSuccessEnvelope<{ membership: SafeMembershipDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/members/${encodeURIComponent(membershipId)}/role`,
      {
        method: "PATCH",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  suspendMember(
    ngoId: string,
    membershipId: string,
    payload: { expectedVersion: number; reason?: string }
  ): Promise<ApiSuccessEnvelope<{ membership: SafeMembershipDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/members/${encodeURIComponent(membershipId)}/suspend`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  revokeMember(
    ngoId: string,
    membershipId: string,
    payload: { expectedVersion: number; reason?: string }
  ): Promise<ApiSuccessEnvelope<{ membership: SafeMembershipDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/members/${encodeURIComponent(membershipId)}`,
      {
        method: "DELETE",
        withAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      }
    );
  },

  transferOwnership(
    ngoId: string,
    targetMemberUserId: string
  ): Promise<
    ApiSuccessEnvelope<{
      newOwner: SafeMembershipDto;
      previousOwner: SafeMembershipDto;
    }>
  > {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/ownership/transfer`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: { targetMemberUserId },
      }
    );
  },

  listInvitations(
    ngoId: string,
    params: { page?: number; limit?: number } = {}
  ): Promise<ApiSuccessEnvelope<PaginatedResult<SafeInvitationDto>>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/invitations${buildQuery(params)}`,
      { method: "GET", withAuth: true }
    );
  },

  createInvitation(
    ngoId: string,
    payload: { email: string; role: NgoInvitableRole }
  ): Promise<ApiSuccessEnvelope<CreateInvitationResponse>> {
    return apiRequest(`/ngos/${encodeURIComponent(ngoId)}/invitations`, {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: payload,
    });
  },

  reissueInvitation(
    ngoId: string,
    invitationId: string
  ): Promise<ApiSuccessEnvelope<CreateInvitationResponse>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/invitations/${encodeURIComponent(invitationId)}/reissue`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
      }
    );
  },

  revokeInvitation(
    ngoId: string,
    invitationId: string,
    reason?: string
  ): Promise<ApiSuccessEnvelope<{ invitation: SafeInvitationDto }>> {
    return apiRequest(
      `/ngos/${encodeURIComponent(ngoId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: reason ? { reason } : {},
      }
    );
  },

  acceptInvitation(
    token: string
  ): Promise<ApiSuccessEnvelope<AcceptInvitationResponse>> {
    return apiRequest("/invitations/accept", {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: { token },
    });
  },
};
