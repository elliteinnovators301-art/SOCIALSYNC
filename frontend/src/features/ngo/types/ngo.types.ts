import type {
  CampaignCategory,
  CampaignImageDto,
  CampaignStatus,
  PaginatedResult,
  SafeCampaignUpdateDto,
  SafeMembershipDto,
  VerificationStatus,
} from "@/types/public.types";

export interface NgoAddressDto {
  line1: string;
  city: string;
  state: string;
  postalCode?: string;
  country: string;
}

export interface NgoVerificationDocumentDto {
  docType: string;
  fileUrl: string;
  uploadedAt?: string;
}

export interface TenantNgoDto {
  id: string;
  organizationName: string;
  registrationNumber: string;
  description: string;
  focusAreas: string[];
  address: NgoAddressDto;
  contactEmail: string;
  contactPhone?: string;
  websiteUrl?: string;
  logoUrl?: string;
  verificationStatus: VerificationStatus;
  verifiedAt?: string;
  verificationNotes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NgoVerificationDetailsDto {
  id: string;
  organizationName: string;
  registrationNumber: string;
  verificationStatus: VerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  verificationNotes?: string;
  verificationDocuments: NgoVerificationDocumentDto[];
}

export interface CreateNgoPayload {
  organizationName: string;
  registrationNumber: string;
  description: string;
  focusAreas?: string[];
  address: NgoAddressDto;
  contactEmail: string;
  contactPhone?: string;
  websiteUrl?: string;
  logoUrl?: string;
}

export interface UpdateNgoPayload {
  organizationName?: string;
  description?: string;
  focusAreas?: string[];
  address?: NgoAddressDto;
  contactEmail?: string;
  contactPhone?: string;
  websiteUrl?: string;
  logoUrl?: string;
}

export interface TenantCampaignDto {
  id: string;
  ngoProfileId: string;
  createdByUserId?: string;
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
  moderationHistory?: Array<{
    decision: "APPROVED" | "REJECTED";
    moderatorId: string;
    notes: string;
    decidedAt: string;
  }>;
  submittedAt?: string;
  approvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateCampaignPayload {
  title: string;
  summary: string;
  description: string;
  category: CampaignCategory;
  images?: CampaignImageDto[];
  currency: string;
  goalAmountMinor: number;
  location: {
    city: string;
    state: string;
    country: string;
  };
  startDate: string;
  endDate: string;
}

export interface UpdateCampaignPayload {
  title?: string;
  summary?: string;
  description?: string;
  category?: CampaignCategory;
  images?: CampaignImageDto[];
  goalAmountMinor?: number;
  location?: {
    city: string;
    state: string;
    country: string;
  };
  startDate?: string;
  endDate?: string;
}

export interface CreateCampaignUpdatePayload {
  title: string;
  description: string;
  milestoneLabel?: string;
  mediaUrls?: string[];
  consentRecordIds?: string[];
}

export type DonationStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "REVERSED";

export interface TenantDonationDto {
  id: string;
  _id?: string;
  campaignId: string;
  ngoProfileId: string;
  donorUserId?: string;
  donorDisplayName?: string;
  amountMinor: number;
  currency: string;
  donationType: string;
  status: DonationStatus;
  isAnonymous: boolean;
  donorMessage?: string;
  paymentReference?: string;
  donationDate: string;
  campaign?: {
    id: string;
    title: string;
  };
}

export type OpportunityStatus = "DRAFT" | "OPEN" | "CLOSED" | "CANCELLED";
export type ShiftStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type RegistrationStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "WITHDRAWN"
  | "COMPLETED"
  | "NO_SHOW";
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

export interface TenantOpportunityDto {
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
  requiredVolunteers: number;
  status: OpportunityStatus;
  createdAt?: string;
}

export interface CreateOpportunityPayload {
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
  requiredVolunteers: number;
  status: OpportunityStatus;
}

export interface TenantShiftDto {
  _id: string;
  opportunityId: string;
  ngoProfileId: string;
  title: string;
  startTime: string;
  endTime: string;
  location: string;
  maxCapacity: number;
  confirmedCount: number;
  status: ShiftStatus;
}

export interface CreateShiftPayload {
  title: string;
  startTime: string;
  endTime: string;
  location: string;
  maxCapacity: number;
}

export interface TenantRegistrationDto {
  _id: string;
  volunteerUserId: string;
  opportunityId: string;
  shiftId: string;
  ngoProfileId: string;
  applicationDate: string;
  status: RegistrationStatus;
  approvedAt?: string;
  cancelReason?: string;
}

export type ResourceCategory =
  | "FOOD_KITS"
  | "BLANKETS"
  | "MEDICAL_SUPPLIES"
  | "CLOTHING"
  | "EDUCATIONAL_MATERIALS"
  | "ESSENTIAL_SUPPLIES"
  | "SHELTER_MATERIALS"
  | "HYGIENE_KITS"
  | "OTHER";

export type UrgencyLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RequirementStatus =
  | "OPEN"
  | "PARTIALLY_FULFILLED"
  | "FULFILLED"
  | "EXPIRED"
  | "CANCELLED";

export interface TenantRequirementDto {
  _id: string;
  ngoProfileId: string;
  campaignId?: string;
  category: ResourceCategory;
  resourceName: string;
  description?: string;
  unit: string;
  requiredQuantity: number;
  onHandQuantity: number;
  fulfilledQuantity: number;
  shortageQuantity: number;
  urgency: UrgencyLevel;
  requiredSkills: string[];
  location: {
    city: string;
    state: string;
    country: string;
    serviceArea?: string;
  };
  requiredByDate: string;
  status: RequirementStatus;
  createdAt?: string;
}

export interface CreateRequirementPayload {
  campaignId?: string;
  category: ResourceCategory;
  resourceName: string;
  description?: string;
  unit: string;
  requiredQuantity: number;
  onHandQuantity: number;
  urgency: UrgencyLevel;
  requiredSkills: string[];
  location: {
    city: string;
    state: string;
    country: string;
    serviceArea?: string;
  };
  requiredByDate: string;
}

export type ResourceCondition = "NEW" | "GOOD" | "FAIR";
export type ResourceListingStatus =
  | "AVAILABLE"
  | "PARTIALLY_ALLOCATED"
  | "ALLOCATED"
  | "EXPIRED"
  | "WITHDRAWN";

export interface TenantResourceListingDto {
  _id: string;
  ngoProfileId: string;
  category: ResourceCategory;
  resourceName: string;
  description?: string;
  totalQuantity: number;
  allocatedQuantity: number;
  availableQuantity: number;
  unit: string;
  condition: ResourceCondition;
  location: {
    city: string;
    state: string;
    country: string;
    addressLine?: string;
  };
  expiryDate?: string;
  status: ResourceListingStatus;
  createdAt?: string;
}

export interface CreateResourceListingPayload {
  category: ResourceCategory;
  resourceName: string;
  description?: string;
  totalQuantity: number;
  unit: string;
  condition: ResourceCondition;
  location: {
    city: string;
    state: string;
    country: string;
    addressLine?: string;
  };
  expiryDate?: string;
}

export interface TenantResourceRequestDto {
  _id: string;
  resourceListingId: string;
  sourceNgoProfileId: string;
  requestingNgoProfileId: string;
  linkedRequirementId?: string;
  requestedQuantity: number;
  justification?: string;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  fulfillmentStatus: string;
  requestDate?: string;
  createdAt?: string;
}

export interface TenantResourceTransferDto {
  _id: string;
  resourceRequestId: string;
  sourceNgoProfileId: string;
  receiverNgoProfileId: string;
  quantity: number;
  status: "SCHEDULED" | "IN_TRANSIT" | "DELIVERED" | "CONFIRMED" | "CANCELLED";
  trackingNotes?: string;
  transferDate?: string;
  createdAt?: string;
}

export type ExpenseCategory =
  | "SUPPLIES"
  | "LOGISTICS"
  | "MEDICAL"
  | "STAFF_FIELD"
  | "OPERATIONS"
  | "OTHER";

export interface TenantExpenseDto {
  _id: string;
  id?: string;
  campaignId: string;
  ngoProfileId: string;
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  description: string;
  vendorName?: string;
  expenseDate: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  recordStatus: "ACTIVE" | "VOIDED";
  hasReceipt?: boolean;
  voidReason?: string;
}

export interface CreateExpensePayload {
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  description: string;
  vendorName?: string;
  expenseDate: string;
  receiptUrl?: string;
}

export interface TenantImpactReportDto {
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
  verificationStatus: "DRAFT" | "PENDING" | "VERIFIED" | "REJECTED";
  publishedAt?: string;
  createdAt?: string;
}

export interface CreateImpactReportPayload {
  campaignId: string;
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
}

export type { PaginatedResult, SafeCampaignUpdateDto, SafeMembershipDto };
