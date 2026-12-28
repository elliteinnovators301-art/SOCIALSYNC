import { apiRequest, type ApiSuccessEnvelope } from "./api-client";
import type {
  CampaignCategory,
  PaginatedResult,
  PublicCampaignDto,
  PublicImpactReportDto,
  PublicNgoDto,
  PublicOpportunityDto,
  PublicRequirementDto,
  PublicResourceListingDto,
  SafeCampaignUpdateDto,
  SafeMembershipDto,
} from "@/types/public.types";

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
 * Wrappers strictly matching existing public backend endpoints under `/api/v1`.
 * Never invents endpoints or bypasses tenant isolation.
 */
export const publicApi = {
  listNgos(params: {
    page?: number;
    limit?: number;
    city?: string;
    focusArea?: string;
    search?: string;
  } = {}): Promise<ApiSuccessEnvelope<PaginatedResult<PublicNgoDto>>> {
    return apiRequest<PaginatedResult<PublicNgoDto>>(
      `/ngos${buildQuery(params)}`,
      { method: "GET" }
    );
  },

  listCampaigns(params: {
    page?: number;
    limit?: number;
    category?: CampaignCategory | "";
    city?: string;
    search?: string;
    ngoProfileId?: string;
    sortBy?: "createdAt" | "endDate" | "totalRaisedMinor" | "goalAmountMinor";
    sortOrder?: "asc" | "desc";
  } = {}): Promise<ApiSuccessEnvelope<PaginatedResult<PublicCampaignDto>>> {
    return apiRequest<PaginatedResult<PublicCampaignDto>>(
      `/campaigns${buildQuery({ ...params, category: params.category || undefined })}`,
      { method: "GET" }
    );
  },

  getCampaign(campaignId: string): Promise<
    ApiSuccessEnvelope<{
      campaign: PublicCampaignDto;
      updates: SafeCampaignUpdateDto[];
    }>
  > {
    return apiRequest(`/campaigns/${encodeURIComponent(campaignId)}`, {
      method: "GET",
    });
  },

  listCampaignImpactReports(
    campaignId: string,
    page = 1,
    limit = 20
  ): Promise<ApiSuccessEnvelope<PaginatedResult<PublicImpactReportDto>>> {
    return apiRequest(
      `/campaigns/${encodeURIComponent(campaignId)}/impact-reports${buildQuery({
        page,
        limit,
      })}`,
      { method: "GET" }
    );
  },

  listOpportunities(params: {
    page?: number;
    limit?: number;
    city?: string;
    skill?: string;
  } = {}): Promise<ApiSuccessEnvelope<PaginatedResult<PublicOpportunityDto>>> {
    return apiRequest(`/opportunities${buildQuery(params)}`, {
      method: "GET",
    });
  },

  listRequirements(params: {
    page?: number;
    limit?: number;
    category?: string;
    urgency?: string;
    city?: string;
  } = {}): Promise<ApiSuccessEnvelope<PaginatedResult<PublicRequirementDto>>> {
    return apiRequest(`/requirements${buildQuery(params)}`, {
      method: "GET",
    });
  },

  listResourceListings(params: {
    page?: number;
    limit?: number;
    category?: string;
    city?: string;
  } = {}): Promise<
    ApiSuccessEnvelope<PaginatedResult<PublicResourceListingDto>>
  > {
    return apiRequest(`/resource-listings${buildQuery(params)}`, {
      method: "GET",
    });
  },

  /** Authenticated SELF endpoint for current user's NGO memberships. */
  listMyMemberships(): Promise<
    ApiSuccessEnvelope<{ memberships: SafeMembershipDto[] }>
  > {
    return apiRequest<{ memberships: SafeMembershipDto[] }>("/me/memberships", {
      method: "GET",
      withAuth: true,
    });
  },
};
