/**
 * Canonical collection names (camelCase plural) and UPPER_SNAKE_CASE enums
 * approved in the final Phase 2 SOCIALSYNC database architecture.
 *
 * All five team members must import enums and collection names from this file
 * to prevent schema drift or conflicting status strings.
 */

export const COLLECTION_NAMES = {
  USERS: "users",
  NGO_PROFILES: "ngoProfiles",
  CAMPAIGNS: "campaigns",
  CAMPAIGN_UPDATES: "campaignUpdates",
  CAMPAIGN_EXPENSES: "campaignExpenses",
  IMPACT_REPORTS: "impactReports",
  DONATIONS: "donations",
  VOLUNTEER_PROFILES: "volunteerProfiles",
  VOLUNTEER_OPPORTUNITIES: "volunteerOpportunities",
  VOLUNTEER_SHIFTS: "volunteerShifts",
  VOLUNTEER_REGISTRATIONS: "volunteerRegistrations",
  ATTENDANCE: "attendance",
  NGO_REQUIREMENTS: "ngoRequirements",
  CONTRIBUTIONS: "contributions",
  RESOURCE_LISTINGS: "resourceListings",
  RESOURCE_REQUESTS: "resourceRequests",
  RESOURCE_TRANSFERS: "resourceTransfers",
  REQUIREMENT_FULFILLMENTS: "requirementFulfillments",
  NOTIFICATIONS: "notifications",
  CONSENT_RECORDS: "consentRecords",
  AUDIT_LOGS: "auditLogs",
  NGO_MEMBERSHIPS: "ngoMemberships",
  NGO_INVITATIONS: "ngoInvitations",
} as const;

export const ALL_COLLECTION_NAMES = Object.values(COLLECTION_NAMES);

export const USER_ROLES = [
  "PLATFORM_ADMIN",
  "MODERATOR",
  "NGO_ADMIN",
  "DONOR",
  "VOLUNTEER",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Platform-level administrative/governance roles within USER_ROLES. */
export const PLATFORM_ROLES = ["PLATFORM_ADMIN", "MODERATOR"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/**
 * NGO-scoped tenant membership roles (stored per (userId, ngoProfileId) in
 * Subphase 4.4B ngoMemberships — strictly separate from global USER_ROLES).
 * NOTE: NGO_ADMIN here is tenant-scoped and MUST NOT be confused with the
 * global users.role value "NGO_ADMIN".
 */
export const NGO_MEMBERSHIP_ROLES = [
  "NGO_OWNER",
  "NGO_ADMIN",
  "CAMPAIGN_MANAGER",
  "FINANCE_MANAGER",
  "COORDINATOR",
] as const;
export type NgoMembershipRole = (typeof NGO_MEMBERSHIP_ROLES)[number];

/** Roles permitted in ordinary NGO invitations (NGO_OWNER is strictly excluded). */
export const NGO_INVITABLE_ROLES = [
  "NGO_ADMIN",
  "CAMPAIGN_MANAGER",
  "FINANCE_MANAGER",
  "COORDINATOR",
] as const;
export type NgoInvitableRole = (typeof NGO_INVITABLE_ROLES)[number];

export const MEMBERSHIP_STATUSES = [
  "ACTIVE",
  "SUSPENDED",
  "REVOKED",
] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const INVITATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "REVOKED",
  "EXPIRED",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const INVITATION_EMAIL_DELIVERY_STATUSES = [
  "PENDING",
  "SENT",
  "FAILED",
  "DISABLED",
] as const;
export type InvitationEmailDeliveryStatus =
  (typeof INVITATION_EMAIL_DELIVERY_STATUSES)[number];

export const ACCOUNT_STATUSES = [
  "ACTIVE",
  "PENDING_VERIFICATION",
  "SUSPENDED",
  "DEACTIVATED",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  "PENDING",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const EXPENSE_VERIFICATION_STATUSES = [
  "PENDING",
  "VERIFIED",
  "REJECTED",
] as const;
export type ExpenseVerificationStatus =
  (typeof EXPENSE_VERIFICATION_STATUSES)[number];

export const IMPACT_REPORT_STATUSES = [
  "DRAFT",
  "PENDING",
  "VERIFIED",
  "REJECTED",
] as const;
export type ImpactReportStatus = (typeof IMPACT_REPORT_STATUSES)[number];

export const EXPENSE_RECORD_STATUSES = ["ACTIVE", "VOIDED"] as const;
export type ExpenseRecordStatus = (typeof EXPENSE_RECORD_STATUSES)[number];

export const EXPENSE_CATEGORIES = [
  "SUPPLIES",
  "LOGISTICS",
  "MEDICAL",
  "STAFF_FIELD",
  "OPERATIONS",
  "OTHER",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const CAMPAIGN_CATEGORIES = [
  "HEALTHCARE",
  "EDUCATION",
  "FOOD_RELIEF",
  "SHELTER",
  "ENVIRONMENT",
  "DISASTER_RELIEF",
  "WOMEN_EMPOWERMENT",
  "OTHER",
] as const;
export type CampaignCategory = (typeof CAMPAIGN_CATEGORIES)[number];

export const CAMPAIGN_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const MODERATION_DECISIONS = ["APPROVED", "REJECTED"] as const;
export type ModerationDecision = (typeof MODERATION_DECISIONS)[number];

export const DONATION_TYPES = [
  "ONE_TIME",
  "CAMPAIGN_SUPPORT",
  "REQUIREMENT_CONTRIBUTION",
] as const;
export type DonationType = (typeof DONATION_TYPES)[number];

export const DONATION_STATUSES = [
  "PENDING",
  "SUCCEEDED",
  "FAILED",
  "REVERSED",
] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

export const OPPORTUNITY_STATUSES = [
  "DRAFT",
  "OPEN",
  "CLOSED",
  "CANCELLED",
] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export const VOLUNTEER_REGISTRATION_MODES = [
  "INSTANT_CONFIRMATION",
  "NGO_APPROVAL_REQUIRED",
] as const;
export type VolunteerRegistrationMode =
  (typeof VOLUNTEER_REGISTRATION_MODES)[number];

export const SHIFT_STATUSES = [
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const REGISTRATION_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "WITHDRAWN",
  "COMPLETED",
  "NO_SHOW",
] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

/** Registration statuses that consume a shift slot in volunteerShifts.confirmedCount. */
export const SLOT_CONSUMING_REGISTRATION_STATUSES = [
  "APPROVED",
  "COMPLETED",
  "NO_SHOW",
] as const;

/** Registration statuses considered active for duplicate-prevention partial unique index. */
export const ACTIVE_REGISTRATION_STATUSES = ["PENDING", "APPROVED"] as const;

export const ATTENDANCE_STATUSES = [
  "PRESENT",
  "ABSENT",
  "LATE",
  "EXCUSED",
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const RESOURCE_CATEGORIES = [
  "FOOD_KITS",
  "BLANKETS",
  "MEDICAL_SUPPLIES",
  "CLOTHING",
  "EDUCATIONAL_MATERIALS",
  "ESSENTIAL_SUPPLIES",
  "SHELTER_MATERIALS",
  "HYGIENE_KITS",
  "OTHER",
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export const URGENCY_LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number];

export const REQUIREMENT_STATUSES = [
  "OPEN",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "EXPIRED",
  "CANCELLED",
] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export const CONTRIBUTION_TYPES = ["MONETARY_SANDBOX", "IN_KIND"] as const;
export type ContributionType = (typeof CONTRIBUTION_TYPES)[number];

export const CONTRIBUTION_STATUSES = [
  "PLEDGED",
  "IN_TRANSIT",
  "DELIVERED",
  "VERIFIED",
  "CANCELLED",
] as const;
export type ContributionStatus = (typeof CONTRIBUTION_STATUSES)[number];

export const RESOURCE_CONDITIONS = ["NEW", "GOOD", "FAIR"] as const;
export type ResourceCondition = (typeof RESOURCE_CONDITIONS)[number];

export const RESOURCE_LISTING_STATUSES = [
  "AVAILABLE",
  "PARTIALLY_ALLOCATED",
  "ALLOCATED",
  "EXPIRED",
  "WITHDRAWN",
] as const;
export type ResourceListingStatus = (typeof RESOURCE_LISTING_STATUSES)[number];

export const RESOURCE_REQUEST_APPROVAL_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type ResourceRequestApprovalStatus =
  (typeof RESOURCE_REQUEST_APPROVAL_STATUSES)[number];

export const RESOURCE_REQUEST_FULFILLMENT_STATUSES = [
  "NOT_STARTED",
  "SCHEDULED",
  "IN_TRANSIT",
  "FULFILLED",
  "CANCELLED",
] as const;
export type ResourceRequestFulfillmentStatus =
  (typeof RESOURCE_REQUEST_FULFILLMENT_STATUSES)[number];

export const RESOURCE_TRANSFER_STATUSES = [
  "SCHEDULED",
  "IN_TRANSIT",
  "DELIVERED",
  "CONFIRMED",
  "CANCELLED",
] as const;
export type ResourceTransferStatus =
  (typeof RESOURCE_TRANSFER_STATUSES)[number];

export const FULFILLMENT_VERIFICATION_STATUSES = [
  "PENDING",
  "VERIFIED",
  "DISPUTED",
  "REJECTED",
] as const;
export type FulfillmentVerificationStatus =
  (typeof FULFILLMENT_VERIFICATION_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  "CAMPAIGN_STATUS",
  "DONATION",
  "VOLUNTEER_SHIFT",
  "REQUIREMENT_SHORTAGE",
  "RESOURCE_REQUEST",
  "RESOURCE_TRANSFER",
  "MODERATION",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CONSENT_TYPES = [
  "DATA_PROCESSING_TERMS",
  "PUBLIC_DONOR_DISPLAY",
  "PUBLIC_VOLUNTEER_PROFILE",
  "BENEFICIARY_STORY_PUBLICATION",
  "BENEFICIARY_MEDIA_PUBLICATION",
  "COMMUNICATIONS",
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const CONSENT_STATUSES = ["GRANTED", "WITHDRAWN"] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];
