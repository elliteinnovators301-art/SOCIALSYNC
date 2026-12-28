import type {
  CampaignCategory,
  CampaignStatus,
  PaginatedResult,
  PublicCampaignDto,
  PublicRequirementDto,
  VerificationStatus,
} from "@/types/public.types";

export type DonationStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "REVERSED";

export type DonationType =
  | "ONE_TIME"
  | "CAMPAIGN_SUPPORT"
  | "REQUIREMENT_CONTRIBUTION";

export interface DonationCampaignSummary {
  id: string;
  title: string;
  slug: string;
  category: CampaignCategory;
  status: CampaignStatus;
}

export interface DonationNgoSummary {
  id: string;
  organizationName: string;
  verificationStatus: VerificationStatus;
  location?: {
    city: string;
    state: string;
    country: string;
  };
}

export interface DonorDonationDto {
  id: string;
  campaignId: string;
  ngoProfileId: string;
  requirementId?: string;
  donorUserId?: string;
  donorName?: string;
  amountMinor: number;
  currency: string;
  donationType: DonationType;
  isSandbox: boolean;
  sandboxTransactionRef: string;
  donationDate: string;
  status: DonationStatus;
  failureReason?: string;
  isAnonymous: boolean;
  isIdentityMasked: boolean;
  donorMessage?: string;
  reversalReason?: string;
  reversedBy?: string;
  reversedAt?: string;
  campaign?: DonationCampaignSummary;
  ngo?: DonationNgoSummary;
}

export interface DonorCurrencyTotal {
  currency: string;
  totalAmountMinor: number;
  count: number;
}

export interface DonorDonationSummary {
  totalDonations: number;
  succeededCount: number;
  pendingCount: number;
  failedCount: number;
  reversedCount: number;
  succeededTotalsByCurrency: DonorCurrencyTotal[];
}

export interface ListMyDonationsParams {
  page?: number;
  limit?: number;
  status?: DonationStatus | "";
  campaignId?: string;
  fromDate?: string;
  toDate?: string;
  sortBy?: "donationDate" | "amountMinor" | "status";
  sortOrder?: "asc" | "desc";
}

export interface CreateSandboxDonationPayload {
  amountMinor: number;
  currency: string;
  donationType: DonationType;
  requirementId?: string;
  isAnonymous: boolean;
  donorMessage?: string;
  simulateOutcome: "SUCCEEDED" | "FAILED";
}

export interface CreateSandboxDonationResult {
  donation: DonorDonationDto;
  replayed: boolean;
}

export interface EnrichedPublicRequirementDto extends PublicRequirementDto {
  ngo?: {
    id: string;
    organizationName: string;
    verificationStatus: VerificationStatus;
  };
  campaign?: {
    id: string;
    title: string;
    status: CampaignStatus;
    currency: string;
    goalAmountMinor: number;
    totalRaisedMinor: number;
  };
}

export type DonorDonationsPage = PaginatedResult<DonorDonationDto>;
export type DonorRequirementsPage = PaginatedResult<EnrichedPublicRequirementDto>;
export type DonorCampaignsPage = PaginatedResult<PublicCampaignDto>;
