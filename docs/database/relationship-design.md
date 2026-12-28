# SOCIALSYNC – Database Relationship Design & ER Diagram

**Document Version:** 1.0.0  
**Owner:** Member 1 – Database Architect

---

## 1. Entity Relationship Diagram (Mermaid ER)

*(Canonical diagram source: [database-relationships.mmd](../diagrams/database-relationships.mmd))*

```mermaid
erDiagram
    USERS ||--o| NGO_PROFILES : "manages (1:1 ngo_admin)"
    USERS ||--o| VOLUNTEER_PROFILES : "owns (1:1 volunteer)"
    USERS ||--o{ DONATIONS : "makes (1:N donor)"
    USERS ||--o{ VOLUNTEER_REGISTRATIONS : "registers (1:N)"
    USERS ||--o{ CONTRIBUTIONS : "pledges (1:N)"
    USERS ||--o{ NOTIFICATIONS : "receives (1:N)"
    USERS ||--o{ CONSENT_RECORDS : "subject of (1:N)"
    USERS ||--o{ AUDIT_LOGS : "triggers (1:N)"

    NGO_PROFILES ||--o{ CAMPAIGNS : "creates (1:N)"
    NGO_PROFILES ||--o{ VOLUNTEER_OPPORTUNITIES : "posts (1:N)"
    NGO_PROFILES ||--o{ NGO_REQUIREMENTS : "publishes (1:N)"
    NGO_PROFILES ||--o{ RESOURCE_LISTINGS : "offers surplus (1:N)"
    NGO_PROFILES ||--o{ RESOURCE_REQUESTS : "requests/receives (1:N)"

    CAMPAIGNS ||--o{ DONATIONS : "receives (1:N)"
    CAMPAIGNS ||--o{ CAMPAIGN_UPDATES : "has (1:N)"
    CAMPAIGNS ||--o{ CAMPAIGN_EXPENSES : "records (1:N)"
    CAMPAIGNS ||--o{ IMPACT_REPORTS : "publishes (1:N)"
    CAMPAIGNS ||--o{ VOLUNTEER_OPPORTUNITIES : "links (0:N)"
    CAMPAIGNS ||--o{ NGO_REQUIREMENTS : "links (0:N)"

    VOLUNTEER_OPPORTUNITIES ||--o{ VOLUNTEER_SHIFTS : "schedules (1:N)"
    VOLUNTEER_SHIFTS ||--o{ VOLUNTEER_REGISTRATIONS : "contains (1:N)"
    VOLUNTEER_REGISTRATIONS ||--o| ATTENDANCE : "tracks (1:1)"

    NGO_REQUIREMENTS ||--o{ CONTRIBUTIONS : "receives (1:N)"
    NGO_REQUIREMENTS ||--o{ REQUIREMENT_FULFILLMENTS : "logs (1:N)"
    NGO_REQUIREMENTS ||--o{ DONATIONS : "optional link (0:N)"

    RESOURCE_LISTINGS ||--o{ RESOURCE_REQUESTS : "receives (1:N)"
    RESOURCE_REQUESTS ||--o| RESOURCE_TRANSFERS : "spawns (1:1)"
    RESOURCE_TRANSFERS ||--o{ REQUIREMENT_FULFILLMENTS : "can fulfill (0:N)"
    CONTRIBUTIONS ||--o{ REQUIREMENT_FULFILLMENTS : "can fulfill (0:N)"

    CONSENT_RECORDS }o--o{ IMPACT_REPORTS : "authorizes media/stories"
    CONSENT_RECORDS }o--o{ CAMPAIGN_UPDATES : "authorizes media"
```

---

## 2. Cardinality Summary

| Relationship | Type | Enforced By |
|---|---|---|
| `users` ↔ `ngo_profiles` | **1 : 0..1** | Unique index on `ngo_profiles.adminUserId` |
| `users` ↔ `volunteer_profiles` | **1 : 0..1** | Unique index on `volunteer_profiles.userId` |
| `ngo_profiles` → `campaigns` | **1 : N** | `campaigns.ngoProfileId` + ownership check |
| `campaigns` → `donations` | **1 : N** | `donations.campaignId` |
| `campaigns` → `campaign_updates` / `campaign_expenses` / `impact_reports` | **1 : N** | `campaignId` ref |
| `volunteer_opportunities` → `volunteer_shifts` | **1 : N** | `shift.opportunityId` |
| `users` ↔ `volunteer_shifts` *(via `volunteer_registrations`)* | **M : N** | Partial unique index on active `(shiftId, volunteerId)` |
| `volunteer_registrations` ↔ `attendance` | **1 : 0..1** | Unique index on `attendance.registrationId` |
| `ngo_requirements` → `contributions` / `requirement_fulfillments` | **1 : N** | `requirementId` ref |
| `resource_listings` → `resource_requests` | **1 : N** | `resourceListingId` ref |
| `resource_requests` ↔ `resource_transfers` | **1 : 0..1** | Unique index on `resource_transfers.resourceRequestId` |

---

## 3. Referential Integrity Without SQL Foreign Keys

Because MongoDB does not enforce SQL-style `FOREIGN KEY ... ON DELETE` constraints automatically:
1. **Before inserts:** Service methods verify that every referenced parent document exists, is not soft-deleted, and belongs to the authorized owner (`ngoProfileId` / `donorId` / `volunteerId`).
2. **Before deletes:** Entities with child history (`campaigns` with donations, `resource_listings` with transfers, `ngo_requirements` with fulfillments) are **soft-archived** or **cancelled**, never hard-deleted.
3. **Orphan detection:** Periodic/test reconciliation scripts assert all foreign `ObjectId` references resolve cleanly.
