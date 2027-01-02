export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export type CampaignCategory =
  | "HEALTHCARE"
  | "EDUCATION"
  | "FOOD_RELIEF"
  | "SHELTER"
  | "ENVIRONMENT"
  | "DISASTER_RELIEF"
  | "WOMEN_EMPOWERMENT"
  | "OTHER";

export type CampaignStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "ACTIVE"
  | "COMPLETED"
  | "CANCELLED";

export type VerificationStatus =
  | "PENDING"
  | "VERIFIED"
  | "REJECTED"
  | "SUSPENDED";

export interface PublicNgoDto {
  id: string;
  organizationName: string;
  description: string;
  focusAreas: string[];
  address: {
    city: string;
    state: string;
    country: string;
  };
  contactEmail: string;
  websiteUrl?: string;
  logoUrl?: string;
  verificationStatus: VerificationStatus;
  verifiedAt?: string;
}

export interface CampaignImageDto {
  url: string;
  altText?: string;
  isCover: boolean;
}

export interface PublicCampaignDto {
  id: string;
  ngoProfileId: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  category: CampaignCategory;
  images: CampaignImageDto[];
  currency: string;
  goalAmountMinor: number;
  totalRaisedMinor: number;
  totalSpentMinor: number;
  successfulDonationCount: number;
  location: {
    city: string;
    state: string;
    country: string;
  };
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  approvedAt?: string;
  createdAt?: string;
}

export interface SafeCampaignUpdateDto {
  id: string;
  campaignId: string;
  ngoProfileId: string;
  title: string;
  description: string;
  milestoneLabel?: string;
  mediaUrls: string[];
  updateDate: string;
}

export interface PublicImpactReportDto {
  _id: string;
  campaignId: string;
  ngoProfileId: string;
  title: string;
  beneficiariesReached: number;
  resourcesDistributed: Array<{
    resourceName: string;
    quantity: number;
    unit: string;
  }>;
  outcomesAchieved: string;
  supportingEvidenceUrls: string[];
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  currency: string;
  fundsReceivedMinor: number;
  fundsSpentMinor: number;
  verificationStatus: "VERIFIED";
  publishedAt?: string;
}

export type VolunteerRegistrationMode =
  | "INSTANT_CONFIRMATION"
  | "NGO_APPROVAL_REQUIRED";

export interface PublicOpportunityDto {
  _id: string;
  ngoProfileId: string;
  campaignId?: string;
  title: string;
  description: string;
  requiredSkills: string[];
  location: {
    city: string;
    state: string;
    country: string;
    venue?: string;
    isRemote: boolean;
  };
  registrationMode?: VolunteerRegistrationMode;
  requiredVolunteers: number;
  status: "OPEN";
}

export interface PublicRequirementDto {
  _id: string;
  ngoProfileId: string;
  campaignId?: string;
  category: string;
  resourceName: string;
  description?: string;
  unit: string;
  requiredQuantity: number;
  onHandQuantity: number;
  fulfilledQuantity: number;
  shortageQuantity: number;
  urgency: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  location: {
    city: string;
    state: string;
    country: string;
  };
  requiredByDate: string;
  status: "OPEN" | "PARTIALLY_FULFILLED";
}

export interface PublicResourceListingDto {
  _id: string;
  ngoProfileId: string;
  category: string;
  resourceName: string;
  totalQuantity: number;
  allocatedQuantity: number;
  availableQuantity: number;
  unit: string;
  condition: string;
  status: "AVAILABLE" | "PARTIALLY_ALLOCATED";
}

export interface SafeMembershipDto {
  id: string;
  userId: string;
  ngoProfileId: string;
  role: string;
  status: "ACTIVE" | "SUSPENDED" | "REVOKED";
  membershipVersion: number;
  joinedAt: string;
}
