# SOCIALSYNC – Entity Relationships & Referential Integrity

```mermaid
erDiagram
    users ||--o| ngoProfiles : "adminUserId (1:1 NGO_ADMIN)"
    users ||--o| volunteerProfiles : "userId (1:1 VOLUNTEER)"
    users ||--o{ donations : "donorUserId (1:N)"
    users ||--o{ volunteerRegistrations : "volunteerUserId (1:N)"
    users ||--o{ contributions : "contributorUserId (1:N)"
    users ||--o{ notifications : "recipientUserId (1:N)"
    users ||--o{ consentRecords : "userId (1:N)"
    users ||--o{ auditLogs : "actorUserId (1:N)"

    ngoProfiles ||--o{ campaigns : "ngoProfileId (1:N)"
    ngoProfiles ||--o{ volunteerOpportunities : "ngoProfileId (1:N)"
    ngoProfiles ||--o{ ngoRequirements : "ngoProfileId (1:N)"
    ngoProfiles ||--o{ resourceListings : "ngoProfileId (1:N)"
    ngoProfiles ||--o{ resourceRequests : "owner / requester (1:N)"

    campaigns ||--o{ donations : "campaignId (1:N)"
    campaigns ||--o{ campaignUpdates : "campaignId (1:N)"
    campaigns ||--o{ campaignExpenses : "campaignId (1:N)"
    campaigns ||--o{ impactReports : "campaignId (1:N)"
    campaigns ||--o{ volunteerOpportunities : "campaignId (0:N)"
    campaigns ||--o{ ngoRequirements : "campaignId (0:N)"

    volunteerOpportunities ||--o{ volunteerShifts : "opportunityId (1:N)"
    volunteerShifts ||--o{ volunteerRegistrations : "shiftId (1:N)"
    volunteerRegistrations ||--o| attendance : "registrationId (1:1)"

    ngoRequirements ||--o{ contributions : "requirementId (1:N)"
    ngoRequirements ||--o{ requirementFulfillments : "requirementId (1:N)"
    donations ||--o| contributions : "donationId (0:1 unique partial)"

    resourceListings ||--o{ resourceRequests : "resourceListingId (1:N)"
    resourceRequests ||--o| resourceTransfers : "resourceRequestId (1:1 unique)"
    contributions ||--o| requirementFulfillments : "contributionId (0:1 unique partial)"
    resourceTransfers ||--o| requirementFulfillments : "resourceTransferId (0:1 unique partial)"
```

## Referential Integrity & Orphan Prevention
Because MongoDB does not enforce SQL-style foreign keys natively:
1. **Service-layer existence & ownership validation** runs before every insert referencing another `ObjectId`.
2. **Soft deletion / archival** (`isDeleted: true` or `CANCELLED` / `VOIDED` statuses) protects historical parents from creating orphaned child records.
3. **Immutable financial/governance ledgers** (`donations`, `requirementFulfillments`, `resourceTransfers`, `consentRecords`, `auditLogs`) are never deleted.

## Accounting & Reconciliation Formulas
- **Campaign Raised:** `campaigns.totalRaisedMinor === SUM(donations.amountMinor WHERE status = 'SUCCEEDED')`
- **Campaign Successful Donation Count:** `campaigns.successfulDonationCount === COUNT(donations WHERE status = 'SUCCEEDED')` *(distinct donors queried dynamically via `$group`)*
- **Campaign Spent:** `campaigns.totalSpentMinor === SUM(campaignExpenses.amountMinor WHERE status = 'ACTIVE')`
- **Shift Capacity:** `volunteerShifts.confirmedCount === COUNT(volunteerRegistrations WHERE status IN ['APPROVED', 'COMPLETED', 'NO_SHOW'])`
- **Requirement Shortage:** `ngoRequirements.shortageQuantity === max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))`
