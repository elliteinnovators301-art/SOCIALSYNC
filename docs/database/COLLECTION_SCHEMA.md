# SOCIALSYNC – Collection Schema Reference (All 21 Collections)

**Source of Truth:** `backend/src/models/*.ts` + `backend/src/constants/enums.ts`  
Every schema enables `{ timestamps: true }` (`createdAt`, `updatedAt`) and strict explicit `{ collection: '<camelCase>' }`.

---

## Core User & NGO Management (Member 1)

### 1. `users` (`User.ts`)
- `fullName` (`String`, req, 2–120), `email` (`String`, req, lowercase, unique), `passwordHash` (`String`, req, `select: false`), `role` (`NGO_ADMIN|DONOR|VOLUNTEER|MODERATOR`, req), `accountStatus` (`ACTIVE|PENDING_VERIFICATION|SUSPENDED|DEACTIVATED`, default `ACTIVE`), `emailVerified` (`Boolean`, default `false`), `phone?`, `avatarUrl?`, `location?` (`{ city, state, country }`), `tokenVersion` (`Int >= 0`, default `0`), `refreshSessions` (max 5, `select: false`), `passwordResetTokenHash?` (`select: false`), `passwordResetExpiresAt?` (`select: false`), `lastLoginAt?`, `isDeleted` (`Boolean`, default `false`).

### 2. `ngoProfiles` (`NGOProfile.ts`)
- `adminUserId` (`ObjectId → users`, req, **unique**), `organizationName` (3–160, req), `registrationNumber` (uppercase, req, **unique**), `description` (max 2000, req), `focusAreas` (`[String]`), `address` (`{ line1, city, state, postalCode?, country }`, req), `contactEmail` (lowercase, req), `contactPhone?`, `websiteUrl?`, `logoUrl?`, `verificationStatus` (`PENDING|VERIFIED|REJECTED|SUSPENDED`, default `PENDING`), `verifiedBy?` (`→ users`), `verifiedAt?`, `verificationNotes?`, `verificationDocuments` (`select: false`), `isDeleted` (default `false`).

## Campaign Management (Member 2)

### 3. `campaigns` (`Campaign.ts`)
- `ngoProfileId` (`→ ngoProfiles`, req), `createdByUserId` (`→ users`, req), `title` (5–160, req), `slug` (lowercase, req, **unique**), `summary` (max 300, req), `description` (max 10000, req), `category` (`HEALTHCARE|EDUCATION|FOOD_RELIEF|SHELTER|ENVIRONMENT|DISASTER_RELIEF|WOMEN_EMPOWERMENT|OTHER`), `images` (max 5), `currency` (ISO 4217, default `'INR'`), `goalAmountMinor` (safe Int `> 0`, req), `totalRaisedMinor` (derived safe Int `>= 0`), `totalSpentMinor` (derived safe Int `>= 0`), `successfulDonationCount` (**derived count of `SUCCEEDED` donation records, NOT distinct donors**), `location` (`{ city, state, country }`, req), `startDate`, `endDate` (`> startDate`), `status` (`DRAFT|PENDING_APPROVAL|APPROVED|REJECTED|ACTIVE|COMPLETED|CANCELLED`, default `DRAFT`), `moderationHistory[]`, `submittedAt?`, `approvedAt?`, `isDeleted` (default `false`).

### 4. `campaignUpdates` (`CampaignUpdate.ts`)
- `campaignId` (`→ campaigns`, req), `ngoProfileId` (`→ ngoProfiles`, req), `authorUserId` (`→ users`, req), `title` (3–160, req), `description` (max 5000, req), `milestoneLabel?`, `mediaUrls` (max 5), `consentRecordIds` (`[→ consentRecords]`), `updateDate` (default `now`).

### 5. `campaignExpenses` (`CampaignExpense.ts`)
- `campaignId` (`→ campaigns`, req), `ngoProfileId` (`→ ngoProfiles`, req), `category` (`SUPPLIES|LOGISTICS|MEDICAL|STAFF_FIELD|OPERATIONS|OTHER`), `amountMinor` (safe Int `> 0`), `currency` (default `'INR'`), `description` (req), `vendorName?`, `expenseDate` (req), `receiptUrl?` (**`select: false`**, private), `submittedBy` (`→ users`, req), `verificationStatus` (`PENDING|VERIFIED|REJECTED`, default `PENDING`), `verifiedBy?` (`→ users`), `status` (`ACTIVE|VOIDED`, default `ACTIVE`), `voidReason?` (req if `VOIDED`).

### 6. `impactReports` (`ImpactReport.ts`)
- `campaignId` (`→ campaigns`, req), `ngoProfileId` (`→ ngoProfiles`, req), `title` (req), `beneficiariesReached` (safe Int `>= 0`), `resourcesDistributed` (`[{ resourceName, quantity, unit }]`), `outcomesAchieved` (req), `supportingEvidenceUrls[]`, `consentRecordIds[]`, `reportingPeriodStart`, `reportingPeriodEnd` (`>= start`), `currency` (default `'INR'`), `fundsReceivedMinor`, `fundsSpentMinor`, `verificationStatus` (`DRAFT|PENDING|VERIFIED|REJECTED`, default `DRAFT`), `verifiedBy?`, `createdBy` (`→ users`, req), `publishedAt?`.

## Donation Management (Member 3 — Sandbox Only)

### 7. `donations` (`Donation.ts`)
- `donorUserId` (`→ users`, req), `campaignId` (`→ campaigns`, req), `ngoProfileId` (`→ ngoProfiles`, req), `requirementId?` (`→ ngoRequirements`), `amountMinor` (safe Int `> 0`), `currency` (default `'INR'`), `donationType` (`ONE_TIME|CAMPAIGN_SUPPORT|REQUIREMENT_CONTRIBUTION`), `isSandbox` (`Boolean`, **immutable `true`**), `sandboxTransactionRef` (req, **unique**), `idempotencyKey` (8–128, req), `donationDate`, `status` (`PENDING|SUCCEEDED|FAILED|REVERSED`), `failureReason?`, `isAnonymous` (default `false`), `donorMessage?`, `reversalReason?`, `reversedBy?`, `reversedAt?`.

## Volunteer Management (Member 4)

### 8. `volunteerProfiles` (`VolunteerProfile.ts`)
- `userId` (`→ users`, req, **unique**), `skills` (normalized lowercase unique tags), `interests` (normalized), `availability` (`[{ dayOfWeek: 0..6, startTime: HH:mm, endTime: HH:mm }]`), `preferredLocation` (`{ city, state, country, remoteAvailable }`, req), `experienceYears` (Int `0..60`), `experienceSummary?`, `isProfileComplete` (default `false`), `isPublicDirectoryVisible` (default `false`), `totalVerifiedHours` (`>= 0`).

### 9. `volunteerOpportunities` (`VolunteerOpportunity.ts`)
- `ngoProfileId` (`→ ngoProfiles`, req), `campaignId?` (`→ campaigns`), `title`, `description`, `requiredSkills` (normalized), `location` (`{ city, state, country, venue?, isRemote }`), `requiredVolunteers` (Int `>= 1`), `status` (`DRAFT|OPEN|CLOSED|CANCELLED`, default `OPEN`), `registrationMode?` (`INSTANT_CONFIRMATION|NGO_APPROVAL_REQUIRED`, default `INSTANT_CONFIRMATION`; legacy documents missing this field are treated as `INSTANT_CONFIRMATION` at runtime — no database migration or index change performed).

### 10. `volunteerShifts` (`VolunteerShift.ts`)
- `opportunityId` (`→ volunteerOpportunities`, req), `ngoProfileId` (`→ ngoProfiles`, req), `title`, `startTime`, `endTime` (`> startTime`), `location`, `maxCapacity` (Int `>= 1`), `confirmedCount` (Int `0..maxCapacity`; counts `APPROVED`, `COMPLETED`, `NO_SHOW` — incremented on `INSTANT_CONFIRMATION` registration or when NGO approves a `PENDING` registration; never incremented for `PENDING` rows), `status` (`SCHEDULED|IN_PROGRESS|COMPLETED|CANCELLED`).

### 11. `volunteerRegistrations` (`VolunteerRegistration.ts`)
- `volunteerUserId` (`→ users`, req), `opportunityId` (`→ volunteerOpportunities`, req), `shiftId` (`→ volunteerShifts`, req), `ngoProfileId` (`→ ngoProfiles`, req), `applicationDate`, `status` (`PENDING|APPROVED|REJECTED|CANCELLED|WITHDRAWN|COMPLETED|NO_SHOW`, schema default `PENDING`; runtime status is always explicitly derived server-side from the opportunity's `registrationMode`), `approvedBy?` (`→ users`; populated only for human NGO approvals, left unset for automatic `INSTANT_CONFIRMATION` approvals), `approvedAt?` (populated when `status` becomes `APPROVED`, left unset for `PENDING`), `cancelReason?`, `cancelledAt?`.

### 12. `attendance` (`Attendance.ts`)
- `registrationId` (`→ volunteerRegistrations`, req, **unique**), `shiftId` (`→ volunteerShifts`, req), `volunteerUserId` (`→ users`, req), `ngoProfileId` (`→ ngoProfiles`, req), `checkInTime?`, `checkOutTime?` (`>= checkInTime`), `hoursLogged` (`0..24`), `status` (`PRESENT|ABSENT|LATE|EXCUSED`), `verifiedBy` (`→ users`, req), `verifiedAt`, `notes?`. **Never modifies shift capacity.**

## Need-to-Action Intelligence (Member 5)

### 13. `ngoRequirements` (`NGORequirement.ts`)
- `ngoProfileId` (`→ ngoProfiles`, req), `campaignId?` (`→ campaigns`), `category` (resource enum), `resourceName`, `description?`, `unit` (lowercase, default `'units'`), `requiredQuantity` (Int `>= 1`), `onHandQuantity` (pre-existing stock, Int `>= 0`), `fulfilledQuantity` (verified ledger total, Int `>= 0`), `shortageQuantity` (derived `max(0, required - (onHand + fulfilled))`), `urgency` (`LOW|MEDIUM|HIGH|CRITICAL`), `requiredSkills[]`, `location` (`{ city, state, country, serviceArea? }`), `requiredByDate`, `status` (`OPEN|PARTIALLY_FULFILLED|FULFILLED|EXPIRED|CANCELLED`).

### 14. `contributions` (`Contribution.ts`)
- `requirementId` (`→ ngoRequirements`, req), `ngoProfileId` (`→ ngoProfiles`, req), `contributorUserId` (`→ users`, req), `contributionType` (`MONETARY_SANDBOX|IN_KIND`), `quantity` (Int `>= 1`), `unit` (lowercase), `donationId?` (`→ donations`, **required if `MONETARY_SANDBOX`**, unique partial), `contributionDate`, `status` (`PLEDGED|IN_TRANSIT|DELIVERED|VERIFIED|CANCELLED`), `isAnonymous`, `notes?`.

### 15. `resourceListings` (`ResourceListing.ts`)
- `ngoProfileId` (`→ ngoProfiles`, req), `category`, `resourceName`, `description?`, `totalQuantity` (Int `>= 1`), `allocatedQuantity` (Int `0..totalQuantity`), `availableQuantity` (derived `total - allocated`), `unit` (lowercase), `condition` (`NEW|GOOD|FAIR`), `location` (`{ city, state, country, addressLine? }`), `expiryDate?`, `status` (`AVAILABLE|PARTIALLY_ALLOCATED|ALLOCATED|EXPIRED|WITHDRAWN`).

### 16. `resourceRequests` (`ResourceRequest.ts`)
- `requestingNgoProfileId` (`→ ngoProfiles`, req, `!== owner`), `ownerNgoProfileId` (`→ ngoProfiles`, req), `resourceListingId` (`→ resourceListings`, req), `linkedRequirementId?` (`→ ngoRequirements`), `requestedQuantity` (Int `>= 1`), `requestDate`, `justification?`, `approvalStatus` (`PENDING|APPROVED|REJECTED|CANCELLED`), `fulfillmentStatus` (`NOT_STARTED|SCHEDULED|IN_TRANSIT|FULFILLED|CANCELLED`), `decidedByUserId?`, `decidedAt?`, `decisionNotes?`.

### 17. `resourceTransfers` (`ResourceTransfer.ts`)
- `resourceRequestId` (`→ resourceRequests`, req, **unique**), `sourceNgoProfileId` (`→ ngoProfiles`, req), `receivingNgoProfileId` (`→ ngoProfiles`, req, `!== source`), `resourceListingId` (`→ resourceListings`, req), `linkedRequirementId?` (`→ ngoRequirements`), `quantityTransferred` (Int `>= 1`), `unit` (lowercase), `transferDate`, `status` (`SCHEDULED|IN_TRANSIT|DELIVERED|CONFIRMED|CANCELLED`), `verifiedBy?`, `verifiedAt?`, `trackingNotes?`.

### 18. `requirementFulfillments` (`RequirementFulfillment.ts`)
- `requirementId` (`→ ngoRequirements`, req), `ngoProfileId` (`→ ngoProfiles`, req), `contributionId?` (`→ contributions`, mutually exclusive w/ `resourceTransferId`, **unique partial**), `resourceTransferId?` (`→ resourceTransfers`, **unique partial**), `fulfilledQuantity` (Int `>= 1`), `unit` (lowercase), `fulfillmentDate`, `verificationStatus` (`PENDING|VERIFIED|DISPUTED|REJECTED`), `evidenceUrls[]`, `recordedBy` (`→ users`, req), `verifiedBy?`, `verifiedAt?`, `notes?`.

## Platform-Wide Management (Member 1)

### 19. `notifications` (`Notification.ts`)
- `recipientUserId` (`→ users`, req), `type` (notification enum), `title` (max 120), `message` (max 500), `relatedEntityType?`, `relatedEntityId?`, `isRead` (default `false`), `readAt?`.

### 20. `consentRecords` (`ConsentRecord.ts`)
- `userId` (`→ users`, req), `consentType` (consent enum), `status` (`GRANTED|WITHDRAWN`), `policyVersion` (default `'1.0'`), `consentedAt`, `withdrawnAt?` (req if `WITHDRAWN`), `campaignId?` (`→ campaigns`), `notes?`.

### 21. `auditLogs` (`AuditLog.ts`)
- `actorUserId?` (`→ users`), `actorRole?`, `action` (req), `entityType` (req), `entityId?`, `timestamp`, `metadata` (sanitized Mixed, zero secrets), `requestId?`, `ipAddress?`.
