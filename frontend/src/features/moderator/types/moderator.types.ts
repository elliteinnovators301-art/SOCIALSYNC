import type { UserRole } from "@/features/auth/types/auth.types";
import type {
  CampaignCategory,
  CampaignImageDto,
  CampaignStatus,
  PaginatedResult,
  VerificationStatus,
} from "@/types/public.types";

export type FulfillmentVerificationStatus =
  | "PENDING"
  | "VERIFIED"
  | "DISPUTED"
  | "REJECTED";

export type ExpenseVerificationStatus = "PENDING" | "VERIFIED" | "REJECTED";

export type ImpactReportModerationStatus = "PENDING" | "VERIFIED" | "REJECTED";

export type NgoVerificationDecision = "VERIFIED" | "REJECTED" | "SUSPENDED";

export type CampaignModerationDecision = "APPROVED" | "REJECTED";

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
  uploadedAt: string;
}

/** Matches backend `TenantNgoDto` returned by `GET /api/v1/moderation/ngos`. */
export interface ModerationNgoListItem {
  id: string;
  organizationName: string;
  registrationNumber: string;
  description?: string;
  focusAreas?: string[];
  address: {
    city: string;
    state: string;
    country: string;
  };
  fullAddress?: NgoAddressDto;
  contactEmail?: string;
  contactPhone?: string;
  websiteUrl?: string;
  logoUrl?: string;
  verificationStatus: VerificationStatus;
  verifiedAt?: string;
  verificationNotes?: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Matches backend `NgoVerificationDetailsDto` returned by
 * `GET /api/v1/moderation/ngos/:ngoId` and `POST /api/v1/moderation/ngos/:ngoId/verify`.
 */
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

export interface DecideNgoVerificationPayload {
  decision: NgoVerificationDecision;
  notes: string;
}

export interface CampaignModerationHistoryEntry {
  decision: CampaignModerationDecision;
  moderatorId: string;
  notes: string;
  decidedAt: string;
}

/**
 * Matches backend `TenantCampaignDto` returned by `GET /api/v1/moderation/campaigns`
 * and `POST /api/v1/moderation/campaigns/:campaignId/decide`.
 */
export interface ModerationCampaignListItem {
  id: string;
  ngoProfileId: string;
  createdByUserId: string;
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
  moderationHistory: CampaignModerationHistoryEntry[];
  submittedAt?: string;
  approvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Safe NGO summary embedded in `GET /api/v1/moderation/campaigns/:campaignId`. */
export interface ModerationCampaignNgoSummary {
  id: string;
  organizationName: string;
  registrationNumber: string;
  verificationStatus: VerificationStatus;
  location: {
    city: string;
    state: string;
    country: string;
  };
}

export interface ModerationCampaignDetailResult {
  campaign: ModerationCampaignListItem;
  ngo?: ModerationCampaignNgoSummary;
}

export interface DecideCampaignPayload {
  decision: CampaignModerationDecision;
  notes: string;
}

export type FulfillmentDecision = "VERIFIED" | "DISPUTED" | "REJECTED";

export type ExpenseDecision = "VERIFIED" | "REJECTED";

export type ImpactReportDecision = "VERIFIED" | "REJECTED";

export interface ModerationLinkedNgoSummary {
  id: string;
  organizationName: string;
  verificationStatus: VerificationStatus;
}

export interface ModerationLinkedCampaignSummary {
  id: string;
  title: string;
  status: CampaignStatus;
}

export interface ModerationFulfillmentRequirementSummary {
  id: string;
  resourceName: string;
  category: string;
  urgency: string;
  requiredQuantity: number;
  onHandQuantity: number;
  fulfilledQuantity: number;
  shortageQuantity: number;
  status: string;
}

/**
 * Matches backend DTO returned by `GET /api/v1/moderation/fulfillments`.
 * `recordedBy` is intentionally omitted server-side.
 */
export interface ModerationFulfillmentListItem {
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
  verifiedBy?: string;
  verifiedAt?: string;
  createdAt?: string;
  requirement?: ModerationFulfillmentRequirementSummary;
  ngo?: ModerationLinkedNgoSummary;
}

export interface VerifyFulfillmentPayload {
  decision: FulfillmentDecision;
  notes?: string;
}

/**
 * Matches backend DTO returned by `GET /api/v1/moderation/expenses`.
 * `receiptUrl` and `submittedBy` are strictly omitted from list responses.
 */
export interface ModerationExpenseListItem {
  id: string;
  campaignId: string;
  ngoProfileId: string;
  category: string;
  amountMinor: number;
  currency: string;
  description: string;
  vendorName?: string;
  expenseDate: string;
  verificationStatus: ExpenseVerificationStatus;
  verifiedBy?: string;
  status: "ACTIVE" | "VOIDED";
  createdAt?: string;
  campaign?: ModerationLinkedCampaignSummary;
  ngo?: ModerationLinkedNgoSummary;
}

export interface VerifyExpensePayload {
  decision: ExpenseDecision;
}

export interface ModerationExpenseReceiptDto {
  expenseId: string;
  receiptUrl: string | null;
}

export interface DistributedResourceSummary {
  resourceName: string;
  quantity: number;
  unit: string;
}

/**
 * Matches backend DTO returned by `GET /api/v1/moderation/impact-reports`.
 * Private `DRAFT` reports and `createdBy` are excluded server-side.
 */
export interface ModerationImpactReportListItem {
  id: string;
  campaignId: string;
  ngoProfileId: string;
  title: string;
  beneficiariesReached: number;
  resourcesDistributed: DistributedResourceSummary[];
  outcomesAchieved: string;
  supportingEvidenceUrls: string[];
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  currency: string;
  fundsReceivedMinor: number;
  fundsSpentMinor: number;
  verificationStatus: ImpactReportModerationStatus;
  verifiedBy?: string;
  publishedAt?: string;
  createdAt?: string;
  campaign?: ModerationLinkedCampaignSummary;
  ngo?: ModerationLinkedNgoSummary;
}

export interface VerifyImpactReportPayload {
  decision: ImpactReportDecision;
}

/** Matches backend `SafeAuditLogDto` returned by `GET /api/v1/admin/audit-logs`. */
export interface PlatformAuditLogItem {
  id: string;
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string;
  timestamp: string;
  metadata: Record<string, unknown>;
  requestId?: string;
}

export type ModerationQueueKey =
  | "ngos"
  | "campaigns"
  | "fulfillments"
  | "expenses"
  | "impactReports";

export interface ModerationMetricState {
  key: ModerationQueueKey;
  count: number | null;
  loading: boolean;
  error: string | null;
}

export interface ModerationActivityState {
  items: PlatformAuditLogItem[];
  total: number;
  loading: boolean;
  error: string | null;
}

export type ModerationNgosPage = PaginatedResult<ModerationNgoListItem>;
export type ModerationCampaignsPage =
  PaginatedResult<ModerationCampaignListItem>;
export type ModerationFulfillmentsPage =
  PaginatedResult<ModerationFulfillmentListItem>;
export type ModerationExpensesPage = PaginatedResult<ModerationExpenseListItem>;
export type ModerationImpactReportsPage =
  PaginatedResult<ModerationImpactReportListItem>;
export type PlatformAuditLogsPage = PaginatedResult<PlatformAuditLogItem>;

export type AccountStatus =
  | "ACTIVE"
  | "PENDING_VERIFICATION"
  | "SUSPENDED"
  | "DEACTIVATED";

export type ManageableAccountStatus = "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

/** Matches backend `AdminUserDto` returned by `GET /api/v1/admin/users`. */
export interface AdminUserDto {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  isDeleted: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateUserStatusPayload {
  accountStatus: ManageableAccountStatus;
  reason?: string;
}

export interface UpdateUserRolePayload {
  role: UserRole;
  reason?: string;
}

export type AdminUsersPage = PaginatedResult<AdminUserDto>;
