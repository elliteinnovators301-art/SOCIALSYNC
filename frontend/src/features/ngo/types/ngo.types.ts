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
  requirementId?: string;
  donorUserId?: string;
  donorName?: string;
  amountMinor: number;
  currency: string;
  donationType: string;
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

import type { VolunteerRegistrationMode } from "@/types/public.types";
export type { VolunteerRegistrationMode };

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
  registrationMode?: VolunteerRegistrationMode;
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
  registrationMode?: VolunteerRegistrationMode;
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
  volunteerName?: string;
  opportunityTitle?: string;
  shiftTitle?: string;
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

export interface PartnerNgoSummaryDto {
  id: string;
  organizationName: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
}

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
  ngo?: PartnerNgoSummaryDto;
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

export interface WorkspaceMembershipDto extends SafeMembershipDto {
  organizationName?: string;
}

export interface TenantResourceRequestDto {
  _id: string;
  resourceListingId: string;
  ownerNgoProfileId: string;
  requestingNgoProfileId: string;
  linkedRequirementId?: string;
  requestedQuantity: number;
  justification?: string;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  fulfillmentStatus: string;
  requestDate?: string;
  createdAt?: string;
  resourceName?: string;
  unit?: string;
  ownerNgoName?: string;
  requestingNgoName?: string;
  linkedRequirementName?: string;
}

export interface TenantResourceTransferDto {
  _id: string;
  resourceRequestId: string;
  sourceNgoProfileId: string;
  receivingNgoProfileId: string;
  resourceListingId?: string;
  linkedRequirementId?: string;
  quantityTransferred: number;
  unit: string;
  status: "SCHEDULED" | "IN_TRANSIT" | "DELIVERED" | "CONFIRMED" | "CANCELLED";
  trackingNotes?: string;
  transferDate?: string;
  createdAt?: string;
  resourceName?: string;
  sourceNgoName?: string;
  receivingNgoName?: string;
  linkedRequirementName?: string;
}

export type FulfillmentVerificationStatus =
  | "PENDING"
  | "VERIFIED"
  | "DISPUTED"
  | "REJECTED";

export type ContributionType = "MONETARY_SANDBOX" | "IN_KIND";

export type ContributionStatus =
  | "PLEDGED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "VERIFIED"
  | "CANCELLED";

export type ContributionStatusTarget = "IN_TRANSIT" | "DELIVERED" | "CANCELLED";

export interface LinkedDonationSummaryDto {
  id: string;
  amountMinor: number;
  currency: string;
  status: DonationStatus;
  sandboxTransactionRef: string;
  isSandbox: true;
}

export interface TenantContributionDto {
  id: string;
  requirementId: string;
  requirementName?: string;
  ngoProfileId: string;
  contributorUserId?: string;
  contributorName?: string;
  contributionType: ContributionType;
  quantity: number;
  unit: string;
  donationId?: string;
  donation?: LinkedDonationSummaryDto;
  contributionDate: string;
  status: ContributionStatus;
  isAnonymous: boolean;
  isIdentityMasked: boolean;
  notes?: string;
}

export interface CreateContributionPayload {
  requirementId: string;
  contributionType: ContributionType;
  quantity: number;
  unit: string;
  donationId?: string;
  isAnonymous?: boolean;
  notes?: string;
}

export interface UpdateContributionStatusPayload {
  status: ContributionStatusTarget;
  reason?: string;
}

export interface CancelResourceRequestResponse {
  request: TenantResourceRequestDto;
}

export interface TenantFulfillmentRequirementSummary {
  id: string;
  resourceName: string;
  category: ResourceCategory;
  urgency: UrgencyLevel;
  unit: string;
  requiredQuantity: number;
  onHandQuantity: number;
  fulfilledQuantity: number;
  shortageQuantity: number;
  status: RequirementStatus;
}

export interface TenantFulfillmentDto {
  id: string;
  requirementId: string;
  ngoProfileId: string;
  contributionId?: string;
  resourceTransferId?: string;
  fulfilledQuantity: number;
  unit: string;
  fulfillmentDate: string;
  verificationStatus: FulfillmentVerificationStatus;
  evidenceUrls: string[];
  notes?: string;
  verifiedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  requirement?: TenantFulfillmentRequirementSummary;
}

export interface CreateFulfillmentPayload {
  contributionId?: string;
  resourceTransferId?: string;
  fulfilledQuantity: number;
  unit: string;
  evidenceUrls?: string[];
  notes?: string;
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
  consentRecordIds?: string[];
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  currency: string;
  fundsReceivedMinor: number;
  fundsSpentMinor: number;
}

export type NgoMembershipRole =
  | "NGO_OWNER"
  | "NGO_ADMIN"
  | "CAMPAIGN_MANAGER"
  | "FINANCE_MANAGER"
  | "COORDINATOR";

export type NgoInvitableRole =
  | "NGO_ADMIN"
  | "CAMPAIGN_MANAGER"
  | "FINANCE_MANAGER"
  | "COORDINATOR";

export type MembershipStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export type InvitationStatus = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";

export type InvitationEmailDeliveryStatus =
  | "PENDING"
  | "SENT"
  | "FAILED"
  | "DISABLED";

export interface TenantMemberDto extends SafeMembershipDto {
  memberName?: string;
  memberEmail?: string;
}

export interface SafeInvitationDto {
  id: string;
  ngoProfileId: string;
  invitedByUserId: string;
  email: string;
  role: NgoInvitableRole;
  status: InvitationStatus;
  tokenVersion: number;
  expiresAt: string;
  acceptedByUserId?: string;
  acceptedAt?: string;
  revokedByUserId?: string;
  revokedAt?: string;
  revokeReason?: string;
  emailDeliveryStatus: InvitationEmailDeliveryStatus;
  emailDeliveryAttempts: number;
  lastEmailAttemptAt?: string;
  emailDeliveryProvider?: string;
  reissuedAt?: string;
  reissuedByUserId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface InvitationEmailDeliveryResult {
  delivered: boolean;
  provider: string;
}

export interface CreateInvitationResponse {
  invitation: SafeInvitationDto;
  emailDelivery: InvitationEmailDeliveryResult;
  staleResultIgnored?: boolean;
}

export interface AcceptInvitationResponse {
  invitation: SafeInvitationDto;
  membership: SafeMembershipDto;
}

export interface EligibleRequirementOptionDto {
  _id: string;
  resourceName: string;
  unit: string;
  status: "OPEN" | "PARTIALLY_FULFILLED";
  shortageQuantity: number;
}

export interface EligibleDonationOptionDto {
  id: string;
  sandboxTransactionRef: string;
  amountMinor: number;
  currency: string;
  donationDate: string;
  campaignTitle: string;
}

export type { PaginatedResult, SafeCampaignUpdateDto, SafeMembershipDto };
