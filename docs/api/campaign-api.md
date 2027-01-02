# SOCIALSYNC – Campaign Management API

**Owner:** Member 2
**Collections:** `campaigns`, `campaignUpdates`, `ngoProfiles`, `consentRecords`, `auditLogs`, `notifications`
**Document Version:** 1.1.0 *(Reconciled with `campaign.routes.ts` — 2027-01-02)*

---

## 1. Public Campaign Discovery

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/campaigns` | Public | List public campaigns (`APPROVED` / `ACTIVE` / `COMPLETED` only) with pagination and filters (`category`, `city`, `search`, `ngoProfileId`). |
| `GET` | `/api/v1/campaigns/:campaignId` | Public | Retrieve public campaign details (includes verified NGO summary, derived financials, and published updates). |

---

## 2. Tenant-Scoped Campaign Management (`/api/v1/ngos/:ngoId/campaigns`)

All tenant routes require authentication, live `NGOMembership` via `resolveTenantContext`, and NGO-scoped permission checks.

| Method | Endpoint | Permission / Guard | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/ngos/:ngoId/campaigns` | `CAMPAIGN_CREATE` | Create campaign in `DRAFT` status (`goalAmountMinor` safe integer + ISO 4217 `currency`, max 5 images). |
| `GET` | `/api/v1/ngos/:ngoId/campaigns` | `CAMPAIGN_READ_TENANT` | List tenant campaigns across all statuses (`status`, `category` filters + pagination). |
| `GET` | `/api/v1/ngos/:ngoId/campaigns/:campaignId` | `CAMPAIGN_READ_TENANT` | Retrieve single tenant campaign (including moderation history). |
| `PATCH` | `/api/v1/ngos/:ngoId/campaigns/:campaignId` | `CAMPAIGN_UPDATE` | Update permitted campaign fields (`goalAmountMinor` cannot drop below `totalRaisedMinor`). |
| `POST` | `/api/v1/ngos/:ngoId/campaigns/:campaignId/submit` | `requireVerifiedNgo` + `CAMPAIGN_SUBMIT` | Submit `DRAFT`/`REJECTED` campaign to `PENDING_APPROVAL`. |
| `POST` | `/api/v1/ngos/:ngoId/campaigns/:campaignId/publish` | `requireVerifiedNgo` + `CAMPAIGN_UPDATE` | Transition `APPROVED` campaign to `ACTIVE`. |
| `POST` | `/api/v1/ngos/:ngoId/campaigns/:campaignId/close` | `CAMPAIGN_CANCEL` | Transition campaign to `COMPLETED` or `CANCELLED`. |
| `POST` | `/api/v1/ngos/:ngoId/campaigns/:campaignId/updates` | `CAMPAIGN_UPDATE_CREATE` | Publish progress update (`consentRecordIds` validated server-side as active `GRANTED`, campaign-matched, publication/display consents). |

---

## 3. Platform Moderation (`/api/v1/moderation/campaigns`)

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/moderation/campaigns` | `MODERATOR` / `PLATFORM_ADMIN` (`CAMPAIGN_READ_ANY`) | List campaigns for moderation review (filterable by `status`, `category`). |
| `GET` | `/api/v1/moderation/campaigns/:campaignId` | `MODERATOR` / `PLATFORM_ADMIN` (`CAMPAIGN_READ_ANY`) | Retrieve campaign details and NGO verification context for review. |
| `POST` | `/api/v1/moderation/campaigns/:campaignId/decide` | `MODERATOR` / `PLATFORM_ADMIN` (`CAMPAIGN_MODERATE`) | Approve or reject `PENDING_APPROVAL` campaign (separation of duties enforced; writes `moderationHistory`, `auditLogs`, and `CAMPAIGN_STATUS` notification). |

---

## 4. Allowed Campaign Status Transitions

```text
DRAFT ─────────────► PENDING_APPROVAL ──► APPROVED ──► ACTIVE ──► COMPLETED
  │                       │                  │           │
  │                       ▼                  │           │
  │                   REJECTED ──► DRAFT     │           │
  │                       └──► PENDING_APPROVAL          │
  └──────────────────────────────────────────┴───────────┴──► CANCELLED
```
*(Only `MODERATOR` / `PLATFORM_ADMIN` may transition `PENDING_APPROVAL -> APPROVED | REJECTED` via `POST /api/v1/moderation/campaigns/:campaignId/decide`.)*
