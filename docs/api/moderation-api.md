# SOCIALSYNC – Moderation, Consent, Notifications & Audit API

**Owner:** Member 1  
**Collections:** `campaigns`, `ngo_profiles`, `users`, `consent_records`, `notifications`, `audit_logs`

---

## 1. Moderation Endpoints (`/api/v1/moderation`)

All endpoints under `/api/v1/moderation/*` require **`authenticate` + `authorize('moderator')`** unless noted.

| Method | Endpoint | Purpose | Body / Params | Related Collections |
|---|---|---|---|---|
| `GET` | `/api/v1/moderation/campaigns/pending` | List campaigns awaiting approval (`status: 'pending_approval'`), oldest first. | `page`, `limit` | `campaigns`, `ngo_profiles` |
| `PATCH` | `/api/v1/moderation/campaigns/:id/approve` | Approve a pending campaign (appends `moderationHistory`, optionally activates if `activateNow: true`). | `{ notes?, activateNow? }` | `campaigns`, `notifications`, `audit_logs` |
| `PATCH` | `/api/v1/moderation/campaigns/:id/reject` | Reject a pending campaign (**notes required**). | `{ notes }` (min 10 chars) | `campaigns`, `notifications`, `audit_logs` |
| `GET` | `/api/v1/moderation/ngos/pending` | List NGO profiles pending verification. | `page`, `limit` | `ngo_profiles` |
| `PATCH` | `/api/v1/moderation/ngos/:id/verify` | Verify, reject, or suspend an NGO profile. | `{ status: 'verified'\|'rejected'\|'suspended', notes }` | `ngo_profiles`, `notifications`, `audit_logs` |
| `PATCH` | `/api/v1/moderation/users/:id/status` | Activate, suspend, or deactivate a user account (bumps `tokenVersion` on suspend). | `{ accountStatus, reason }` | `users`, `audit_logs` |
| `POST` | `/api/v1/moderation/reports` | *(Any authenticated role)* Flag suspicious campaign, listing, or update. | `{ targetType, targetId, reason, details? }` | `audit_logs` / moderation flags |

**Moderation Errors:** `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 INVALID_STATUS_TRANSITION`.

---

## 2. Consent Management Endpoints (`/api/v1/consents`)

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/consents` | All authenticated roles (`ngo_admin` for beneficiary consent) | Record a new immutable consent grant or revocation (`subjectType`, `purpose`, `granted`, `campaignId?`, `policyVersion`). |
| `GET` | `/api/v1/consents/me` | All authenticated roles | View current effective consent settings + history for authenticated user. |
| `GET` | `/api/v1/consents/campaign/:campaignId` | Owning `ngo_admin` or `moderator` | View beneficiary consent records linked to a campaign. |

---

## 3. Notification Endpoints (`/api/v1/notifications`)

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | All authenticated roles | Paginated notifications scoped strictly to `req.user.id` (`?unreadOnly=true`). |
| `PATCH` | `/api/v1/notifications/:id/read` | Owner only | Mark single notification as read. |
| `PATCH` | `/api/v1/notifications/read-all` | Owner only | Mark all notifications for caller as read. |

---

## 4. Audit Log Endpoints (`/api/v1/audit-logs`)

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/audit-logs` | `moderator` | Filterable, paginated read-only audit log (`category`, `action`, `actorUserId`, `targetType`, `targetId`, `fromDate`, `toDate`). |
