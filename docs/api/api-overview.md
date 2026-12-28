# SOCIALSYNC – API Architecture Overview

**Base Prefix:** `/api/v1/`  
**Protocol:** REST over HTTPS (JSON)  
**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. API Module Catalog

| Module Spec | Route Prefix(es) | Primary Owner |
|---|---|---|
| [Common Conventions](./common-api-conventions.md) | Headers, Envelopes, Pagination, Errors | Member 1 |
| [Authentication & User API](./authentication-api.md) | `/api/v1/auth/*`, `/api/v1/users/*`, `/api/v1/ngos/*` | Member 1 |
| [Campaign API](./campaign-api.md) | `/api/v1/campaigns/*` | Member 2 |
| [Donation API](./donation-api.md) | `/api/v1/donations/*` | Member 3 |
| [Volunteer API](./volunteer-api.md) | `/api/v1/volunteers/*` | Member 4 |
| [Reporting & Transparency API](./reporting-api.md) | `/api/v1/campaigns/:id/updates`, `expenses`, `impact-report`, `/api/v1/transparency/*` | Member 2 |
| [Need-to-Action & Resource API](./need-to-action-api.md) | `/api/v1/requirements/*`, `/api/v1/matching/*`, `/api/v1/shortages`, `/api/v1/resources/*` | Member 5 |
| [Moderation, Consent & Governance API](./moderation-api.md) | `/api/v1/moderation/*`, `/api/v1/consents/*`, `/api/v1/notifications/*`, `/api/v1/audit-logs` | Member 1 |

---

## 2. System Health Endpoint

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Liveness & MongoDB readiness check (`200` connected / `503` disconnected). |

---

## 3. Non-Duplication Guarantee

Every resource has **one canonical endpoint path**. For example:
- Donations are always created via `POST /api/v1/donations` (never duplicated at `POST /api/v1/campaigns/:id/donations`).
- Shift registrations are always created via `POST /api/v1/volunteers/shifts/:shiftId/register`.
- Campaign approvals/rejections live exclusively under `/api/v1/moderation/campaigns/:id/*`.
- All route mounts are consolidated in `backend/src/routes/index.ts`.
