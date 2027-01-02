# SOCIALSYNC – Progress, Expense & Impact Reporting API

**Owner:** Member 2
**Collections:** `campaignUpdates`, `campaignExpenses`, `impactReports`, `campaigns`, `donations`, `consentRecords`, `auditLogs`
**Document Version:** 1.1.0 *(Reconciled with `campaign.routes.ts` & `finance.routes.ts` — 2027-01-02)*

---

## 1. Campaign Progress Updates

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/ngos/:ngoId/campaigns/:campaignId/updates` | Tenant (`CAMPAIGN_UPDATE_CREATE`) | Publish a progress update (`title`, `description`, `milestoneLabel?`, `mediaUrls[]?`, `consentRecordIds[]?`). Server validates every supplied `consentRecordId` exists, is active `GRANTED`, matches `campaignId`, and has not been superseded by a newer `WITHDRAWN` record. |

*(Public campaign updates are returned via `GET /api/v1/campaigns/:campaignId`; there is no standalone `GET /api/v1/campaigns/:id/updates` endpoint.)*

---

## 2. Campaign Expense Records

`receiptUrl` is strictly excluded from list DTOs and served only via the dedicated receipt endpoints.

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/ngos/:ngoId/campaigns/:campaignId/expenses` | Tenant (`EXPENSE_CREATE`) | Record an expense separate from donations (`amountMinor` safe integer + matching ISO `currency`). |
| `GET` | `/api/v1/ngos/:ngoId/expenses` | Tenant (`EXPENSE_READ_TENANT`) | Paginated tenant expense records (omits private `receiptUrl`). |
| `GET` | `/api/v1/ngos/:ngoId/expenses/:expenseId/receipt` | Tenant (`EXPENSE_READ_RECEIPT`) | Retrieve private receipt reference (RBAC & audit enforced). |
| `POST` | `/api/v1/ngos/:ngoId/expenses/:expenseId/void` | Tenant (`EXPENSE_VOID`) | Soft-void an erroneous expense (`ACTIVE -> VOIDED`) and decrement `campaigns.totalSpentMinor` atomically. |
| `GET` | `/api/v1/moderation/expenses` | `MODERATOR` / `PLATFORM_ADMIN` (`EXPENSE_VERIFY`) | Moderation queue of expenses awaiting review. |
| `GET` | `/api/v1/moderation/expenses/:expenseId/receipt` | `MODERATOR` / `PLATFORM_ADMIN` (`EXPENSE_READ_RECEIPT`) | Audited moderation receipt access. |
| `POST` | `/api/v1/moderation/expenses/:expenseId/verify` | `MODERATOR` / `PLATFORM_ADMIN` (`EXPENSE_VERIFY`) | Record expense verification decision (`VERIFIED` / `REJECTED`). |

---

## 3. Impact Reports & Public Transparency

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/campaigns/:campaignId/impact-reports` | Public | Paginated `VERIFIED` impact reports for a public campaign. |
| `POST` | `/api/v1/ngos/:ngoId/impact-reports` | Tenant (`IMPACT_MANAGE`) | Create impact report draft (validates `consentRecordIds`; computes financial snapshots server-side). |
| `GET` | `/api/v1/ngos/:ngoId/impact-reports` | Tenant (`IMPACT_READ_TENANT`) | Paginated tenant impact reports (filterable by `campaignId`, `verificationStatus`). |
| `PATCH` | `/api/v1/ngos/:ngoId/impact-reports/:reportId` | Tenant (`IMPACT_MANAGE`) | Update draft/rejected impact report. |
| `POST` | `/api/v1/ngos/:ngoId/impact-reports/:reportId/submit` | Tenant (`IMPACT_SUBMIT`) | Submit impact report for moderation review (re-validates all `consentRecordIds`). |
| `GET` | `/api/v1/moderation/impact-reports` | `MODERATOR` / `PLATFORM_ADMIN` (`IMPACT_VERIFY`) | Moderation queue of impact reports. |
| `POST` | `/api/v1/moderation/impact-reports/:reportId/verify` | `MODERATOR` / `PLATFORM_ADMIN` (`IMPACT_VERIFY`) | Verify or reject impact report (appends audit log & emits notification). |

> **Transparency Summary Gap (`FND-P2-02`):** A server-side `GET /api/v1/transparency/summary` aggregation endpoint is **not yet implemented**. The frontend `/transparency` page (`frontend/src/app/(public)/transparency/page.tsx`) currently aggregates metrics client-side from public list endpoints (capped at `limit: 100` and up to `15` campaign impact-report requests).
