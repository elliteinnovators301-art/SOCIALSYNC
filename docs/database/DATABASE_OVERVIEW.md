# SOCIALSYNC – Database Overview

**Project:** SOCIALSYNC – Intelligent NGO Resource, Campaign and Impact Management Platform
**Database Engine:** MongoDB Community Server 8.3 (local single-node replica set `rs0`) / MongoDB Atlas
**Database Name:** `socialsync_db`
**ODM:** Mongoose (`v9.x`) with TypeScript (`strict: true`)
**Status:** Modules 1–6 Implemented & Verified against isolated `rs0` replica-set databases (`2027-01-02`)

---

## 1. Architectural Decisions Summary

1. **23 Approved Collections (`camelCase` plural)** matching exact Mongoose model definitions in `backend/src/models/index.ts` (21 original collections plus `ngoMemberships` and `ngoInvitations` added in Subphase 4.4B).
2. **Canonical `UPPER_SNAKE_CASE` Enums** centralized in `backend/src/constants/enums.ts`.
3. **Integer Minor Currency Units (`*Minor`)** paired with ISO 4217 uppercase `currency` (default `'INR'`). Zero IEEE 754 floats for money.
4. **Explicit Campaign Accounting:** `totalRaisedMinor`, `totalSpentMinor`, and `successfulDonationCount` (counts **successful donation records**, NOT distinct donors; distinct count computed on read via aggregation).
5. **Non-Overlapping Requirement Quantities:** `onHandQuantity` (pre-existing stock held by NGO) vs `fulfilledQuantity` (verified new fulfillments via append-only ledger), with `shortageQuantity = max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))`.
6. **Strict Sandbox Donations:** `isSandbox: true` is immutable; zero bank/card credentials stored.
7. **Embedding vs. Referencing:**
   - **Reference (`ObjectId`)** for entities with independent lifecycles, unbounded growth, or cross-module ownership (`donations`, `campaigns`, `volunteerRegistrations`, `requirementFulfillments`, `auditLogs`).
   - **Embed** only small, bounded value objects owned strictly by the parent (`location`, `address`, `availability`, `images` ≤ 5, `moderationHistory`, `refreshSessions` ≤ 5).

---

## 2. Complete 23-Collection Registry & Ownership

| # | Collection | Model File | Owner | Mutability / Archival |
|---|---|---|---|---|
| 1 | `users` | `User.ts` | Member 1 | Soft-delete (`isDeleted`) |
| 2 | `ngoProfiles` | `NGOProfile.ts` | Member 1 | Soft-delete (`isDeleted`) |
| 3 | `campaigns` | `Campaign.ts` | Member 2 | Soft-delete (`isDeleted`) |
| 4 | `campaignUpdates` | `CampaignUpdate.ts` | Member 2 | Append-oriented |
| 5 | `campaignExpenses` | `CampaignExpense.ts` | Member 2 | Soft-void (`ACTIVE`/`VOIDED`) |
| 6 | `impactReports` | `ImpactReport.ts` | Member 2 | Lifecycle (`DRAFT`→`VERIFIED`) |
| 7 | `donations` | `Donation.ts` | Member 3 | **Immutable / compensating `REVERSED`** |
| 8 | `volunteerProfiles` | `VolunteerProfile.ts` | Member 4 | Updatable profile |
| 9 | `volunteerOpportunities` | `VolunteerOpportunity.ts` | Member 4 | Lifecycle status |
| 10 | `volunteerShifts` | `VolunteerShift.ts` | Member 4 | Lifecycle status + atomic counter |
| 11 | `volunteerRegistrations` | `VolunteerRegistration.ts` | Member 4 | Slot state machine |
| 12 | `attendance` | `Attendance.ts` | Member 4 | Updatable verified record |
| 13 | `ngoRequirements` | `NGORequirement.ts` | Member 5 | Atomic qty/shortage recompute |
| 14 | `contributions` | `Contribution.ts` | Member 5 | Lifecycle + unique `donationId` |
| 15 | `resourceListings` | `ResourceListing.ts` | Member 5 | Atomic qty reservation |
| 16 | `resourceRequests` | `ResourceRequest.ts` | Member 5 | Approval/fulfillment lifecycle |
| 17 | `resourceTransfers` | `ResourceTransfer.ts` | Member 5 | **Append-oriented ledger** |
| 18 | `requirementFulfillments` | `RequirementFulfillment.ts` | Member 5 | **Immutable / dual unique partial indexes** |
| 19 | `notifications` | `Notification.ts` | Member 1 | Recipient read-state |
| 20 | `consentRecords` | `ConsentRecord.ts` | Member 1 | **Immutable versioned history** |
| 21 | `auditLogs` | `AuditLog.ts` | Member 1 | **Immutable append-only** |
| 22 | `ngoMemberships` | `NGOMembership.ts` | Member 1 / 4 | Soft-revoke (`REVOKED`), unique `(userId, ngoProfileId)` |
| 23 | `ngoInvitations` | `NGOInvitation.ts` | Member 1 / 4 | Token-hashed (`tokenHash` only), lifecycle (`PENDING`/`ACCEPTED`/`REVOKED`/`EXPIRED`) |
