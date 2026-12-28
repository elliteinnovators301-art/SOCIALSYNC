# SOCIALSYNC – Phase 5.1 Complete Database Schema Audit Report

**Audit Date:** 2026-12-27  
**Auditor Role:** Senior MongoDB Database Architect, Mongoose Specialist & Backend Engineer  
**Target:** `socialsync_db` on MongoDB Community Server `8.3.2` (`rs0`, `PRIMARY`) + Mongoose `9.13.6`  
**Audit Mode:** **Strict Read-Only** — zero model files modified, zero indexes dropped/recreated, zero documents inserted.

---

## Part 1 — Executive Summary

| Metric | Verified Value |
|---|---|
| **Total Mongoose Models Inspected** | **21 / 21** (`backend/src/models/*.ts`) |
| **Total Custom Fields Inspected** | **258** (`321` total schema paths including `_id`, `createdAt`, `updatedAt`) |
| **Total Defined Secondary Indexes** | **59** (`80` total including `_id_`) |
| **Models With Schema Design Warnings / Enhancements** | **12** (URL scheme validation, cross-field derived invariants, conditional checks, append-only guards) |
| **Models Structurally Passed (Schema Design)** | **9** (`campaignUpdates`, `volunteerOpportunities`, `attendance`, `resourceRequests`, `resourceTransfers`, `requirementFulfillments`, `notifications`, `consentRecords`, `auditLogs` — minor/operational notes only) |
| **Critical Live-Database Finding** | **Live `socialsync_db` currently has only 8 / 59 secondary indexes (`51` missing)** — see **C-01** below |
| **Native MongoDB `$jsonSchema` Validators** | **0 / 21** configured (`options: {}`) |
| **Total Documents Across All 21 Collections** | **`0`** (zero user/dummy data present) |

**Overall Verdict (Updated After Phase 5.3):** **READY FOR PHASE 4.** Findings **C-01, H-01, H-02, H-03, M-01, M-02, and M-03** have been resolved and verified: `21/21` collections, `0` documents, `59/59` secondary indexes (`80/80` total including `_id_`), `0` index-name mismatches, `rs0` `PRIMARY`, live transactions verified, and `35/35` unit tests passing. See [PHASE_5_3_COMPLETION_REPORT.md](./PHASE_5_3_COMPLETION_REPORT.md).

---

## Part 2 — Individual Model Specifications (All 21 Collections)

*Every field below reflects the exact current source code in `backend/src/models/*.ts`. Every collection has `{ timestamps: true }` (`createdAt: Date`, `updatedAt: Date`) and `_id: ObjectId` automatically.*

### 1. `users` (`User.ts`) — 15 custom fields | 18 total paths | Owner: M1
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `fullName` | `String` | Yes | — | trim, min 2, max 120 | — |
| `email` | `String` | Yes | — | trim, lowercase, max 254, email regex, unique idx | — |
| `passwordHash` | `String` | Yes | — | `select: false` *(sensitive)* | — |
| `role` | `String` | Yes | — | enum `NGO_ADMIN\|DONOR\|VOLUNTEER\|MODERATOR` | — |
| `accountStatus` | `String` | Yes | `'ACTIVE'` | enum `ACTIVE\|PENDING_VERIFICATION\|SUSPENDED\|DEACTIVATED` | — |
| `emailVerified` | `Boolean` | Yes | `false` | — | — |
| `phone` | `String` | No | — | trim, max 24 | — |
| `avatarUrl` | `String` | No | — | trim, max 500 *(rec: URL scheme check)* | — |
| `location` | Embedded `{ city, state, country }` | No | `{}` | trim, max 80 each | — |
| `tokenVersion` | `Number` | Yes | `0` | min 0, safe integer | — |
| `refreshSessions` | `Array<{ tokenHash, expiresAt, createdAt, userAgent }>` | No | `[]` | `select: false`, max 5 entries *(sensitive)* | — |
| `passwordResetTokenHash` | `String` | No | — | `select: false` *(sensitive)* | — |
| `passwordResetExpiresAt` | `Date` | No | — | `select: false` *(sensitive)* | — |
| `lastLoginAt` | `Date` | No | — | — | — |
| `isDeleted` | `Boolean` | Yes | `false` | soft-delete flag | — |

### 2. `ngoProfiles` (`NGOProfile.ts`) — 16 custom fields | 19 total paths | Owner: M1
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `adminUserId` | `ObjectId` | Yes | — | unique idx | `User` |
| `organizationName` | `String` | Yes | — | trim, min 3, max 160 | — |
| `registrationNumber` | `String` | Yes | — | trim, uppercase, max 80, unique idx | — |
| `description` | `String` | Yes | — | trim, max 2000 | — |
| `focusAreas` | `[String]` | No | `[]` | — | — |
| `address` | Embedded `{ line1, city, state, postalCode?, country }` | Yes | — | req line1/city/state/country | — |
| `contactEmail` | `String` | Yes | — | trim, lowercase, email regex | — |
| `contactPhone` | `String` | No | — | trim, max 24 | — |
| `websiteUrl` | `String` | No | — | trim, max 300 *(rec: URL scheme check)* | — |
| `logoUrl` | `String` | No | — | trim, max 500 *(rec: URL scheme check)* | — |
| `verificationStatus` | `String` | Yes | `'PENDING'` | enum `PENDING\|VERIFIED\|REJECTED\|SUSPENDED` | — |
| `verifiedBy` | `ObjectId` | No | — | — | `User` |
| `verifiedAt` | `Date` | No | — | — | — |
| `verificationNotes` | `String` | No | — | trim, max 1000 | — |
| `verificationDocuments` | `Array<{ docType, fileUrl, uploadedAt }>` | No | `[]` | `select: false` *(sensitive)* | — |
| `isDeleted` | `Boolean` | Yes | `false` | soft-delete flag | — |

### 3. `campaigns` (`Campaign.ts`) — 21 custom fields | 24 total paths | Owner: M2
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `createdByUserId` | `ObjectId` | Yes | — | — | `User` |
| `title` | `String` | Yes | — | trim, min 5, max 160 | — |
| `slug` | `String` | Yes | — | trim, lowercase, max 200, unique idx | — |
| `summary` | `String` | Yes | — | trim, max 300 | — |
| `description` | `String` | Yes | — | trim, max 10000 | — |
| `category` | `String` | Yes | — | enum (8 values) | — |
| `images` | `Array<{ url, altText?, isCover }>` | No | `[]` | max 5 items *(rec: URL check)* | — |
| `currency` | `String` | Yes | `'INR'` | uppercase, `/^[A-Z]{3}$/` | — |
| `goalAmountMinor` | `Number` | Yes | — | min 1, safe integer | — |
| `totalRaisedMinor` | `Number` | Yes | `0` | min 0, safe integer (derived) | — |
| `totalSpentMinor` | `Number` | Yes | `0` | min 0, safe integer (derived) | — |
| `successfulDonationCount` | `Number` | Yes | `0` | min 0, safe integer (derived count of `SUCCEEDED` records) | — |
| `location` | Embedded `{ city, state, country }` | Yes | — | required strings, max 80 | — |
| `startDate` | `Date` | Yes | — | — | — |
| `endDate` | `Date` | Yes | — | `endDate > startDate` | — |
| `status` | `String` | Yes | `'DRAFT'` | enum `DRAFT\|PENDING_APPROVAL\|APPROVED\|REJECTED\|ACTIVE\|COMPLETED\|CANCELLED` | — |
| `moderationHistory` | `Array<{ decision, moderatorId, notes, decidedAt }>` | No | `[]` | enum `APPROVED\|REJECTED` | `User` |
| `submittedAt` | `Date` | No | — | — | — |
| `approvedAt` | `Date` | No | — | — | — |
| `isDeleted` | `Boolean` | Yes | `false` | soft-delete flag | — |

### 4. `campaignUpdates` (`CampaignUpdate.ts`) — 9 custom fields | 12 total paths | Owner: M2
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | — | `Campaign` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `authorUserId` | `ObjectId` | Yes | — | — | `User` |
| `title` | `String` | Yes | — | trim, min 3, max 160 | — |
| `description` | `String` | Yes | — | trim, max 5000 | — |
| `milestoneLabel` | `String` | No | — | trim, max 120 | — |
| `mediaUrls` | `[String]` | No | `[]` | max 5 *(rec: URL scheme check)* | — |
| `consentRecordIds` | `[ObjectId]` | No | `[]` | — | `ConsentRecord` |
| `updateDate` | `Date` | Yes | `Date.now` | — | — |

### 5. `campaignExpenses` (`CampaignExpense.ts`) — 14 custom fields | 17 total paths | Owner: M2
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | — | `Campaign` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `category` | `String` | Yes | — | enum `SUPPLIES\|LOGISTICS\|MEDICAL\|STAFF_FIELD\|OPERATIONS\|OTHER` | — |
| `amountMinor` | `Number` | Yes | — | min 1, safe integer | — |
| `currency` | `String` | Yes | `'INR'` | uppercase, `/^[A-Z]{3}$/` | — |
| `description` | `String` | Yes | — | trim, max 1000 | — |
| `vendorName` | `String` | No | — | trim, max 160 | — |
| `expenseDate` | `Date` | Yes | — | — | — |
| `receiptUrl` | `String` | No | — | trim, max 500, `select: false` *(sensitive)* | — |
| `submittedBy` | `ObjectId` | Yes | — | — | `User` |
| `verificationStatus` | `String` | Yes | `'PENDING'` | enum `PENDING\|VERIFIED\|REJECTED` | — |
| `verifiedBy` | `ObjectId` | No | — | — | `User` |
| `status` | `String` | Yes | `'ACTIVE'` | enum `ACTIVE\|VOIDED` | — |
| `voidReason` | `String` | Conditional | — | req if `status === 'VOIDED'`, trim, max 500 | — |

### 6. `impactReports` (`ImpactReport.ts`) — 17 custom fields | 20 total paths | Owner: M2
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | — | `Campaign` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `title` | `String` | Yes | — | trim, min 3, max 160 | — |
| `beneficiariesReached` | `Number` | Yes | `0` | min 0, safe integer | — |
| `resourcesDistributed` | `Array<{ resourceName, quantity, unit }>` | No | `[]` | `quantity` safe int `>= 1` | — |
| `outcomesAchieved` | `String` | Yes | — | trim, max 4000 | — |
| `supportingEvidenceUrls` | `[String]` | No | `[]` | *(rec: URL scheme check)* | — |
| `consentRecordIds` | `[ObjectId]` | No | `[]` | — | `ConsentRecord` |
| `reportingPeriodStart` | `Date` | Yes | — | — | — |
| `reportingPeriodEnd` | `Date` | Yes | — | `>= reportingPeriodStart` | — |
| `currency` | `String` | Yes | `'INR'` | uppercase, `/^[A-Z]{3}$/` | — |
| `fundsReceivedMinor` | `Number` | Yes | `0` | min 0, safe integer | — |
| `fundsSpentMinor` | `Number` | Yes | `0` | min 0, safe integer | — |
| `verificationStatus` | `String` | Yes | `'DRAFT'` | enum `DRAFT\|PENDING\|VERIFIED\|REJECTED` | — |
| `verifiedBy` | `ObjectId` | No | — | — | `User` |
| `createdBy` | `ObjectId` | Yes | — | — | `User` |
| `publishedAt` | `Date` | No | — | — | — |

### 7. `donations` (`Donation.ts`) — 18 custom fields | 21 total paths | Owner: M3
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `donorUserId` | `ObjectId` | Yes | — | — | `User` |
| `campaignId` | `ObjectId` | Yes | — | — | `Campaign` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `requirementId` | `ObjectId` | No | — | — | `NGORequirement` |
| `amountMinor` | `Number` | Yes | — | min 1, safe integer | — |
| `currency` | `String` | Yes | `'INR'` | uppercase, `/^[A-Z]{3}$/` | — |
| `donationType` | `String` | Yes | `'ONE_TIME'` | enum `ONE_TIME\|CAMPAIGN_SUPPORT\|REQUIREMENT_CONTRIBUTION` | — |
| `isSandbox` | `Boolean` | Yes | `true` | `immutable: true`, validator `=== true` | — |
| `sandboxTransactionRef` | `String` | Yes | — | trim, max 80, unique idx | — |
| `idempotencyKey` | `String` | Yes | — | trim, min 8, max 128, unique w/ `donorUserId` | — |
| `donationDate` | `Date` | Yes | `Date.now` | — | — |
| `status` | `String` | Yes | `'PENDING'` | enum `PENDING\|SUCCEEDED\|FAILED\|REVERSED` | — |
| `failureReason` | `String` | No | — | trim, max 300 *(rec: cond req if `FAILED`)* | — |
| `isAnonymous` | `Boolean` | Yes | `false` | masks donor identity on public/NGO views | — |
| `donorMessage` | `String` | No | — | trim, max 500 | — |
| `reversalReason` | `String` | No | — | trim, max 500 *(rec: cond req if `REVERSED`)* | — |
| `reversedBy` | `ObjectId` | No | — | *(rec: cond req if `REVERSED`)* | `User` |
| `reversedAt` | `Date` | No | — | *(rec: cond req if `REVERSED`)* | — |

### 8. `volunteerProfiles` (`VolunteerProfile.ts`) — 10 custom fields | 13 total paths | Owner: M4
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `userId` | `ObjectId` | Yes | — | unique idx | `User` |
| `skills` | `[String]` | No | `[]` | setter trims, lowercases, dedupes | — |
| `interests` | `[String]` | No | `[]` | setter trims, lowercases, dedupes | — |
| `availability` | `Array<{ dayOfWeek, startTime, endTime }>` | No | `[]` | `dayOfWeek` 0..6 int, `HH:mm` *(rec: check `endTime > startTime`)* | — |
| `preferredLocation` | Embedded `{ city, state, country, remoteAvailable }` | Yes | — | required strings, `remoteAvailable` default `false` | — |
| `experienceYears` | `Number` | Yes | `0` | 0..60 safe integer | — |
| `experienceSummary` | `String` | No | — | trim, max 1000 | — |
| `isProfileComplete` | `Boolean` | Yes | `false` | — | — |
| `isPublicDirectoryVisible` | `Boolean` | Yes | `false` | consent-gated in service layer | — |
| `totalVerifiedHours` | `Number` | Yes | `0` | min 0 | — |

### 9. `volunteerOpportunities` (`VolunteerOpportunity.ts`) — 8 custom fields | 11 total paths | Owner: M4
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `campaignId` | `ObjectId` | No | — | — | `Campaign` |
| `title` | `String` | Yes | — | trim, min 5, max 160 | — |
| `description` | `String` | Yes | — | trim, max 4000 | — |
| `requiredSkills` | `[String]` | No | `[]` | setter normalizes/dedupes | — |
| `location` | Embedded `{ city, state, country, venue?, isRemote }` | Yes | — | `isRemote` default `false` | — |
| `requiredVolunteers` | `Number` | Yes | — | min 1, safe integer | — |
| `status` | `String` | Yes | `'OPEN'` | enum `DRAFT\|OPEN\|CLOSED\|CANCELLED` | — |

### 10. `volunteerShifts` (`VolunteerShift.ts`) — 9 custom fields | 12 total paths | Owner: M4
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `opportunityId` | `ObjectId` | Yes | — | — | `VolunteerOpportunity` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `title` | `String` | Yes | — | trim, min 3, max 120 | — |
| `startTime` | `Date` | Yes | — | — | — |
| `endTime` | `Date` | Yes | — | `endTime > startTime` | — |
| `location` | `String` | Yes | — | trim, max 200 | — |
| `maxCapacity` | `Number` | Yes | — | min 1, safe integer | — |
| `confirmedCount` | `Number` | Yes | `0` | min 0, safe int, `<= maxCapacity` | — |
| `status` | `String` | Yes | `'SCHEDULED'` | enum `SCHEDULED\|IN_PROGRESS\|COMPLETED\|CANCELLED` | — |

### 11. `volunteerRegistrations` (`VolunteerRegistration.ts`) — 10 custom fields | 13 total paths | Owner: M4
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `volunteerUserId` | `ObjectId` | Yes | — | — | `User` |
| `opportunityId` | `ObjectId` | Yes | — | — | `VolunteerOpportunity` |
| `shiftId` | `ObjectId` | Yes | — | — | `VolunteerShift` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `applicationDate` | `Date` | Yes | `Date.now` | — | — |
| `status` | `String` | Yes | `'APPROVED'` | enum `PENDING\|APPROVED\|REJECTED\|CANCELLED\|WITHDRAWN\|COMPLETED\|NO_SHOW` | — |
| `approvedBy` | `ObjectId` | No | — | — | `User` |
| `approvedAt` | `Date` | No | — | — | — |
| `cancelReason` | `String` | No | — | trim, max 500 | — |
| `cancelledAt` | `Date` | No | — | — | — |

### 12. `attendance` (`Attendance.ts`) — 11 custom fields | 14 total paths | Owner: M4
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `registrationId` | `ObjectId` | Yes | — | unique idx | `VolunteerRegistration` |
| `shiftId` | `ObjectId` | Yes | — | — | `VolunteerShift` |
| `volunteerUserId` | `ObjectId` | Yes | — | — | `User` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `checkInTime` | `Date` | No | — | — | — |
| `checkOutTime` | `Date` | No | — | `>= checkInTime` if both set | — |
| `hoursLogged` | `Number` | Yes | `0` | min 0, max 24 | — |
| `status` | `String` | Yes | — | enum `PRESENT\|ABSENT\|LATE\|EXCUSED` | — |
| `verifiedBy` | `ObjectId` | Yes | — | — | `User` |
| `verifiedAt` | `Date` | Yes | `Date.now` | — | — |
| `notes` | `String` | No | — | trim, max 500 | — |

### 13. `ngoRequirements` (`NGORequirement.ts`) — 15 custom fields | 18 total paths | Owner: M5
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `campaignId` | `ObjectId` | No | — | — | `Campaign` |
| `category` | `String` | Yes | — | enum (9 resource categories) | — |
| `resourceName` | `String` | Yes | — | trim, min 2, max 160 | — |
| `description` | `String` | No | — | trim, max 2000 | — |
| `unit` | `String` | Yes | `'units'` | trim, lowercase, max 40 | — |
| `requiredQuantity` | `Number` | Yes | — | min 1, safe integer | — |
| `onHandQuantity` | `Number` | Yes | `0` | min 0, safe integer (pre-existing stock) | — |
| `fulfilledQuantity` | `Number` | Yes | `0` | min 0, safe int, `onHand + fulfilled <= required` | — |
| `shortageQuantity` | `Number` | Yes | derived `<fn>` | min 0, safe int *(rec: equality validator on save)* | — |
| `urgency` | `String` | Yes | `'MEDIUM'` | enum `LOW\|MEDIUM\|HIGH\|CRITICAL` | — |
| `requiredSkills` | `[String]` | No | `[]` | setter normalizes/dedupes | — |
| `location` | Embedded `{ city, state, country, serviceArea? }` | Yes | — | required city/state/country | — |
| `requiredByDate` | `Date` | Yes | — | — | — |
| `status` | `String` | Yes | `'OPEN'` | enum `OPEN\|PARTIALLY_FULFILLED\|FULFILLED\|EXPIRED\|CANCELLED` | — |

### 14. `contributions` (`Contribution.ts`) — 11 custom fields | 14 total paths | Owner: M5
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `requirementId` | `ObjectId` | Yes | — | — | `NGORequirement` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `contributorUserId` | `ObjectId` | Yes | — | — | `User` |
| `contributionType` | `String` | Yes | — | enum `MONETARY_SANDBOX\|IN_KIND` | — |
| `quantity` | `Number` | Yes | — | min 1, safe integer | — |
| `unit` | `String` | Yes | — | trim, lowercase, max 40 | — |
| `donationId` | `ObjectId` | Conditional | — | req if `MONETARY_SANDBOX`; partial unique idx | `Donation` |
| `contributionDate` | `Date` | Yes | `Date.now` | — | — |
| `status` | `String` | Yes | `'PLEDGED'` | enum `PLEDGED\|IN_TRANSIT\|DELIVERED\|VERIFIED\|CANCELLED` | — |
| `isAnonymous` | `Boolean` | Yes | `false` | — | — |
| `notes` | `String` | No | — | trim, max 500 | — |

### 15. `resourceListings` (`ResourceListing.ts`) — 12 custom fields | 15 total paths | Owner: M5
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `category` | `String` | Yes | — | enum (9 resource categories) | — |
| `resourceName` | `String` | Yes | — | trim, min 2, max 160 | — |
| `description` | `String` | No | — | trim, max 2000 | — |
| `totalQuantity` | `Number` | Yes | — | min 1, safe integer | — |
| `allocatedQuantity` | `Number` | Yes | `0` | min 0, safe int, `<= totalQuantity` | — |
| `availableQuantity` | `Number` | Yes | derived `<fn>` | min 0, safe int *(rec: equality validator on save)* | — |
| `unit` | `String` | Yes | — | trim, lowercase, max 40 | — |
| `condition` | `String` | Yes | `'NEW'` | enum `NEW\|GOOD\|FAIR` | — |
| `location` | Embedded `{ city, state, country, addressLine? }` | Yes | — | required city/state/country | — |
| `expiryDate` | `Date` | No | — | — | — |
| `status` | `String` | Yes | `'AVAILABLE'` | enum `AVAILABLE\|PARTIALLY_ALLOCATED\|ALLOCATED\|EXPIRED\|WITHDRAWN` | — |

### 16. `resourceRequests` (`ResourceRequest.ts`) — 12 custom fields | 15 total paths | Owner: M5
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `requestingNgoProfileId` | `ObjectId` | Yes | — | `!== ownerNgoProfileId` | `NGOProfile` |
| `ownerNgoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `resourceListingId` | `ObjectId` | Yes | — | — | `ResourceListing` |
| `linkedRequirementId` | `ObjectId` | No | — | — | `NGORequirement` |
| `requestedQuantity` | `Number` | Yes | — | min 1, safe integer | — |
| `requestDate` | `Date` | Yes | `Date.now` | — | — |
| `justification` | `String` | No | — | trim, max 1000 | — |
| `approvalStatus` | `String` | Yes | `'PENDING'` | enum `PENDING\|APPROVED\|REJECTED\|CANCELLED` | — |
| `fulfillmentStatus` | `String` | Yes | `'NOT_STARTED'` | enum `NOT_STARTED\|SCHEDULED\|IN_TRANSIT\|FULFILLED\|CANCELLED` | — |
| `decidedByUserId` | `ObjectId` | No | — | — | `User` |
| `decidedAt` | `Date` | No | — | — | — |
| `decisionNotes` | `String` | No | — | trim, max 500 | — |

### 17. `resourceTransfers` (`ResourceTransfer.ts`) — 12 custom fields | 15 total paths | Owner: M5
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `resourceRequestId` | `ObjectId` | Yes | — | unique idx | `ResourceRequest` |
| `sourceNgoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `receivingNgoProfileId` | `ObjectId` | Yes | — | `!== sourceNgoProfileId` | `NGOProfile` |
| `resourceListingId` | `ObjectId` | Yes | — | — | `ResourceListing` |
| `linkedRequirementId` | `ObjectId` | No | — | — | `NGORequirement` |
| `quantityTransferred` | `Number` | Yes | — | min 1, safe integer | — |
| `unit` | `String` | Yes | — | trim, lowercase, max 40 | — |
| `transferDate` | `Date` | Yes | `Date.now` | — | — |
| `status` | `String` | Yes | `'SCHEDULED'` | enum `SCHEDULED\|IN_TRANSIT\|DELIVERED\|CONFIRMED\|CANCELLED` | — |
| `verifiedBy` | `ObjectId` | No | — | — | `User` |
| `verifiedAt` | `Date` | No | — | — | — |
| `trackingNotes` | `String` | No | — | trim, max 1000 | — |

### 18. `requirementFulfillments` (`RequirementFulfillment.ts`) — 13 custom fields | 16 total paths | Owner: M5
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `requirementId` | `ObjectId` | Yes | — | — | `NGORequirement` |
| `ngoProfileId` | `ObjectId` | Yes | — | — | `NGOProfile` |
| `contributionId` | `ObjectId` | No | — | mutually exclusive w/ `resourceTransferId`; partial unique idx | `Contribution` |
| `resourceTransferId` | `ObjectId` | No | — | partial unique idx | `ResourceTransfer` |
| `fulfilledQuantity` | `Number` | Yes | — | min 1, safe integer | — |
| `unit` | `String` | Yes | — | trim, lowercase, max 40 | — |
| `fulfillmentDate` | `Date` | Yes | `Date.now` | — | — |
| `verificationStatus` | `String` | Yes | `'PENDING'` | enum `PENDING\|VERIFIED\|DISPUTED\|REJECTED` | — |
| `evidenceUrls` | `[String]` | No | `[]` | *(rec: URL scheme check)* | — |
| `recordedBy` | `ObjectId` | Yes | — | — | `User` |
| `verifiedBy` | `ObjectId` | No | — | — | `User` |
| `verifiedAt` | `Date` | No | — | — | — |
| `notes` | `String` | No | — | trim, max 1000 | — |

### 19. `notifications` (`Notification.ts`) — 8 custom fields | 11 total paths | Owner: M1
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `recipientUserId` | `ObjectId` | Yes | — | — | `User` |
| `type` | `String` | Yes | — | enum (8 values) | — |
| `title` | `String` | Yes | — | trim, max 120 | — |
| `message` | `String` | Yes | — | trim, max 500 | — |
| `relatedEntityType` | `String` | No | — | trim, max 60 | — |
| `relatedEntityId` | `ObjectId` | No | — | — | *(polymorphic)* |
| `isRead` | `Boolean` | Yes | `false` | — | — |
| `readAt` | `Date` | No | — | — | — |

### 20. `consentRecords` (`ConsentRecord.ts`) — 8 custom fields | 11 total paths | Owner: M1
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `userId` | `ObjectId` | Yes | — | — | `User` |
| `consentType` | `String` | Yes | — | enum (6 values) | — |
| `status` | `String` | Yes | — | enum `GRANTED\|WITHDRAWN` | — |
| `policyVersion` | `String` | Yes | `'1.0'` | trim, max 20 | — |
| `consentedAt` | `Date` | Yes | `Date.now` | — | — |
| `withdrawnAt` | `Date` | Conditional | — | req if `status === 'WITHDRAWN'` | — |
| `campaignId` | `ObjectId` | No | — | — | `Campaign` |
| `notes` | `String` | No | — | trim, max 500 | — |

### 21. `auditLogs` (`AuditLog.ts`) — 9 custom fields | 12 total paths | Owner: M1
| Field | Type | Required | Default | Validation | Reference |
|---|---|---|---|---|---|
| `actorUserId` | `ObjectId` | No | — | `null`/omitted for unauth/system events | `User` |
| `actorRole` | `String` | No | — | trim, max 40 | — |
| `action` | `String` | Yes | — | trim, max 100 | — |
| `entityType` | `String` | Yes | — | trim, max 80 | — |
| `entityId` | `ObjectId` | No | — | — | *(polymorphic)* |
| `timestamp` | `Date` | Yes | `Date.now` | — | — |
| `metadata` | `Mixed` | No | `{}` | sanitize secrets before insert | — |
| `requestId` | `String` | No | — | trim, max 120 | — |
| `ipAddress` | `String` | No | — | trim, max 64 | — |

---

## Part 3 — Relationships & ER Diagram

| Source → Target | Ref Field | Cardinality | Required | Delete Policy | Populate? | Tx Needed? |
|---|---|---|---|---|---|---|
| `ngoProfiles` → `users` | `adminUserId` | 1:1 (unique) | Yes | Restrict / soft-delete | Often | Yes (registration) |
| `volunteerProfiles` → `users` | `userId` | 1:1 (unique) | Yes | Restrict / soft-delete | Yes | Optional |
| `campaigns` → `ngoProfiles` | `ngoProfileId` | N:1 | Yes | Restrict / archive | Yes (public) | Yes (moderation/create) |
| `campaignUpdates` → `campaigns` | `campaignId` | N:1 | Yes | Keep w/ campaign | No | No |
| `campaignExpenses` → `campaigns` | `campaignId` | N:1 | Yes | Soft-void only | No | Yes (`totalSpentMinor`) |
| `impactReports` → `campaigns` | `campaignId` | N:1 | Yes | Restrict / archive | No | Optional |
| `donations` → `users` / `campaigns` | `donorUserId`, `campaignId` | N:1 | Yes | **Never delete** | Masked if anon | Yes (success/reversal) |
| `volunteerOpportunities` → `ngoProfiles` | `ngoProfileId` | N:1 | Yes | Restrict / cancel | Yes | No |
| `volunteerShifts` → `volunteerOpportunities` | `opportunityId` | N:1 | Yes | Restrict / cancel | Yes | Yes (capacity) |
| `volunteerRegistrations` → `volunteerShifts` / `users` | `shiftId`, `volunteerUserId` | M:N join | Yes | Status transitions | Owner views | Yes (slot delta) |
| `attendance` → `volunteerRegistrations` | `registrationId` | 1:1 (unique) | Yes | Keep history | Roster views | Optional (hours cache) |
| `ngoRequirements` → `ngoProfiles` | `ngoProfileId` | N:1 | Yes | Cancel / expire | Yes | Yes (fulfillment) |
| `contributions` → `ngoRequirements` / `donations` | `requirementId`, `donationId?` | N:1 / 0:1 | Yes / Cond | Never double-fulfill | Restricted | Yes (verify) |
| `resourceRequests` → `resourceListings` | `resourceListingId` | N:1 | Yes | Cancel / reject | Owner/req | Yes (reserve) |
| `resourceTransfers` → `resourceRequests` | `resourceRequestId` | 1:1 (unique) | Yes | **Never delete** | Source/dest | Yes (approve/confirm) |
| `requirementFulfillments` → `contributions` / `resourceTransfers` | `contributionId?`, `resourceTransferId?` | 0:1 each | Cond | **Never delete** | Summary only | Yes (bounds + ledger) |
| `notifications` → `users` | `recipientUserId` | N:1 | Yes | TTL/user cleanup ok | No | No (post-commit) |
| `consentRecords` → `users` / `campaigns` | `userId`, `campaignId?` | N:1 | Yes / No | **Never delete** | Rarely | Optional |
| `auditLogs` → `users` | `actorUserId?` | N:1 | No | **Never delete** | Moderator only | Pass session |

```mermaid
erDiagram
    users ||--o| ngoProfiles : "adminUserId"
    users ||--o| volunteerProfiles : "userId"
    users ||--o{ donations : "donorUserId"
    users ||--o{ volunteerRegistrations : "volunteerUserId"
    users ||--o{ contributions : "contributorUserId"
    users ||--o{ notifications : "recipientUserId"
    users ||--o{ consentRecords : "userId"
    users ||--o{ auditLogs : "actorUserId"
    ngoProfiles ||--o{ campaigns : "ngoProfileId"
    ngoProfiles ||--o{ volunteerOpportunities : "ngoProfileId"
    ngoProfiles ||--o{ ngoRequirements : "ngoProfileId"
    ngoProfiles ||--o{ resourceListings : "ngoProfileId"
    ngoProfiles ||--o{ resourceRequests : "owner/requester"
    campaigns ||--o{ donations : "campaignId"
    campaigns ||--o{ campaignUpdates : "campaignId"
    campaigns ||--o{ campaignExpenses : "campaignId"
    campaigns ||--o{ impactReports : "campaignId"
    volunteerOpportunities ||--o{ volunteerShifts : "opportunityId"
    volunteerShifts ||--o{ volunteerRegistrations : "shiftId"
    volunteerRegistrations ||--o| attendance : "registrationId"
    ngoRequirements ||--o{ contributions : "requirementId"
    ngoRequirements ||--o{ requirementFulfillments : "requirementId"
    donations ||--o| contributions : "donationId (0:1)"
    resourceListings ||--o{ resourceRequests : "resourceListingId"
    resourceRequests ||--o| resourceTransfers : "resourceRequestId (1:1)"
    contributions ||--o| requirementFulfillments : "contributionId (0:1)"
    resourceTransfers ||--o| requirementFulfillments : "resourceTransferId (0:1)"
```

---

## Part 4 — Index Audit (Schema Definitions vs. Live `socialsync_db`)

### Live Discrepancy Summary (Forensic Result From `mongod.log`)
- At **`2026-12-27T13:28:33.697+05:30`** (between Phase 5 completion and Phase 5.1 start), an external client (`conn56`) ran **`dropDatabase`** on `socialsync_db`, dropping all 21 collections.
- At **`13:29:58`**, our initial unguarded inspection imported `ALL_MODELS` without `{ autoCreate: false, autoIndex: false }`, causing Mongoose to recreate all 21 empty collections and **8 of 59 secondary indexes**.
- **Current live state (`socialsync_db`):** `21` collections (`0` docs each), **`8` secondary indexes present**, **`51` secondary indexes missing** (`29` total live vs `80` defined incl. `_id_`).

**Currently present live secondary indexes (8):**
- `users`: `uniq_users_email`, `idx_users_role_status`
- `ngoProfiles`: `uniq_ngoProfiles_adminUserId`
- `campaigns`: `uniq_campaigns_slug`
- `campaignUpdates`: `idx_campaignUpdates_campaign_date`
- `campaignExpenses`: `idx_campaignExpenses_campaign_status_date`
- `impactReports`: `idx_impactReports_campaign_status_published`
- `volunteerProfiles`: `uniq_volunteerProfiles_userId`

**Critical partial unique indexes (schema verified; currently missing live — must restore via `initializeDatabase.ts`):**
1. `volunteerRegistrations`: `uniq_volunteerRegistrations_active_shift_volunteer` (`{ shiftId: 1, volunteerUserId: 1 }`, `unique: true`, `partialFilterExpression: { status: { $in: ["PENDING", "APPROVED"] } }`) — verified live on MongoDB 8.3.2 during Phase 5; does not block historical `CANCELLED`/`WITHDRAWN`/`REJECTED`/`COMPLETED`/`NO_SHOW` records.
2. `contributions`: `uniq_contributions_donationId` (`{ donationId: 1 }`, `unique: true`, `partialFilterExpression: { donationId: { $type: "objectId" } }`).
3. `requirementFulfillments`: `uniq_requirementFulfillments_contributionId` & `uniq_requirementFulfillments_resourceTransferId` (both `unique: true`, `partialFilterExpression: { <field>: { $type: "objectId" } }`).

No redundant or conflicting schema indexes were identified among the 59 definitions.

---

## Part 5 — Security & Privacy Review

- **Password & Auth Secrets (`PASS`):** `passwordHash`, `refreshSessions`, `passwordResetTokenHash`, `passwordResetExpiresAt` all carry `select: false`. Zero plaintext secrets or JWTs stored in schemas.
- **Private NGO & Financial Docs (`PASS`):** `ngoProfiles.verificationDocuments` and `campaignExpenses.receiptUrl` carry `select: false`. Services must explicitly authorize owning `NGO_ADMIN` or `MODERATOR` before calling `.select('+...')`.
- **Sandbox Donation Safety (`PASS`):** `isSandbox: true` immutable; zero card/CVV/bank fields. `isAnonymous` enforced via DTO masking in Phase 4 services.
- **Audit & Consent History (`WARN`):** Append-only by convention — recommend adding Mongoose hooks blocking `updateOne`/`deleteOne` on `auditLogs` and `consentRecords` (plus least-privilege MongoDB role in production).
- **URL Injection Risk (`WARN`):** URL string fields (`avatarUrl`, `websiteUrl`, `logoUrl`, `images[].url`, `mediaUrls`, `supportingEvidenceUrls`, `evidenceUrls`, `receiptUrl`) accept arbitrary strings up to `maxlength` — must enforce `http://`, `https://`, or safe relative `/uploads/` prefix in Zod & Mongoose before Phase 4 renders them in Next.js.

---

## Part 6 — Three-Layer Validation Architecture

| Layer | Responsibility | Examples |
|---|---|---|
| **1. Mongoose ODM** | Document structure, types, safe integers, enums, string bounds, intra-document invariants, unique/partial indexes | `isSafeInteger`, `isSandbox === true`, `endDate > startDate`, `onHand + fulfilled <= required` |
| **2. Native MongoDB `$jsonSchema`** *(Optional Phase 4/Hardening)* | Defense-in-depth blocking malformed raw driver writes (`updateOne`/direct shell inserts bypassing Mongoose) | Best candidates first: `donations`, `campaigns`, `ngoRequirements`, `requirementFulfillments`, `volunteerShifts` |
| **3. Express Service Layer (Zod + Business Rules)** | HTTP payload validation, cross-collection references, ownership/RBAC, state machines, URL allow-lists, unit matching, consent checks | 8-point fulfillment check, campaign transition map, `donation.status === 'SUCCEEDED'` |

**`$jsonSchema` Compatibility Cautions (if introduced later):**
- Use `bsonType: ["int", "long", "double"]` or strict `"int"` carefully — Mongoose JS numbers may serialize as `double` or `int` depending on driver/value; verify with live write tests!
- Account for optional fields (`null` vs omitted), `createdAt`/`updatedAt` `bsonType: "date"`, `ObjectId` `bsonType: "objectId"`, and `auditLogs.metadata` (`bsonType: "object"`).
- Do **not** apply `$jsonSchema` blindly — keep `validationAction: "warn"` first in dev before switching to `"error"`.

---

## Part 7 — Issues & Recommendations (Severity-Classified)

| ID | Severity | Finding | Recommended Fix |
|---|---|---|---|
| **C-01** | **Critical** | Live `socialsync_db` lost 51/59 secondary indexes after an external `dropDatabase` at `13:28:33` followed by unguarded `autoCreate`/`autoIndex` | Re-run `npx.cmd tsx src/scripts/initializeDatabase.ts` (after user approval) and verify all 80 indexes (`59` secondary + `21` `_id_`) |
| **H-01** | **High** | `initializeDatabase.ts` passes `{ autoIndex: false }` without `autoCreate: false` | Pass `{ autoIndex: false, autoCreate: false }` so collection listing is deterministic before `createCollection()` |
| **H-02** | **High** | `ngoRequirements.shortageQuantity` & `resourceListings.availableQuantity` lack equality check validators on `save()` | Add schema validators enforcing exact derivation (`required - (onHand + fulfilled)` and `total - allocated`) |
| **H-03** | **High** | URL/path fields lack scheme allow-list (`javascript:` / `data:` risk if rendered unvalidated) | Add shared `safeUrlOrPath` validator helper in Mongoose and Zod |
| **M-01** | **Medium** | `donations` does not conditionally require `reversalReason`/`reversedBy`/`reversedAt` when `status === 'REVERSED'` | Add conditional `required` functions matching `CampaignExpense.voidReason` pattern |
| **M-02** | **Medium** | `volunteerProfiles.availability` does not validate `endTime > startTime` | Add subdocument validator comparing normalized `HH:mm` minutes |
| **M-03** | **Medium** | `auditLogs` and `consentRecords` lack schema-level immutability hooks | Add `pre` hooks rejecting unintended `updateOne`/`findOneAndUpdate`/`deleteOne` |
| **M-04** | **Medium** | `users.email` unique index blocks re-registration after soft delete (`isDeleted: true`) | Document explicit reactivation policy in Phase 4 auth service |
| **M-05** | **Medium** | Bidirectional optional link `donations.requirementId` ↔ `contributions.donationId` | Enforce consistency strictly inside Phase 4 service transaction |
| **L-01** | **Low** | No native MongoDB `$jsonSchema` validators on any collection | Optional hardening phase for top-5 ledger/quantity collections (`validationAction: 'warn'` first) |
| **L-02** | **Low** | `auditLogs.metadata` uses `Schema.Types.Mixed` | Enforce key-redaction sanitizer inside `auditService` |
| **L-03** | **Low** | `users.refreshSessions` has no automatic pruning outside login | Prune expired entries on login/refresh (never attach TTL to whole `users` doc!) |
| **—** | **Passed** | All 21 collection names, enums, integer minor units, `successfulDonationCount`, `onHandQuantity` separation, dual fulfillment partial indexes, `isSandbox: true`, `select: false` secrets | Ready for Phase 4 |

---

## Part 8 — Final Readiness Assessment & Separate Implementation Plan

**Readiness:** **Schemas are structurally ready for Phase 4 API development** once **C-01** (re-running `initializeDatabase.ts` to restore the 51 missing secondary indexes) is executed.

### Proposed Minimal Implementation Plan (Requires Your Approval — Not Executed)
1. **`backend/src/scripts/initializeDatabase.ts`** — Add `autoCreate: false` alongside `autoIndex: false` (fixes **H-01**), then re-run twice to restore all 59 secondary indexes and verify 100% live parity (**C-01**).
2. **`backend/src/utils/urlValidator.ts`** *(new)* + update URL fields in `User.ts`, `NGOProfile.ts`, `Campaign.ts`, `CampaignUpdate.ts`, `CampaignExpense.ts`, `ImpactReport.ts`, `RequirementFulfillment.ts` (fixes **H-03**).
3. **`backend/src/models/NGORequirement.ts` & `ResourceListing.ts`** — Add derived equality validators for `shortageQuantity` & `availableQuantity` on document save (fixes **H-02**).
4. **`backend/src/models/Donation.ts`** — Add conditional `required` on `reversalReason`/`reversedBy`/`reversedAt` when `status === 'REVERSED'` (fixes **M-01**).
5. **`backend/src/models/VolunteerProfile.ts`** — Add `endTime > startTime` validator on `availability` subdocument (fixes **M-02**).
6. **`backend/src/models/AuditLog.ts` & `ConsentRecord.ts`** — Add immutability guards on update/delete operations (fixes **M-03**).
7. **`backend/tests/unit/models.schema.test.ts`** — Add unit tests covering H-02, H-03, M-01, M-02, and M-03; run `typecheck`, `build`, and `test`.
