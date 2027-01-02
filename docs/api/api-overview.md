# SOCIALSYNC – API Architecture Overview

**Base Prefix:** `/api/v1/`
**Protocol:** REST over HTTP/HTTPS (JSON)
**Document Version:** 1.1.0 *(Reconciled with live `backend/src/app.ts` routes — 2027-01-02)*
**Owner:** Member 1 – Team Lead

---

## 1. API Module Catalog

| Module Spec | Mounted Route Prefix(es) | Source Router |
|---|---|---|
| [Common Conventions](./common-api-conventions.md) | Headers, Envelopes, Pagination, Errors | Middleware pipeline in `backend/src/app.ts` |
| [Authentication, Users & NGOs](./authentication-api.md) | `/api/v1/auth/*`, `/api/v1/ngos/*`, `/api/v1/me/memberships`, `/api/v1/invitations/accept`, `/api/v1/ngos/:ngoId/members/*`, `/api/v1/ngos/:ngoId/invitations/*` | `auth.routes.ts`, `ngo.routes.ts`, `membership.routes.ts` |
| [Campaign API](./campaign-api.md) | `/api/v1/campaigns/*`, `/api/v1/ngos/:ngoId/campaigns/*`, `/api/v1/moderation/campaigns/*` | `campaign.routes.ts` |
| [Donation & Contribution API](./donation-api.md) | `/api/v1/campaigns/:campaignId/donations`, `/api/v1/donations/*`, `/api/v1/ngos/:ngoId/donations/*`, `/api/v1/ngos/:ngoId/contributions/*`, `/api/v1/moderation/donations/*` | `donation.routes.ts` |
| [Volunteer API](./volunteer-api.md) | `/api/v1/opportunities/*`, `/api/v1/volunteers/me/*`, `/api/v1/ngos/:ngoId/opportunities/*`, `/api/v1/ngos/:ngoId/registrations/*` | `volunteer.routes.ts` |
| [Reporting & Transparency API](./reporting-api.md) | `/api/v1/ngos/:ngoId/campaigns/:campaignId/updates`, `/api/v1/ngos/:ngoId/campaigns/:campaignId/expenses`, `/api/v1/ngos/:ngoId/expenses/*`, `/api/v1/campaigns/:campaignId/impact-reports`, `/api/v1/ngos/:ngoId/impact-reports/*`, `/api/v1/moderation/expenses/*`, `/api/v1/moderation/impact-reports/*` | `campaign.routes.ts`, `finance.routes.ts` |
| [Need-to-Action & Resource API](./need-to-action-api.md) | `/api/v1/requirements`, `/api/v1/resource-listings`, `/api/v1/ngos/:ngoId/requirements/*`, `/api/v1/ngos/:ngoId/resource-listings/*`, `/api/v1/ngos/:ngoId/resource-requests/*`, `/api/v1/ngos/:ngoId/resource-transfers/*`, `/api/v1/ngos/:ngoId/fulfillments`, `/api/v1/moderation/fulfillments/*` | `resource.routes.ts` |
| [Moderation, Consent & Governance API](./moderation-api.md) | `/api/v1/moderation/*`, `/api/v1/admin/*`, `/api/v1/consents/*`, `/api/v1/ngos/:ngoId/consents/beneficiary`, `/api/v1/notifications/*`, `/api/v1/ngos/:ngoId/audit-logs` | `platform.routes.ts`, `finance.routes.ts`, `ngo.routes.ts` |

*(Dev-only route: `GET /api/v1/dev/email-outbox` mounted from `devOutbox.routes.ts` strictly when `NODE_ENV=development`, `ENABLE_DEV_EMAIL_OUTBOX=true`, and `EMAIL_PROVIDER=disabled`; loopback socket only.)*

---

## 2. System Health Endpoint

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Liveness & MongoDB readiness check (`200` `CONNECTED` / `503` `DISCONNECTED`). |

---

## 3. Canonical Mount Point & Conventions

All routers are mounted directly in **`backend/src/app.ts`** (there is no `backend/src/routes/index.ts`). Key canonical paths:
- Donations are created via **`POST /api/v1/campaigns/:campaignId/donations`** (requiring `Idempotency-Key` header).
- Shift registrations are created via **`POST /api/v1/opportunities/:opportunityId/shifts/:shiftId/register`**.
- Tenant-scoped NGO mutations live under **`/api/v1/ngos/:ngoId/*`** and pass through `resolveTenantContext` (uniform `404` for missing, deleted, non-member, suspended, or revoked memberships).
- Platform governance routes live under **`/api/v1/moderation/*`** (`MODERATOR` / `PLATFORM_ADMIN`) and **`/api/v1/admin/*`** (`PLATFORM_ADMIN` for destructive/role-escalation actions).
- All global roles and statuses use **`UPPER_SNAKE_CASE`** (`PLATFORM_ADMIN`, `MODERATOR`, `NGO_ADMIN`, `DONOR`, `VOLUNTEER`); tenant-scoped NGO membership roles live separately in `ngoMemberships` (`NGO_OWNER`, `NGO_ADMIN`, `CAMPAIGN_MANAGER`, `FINANCE_MANAGER`, `COORDINATOR`).
