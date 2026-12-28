# SOCIALSYNC – Database Architecture Overview

**Database:** MongoDB (via Mongoose ODM)  
**Document Version:** 1.0.0  
**Owner:** Member 1 – Database Architect

---

## 1. Design Philosophy

1. **Explicit Normalized References (`ObjectId`)** for independently queried, growing, or shared entities (users, campaigns, donations, shifts, requirements, transfers) — avoiding unbounded embedded arrays (e.g., never embed donations inside campaigns).
2. **Targeted Embedding** only for tightly bounded, immutable child snapshots (e.g., `moderationHistory[]` on campaigns, `refreshSessions[]` capped at 5 on users, `location` subdocuments, `scoreBreakdown`).
3. **Explicit Collection Naming:** Every Mongoose schema sets `{ collection: '<snake_case_plural>', timestamps: true }` to avoid accidental Mongoose pluralization mismatches.
4. **Integer Minor Currency Units:** All money stored as integer minor units (`goalAmountMinor`, `amountMinor`, `totalRaisedMinor`, `totalSpentMinor`) paired with ISO 4217 `currency` (e.g., `'INR'`).
5. **Clear Separation of Source Records vs. Derived Totals:** Transactional ledgers (`donations`, `campaign_expenses`, `requirement_fulfillments`) are the **source of truth**; cached summary counters (`campaigns.totalRaisedMinor`, `campaigns.totalSpentMinor`, `ngo_requirements.fulfilledQuantity`, `volunteer_shifts.confirmedCount`) are updated atomically and reconcilable via aggregation.
6. **No Automatic Foreign Keys in MongoDB:** Referential integrity is enforced explicitly in the Express **service layer** alongside unique/partial indexes and soft-archival policies.

---

## 2. Complete Collection Catalog (21 Collections)

| # | Logical Name (Model) | MongoDB Collection | Primary Owner | Category |
|---|---|---|---|---|
| 1 | `Users` (`User`) | `users` | Member 1 | Identity |
| 2 | `NGOProfiles` (`NGOProfile`) | `ngo_profiles` | Member 1 | Identity |
| 3 | `VolunteerProfiles` (`VolunteerProfile`) | `volunteer_profiles` | Member 4 | Identity / Volunteer |
| 4 | `Campaigns` (`Campaign`) | `campaigns` | Member 2 | Core Campaign |
| 5 | `Donations` (`Donation`) | `donations` | Member 3 | Financial Ledger |
| 6 | `VolunteerOpportunities` (`VolunteerOpportunity`) | `volunteer_opportunities` | Member 4 | Volunteer Ops |
| 7 | `VolunteerShifts` (`VolunteerShift`) | `volunteer_shifts` | Member 4 | Volunteer Ops |
| 8 | `VolunteerRegistrations` (`VolunteerRegistration`) | `volunteer_registrations` | Member 4 | Volunteer Ops |
| 9 | `Attendance` (`Attendance`) | `attendance` | Member 4 | Volunteer Ops |
| 10 | `CampaignUpdates` (`CampaignUpdate`) | `campaign_updates` | Member 2 | Reporting |
| 11 | `CampaignExpenses` (`CampaignExpense`) | `campaign_expenses` | Member 2 | Financial Ledger |
| 12 | `ImpactReports` (`ImpactReport`) | `impact_reports` | Member 2 | Reporting |
| 13 | `NGORequirements` (`NGORequirement`) | `ngo_requirements` | Member 5 | Need-to-Action |
| 14 | `Contributions` (`Contribution`) | `contributions` | Member 5 | Need-to-Action |
| 15 | `ResourceListings` (`ResourceListing`) | `resource_listings` | Member 5 | Redistribution |
| 16 | `ResourceRequests` (`ResourceRequest`) | `resource_requests` | Member 5 | Redistribution |
| 17 | `ResourceTransfers` (`ResourceTransfer`) | `resource_transfers` | Member 5 | Redistribution |
| 18 | `RequirementFulfillments` (`RequirementFulfillment`) | `requirement_fulfillments` | Member 5 | Need-to-Action |
| 19 | `Notifications` (`Notification`) | `notifications` | Member 1 | Governance / UX |
| 20 | `ConsentRecords` (`ConsentRecord`) | `consent_records` | Member 1 | Governance / Privacy |
| 21 | `AuditLogs` (`AuditLog`) | `audit_logs` | Member 1 | Governance / Security |

---

## 3. Deletion & Archival Policy

| Tier | Policy | Collections |
|---|---|---|
| **Immutable / Append-Only** | **Never delete or mutate historical meaning.** Use compensating entries (`reversed`, `disputed`, revoked consent record). | `donations`, `requirement_fulfillments`, `consent_records`, `audit_logs`, `resource_transfers` (history) |
| **Soft-Delete / Archival** | Mark `isDeleted: true` / `deletedAt` or status (`cancelled`, `withdrawn`, `voided`, `deactivated`) to keep historical refs valid. | `users`, `ngo_profiles`, `campaigns` (if donations exist), `campaign_expenses` (`voided`), `ngo_requirements`, `resource_listings` |
| **Hard-Delete Allowed** | Permitted only for unreferenced drafts or user-local ephemeral items. | `campaigns` in `draft` with zero donations/expenses/updates; expired `refreshSessions` elements; read `notifications` (TTL optional). |

---

## 4. Database Documentation Index

- Detailed Schemas & Example Documents: [collection-design.md](./collection-design.md)
- Cardinality & ER Diagram: [relationship-design.md](./relationship-design.md)
- Indexes, Transactions & Consistency Rules: [indexing-and-consistency.md](./indexing-and-consistency.md)
- Mermaid ER Source: [database-relationships.mmd](../diagrams/database-relationships.mmd)
