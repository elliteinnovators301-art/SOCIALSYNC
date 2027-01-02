# SOCIALSYNC – Moderation, Consent, Notifications & Audit API

**Owner:** Member 1  
**Collections:** `campaigns`, `ngo_profiles`, `users`, `consent_records`, `notifications`, `audit_logs`

---

## 1. Moderation & Platform Admin Endpoints (`/api/v1/moderation`, `/api/v1/admin`)

All endpoints under `/api/v1/moderation/*` require **`authenticate` + `MODERATOR` or `PLATFORM_ADMIN`** (unless restricted to `PLATFORM_ADMIN` only as noted). Destructive/role-escalation actions live under `/api/v1/admin/*`.

| Method | Endpoint | Auth / Role | Purpose | Related Collections |
|---|---|---|---|---|
| `GET` | `/api/v1/moderation/ngos` | `MODERATOR` / `PLATFORM_ADMIN` | List NGO profiles for verification review. | `ngoProfiles` |
| `GET` | `/api/v1/moderation/ngos/:ngoId` | `MODERATOR` / `PLATFORM_ADMIN` | Retrieve NGO details and verification document metadata. | `ngoProfiles` |
| `POST` | `/api/v1/moderation/ngos/:ngoId/verify` | `MODERATOR` / `PLATFORM_ADMIN` | Verify, reject, or suspend an NGO profile. | `ngoProfiles`, `notifications`, `auditLogs` |
| `GET` | `/api/v1/moderation/campaigns` | `MODERATOR` / `PLATFORM_ADMIN` | List campaigns for review (filterable by `status`, `category`). | `campaigns`, `ngoProfiles` |
| `GET` | `/api/v1/moderation/campaigns/:campaignId` | `MODERATOR` / `PLATFORM_ADMIN` | Retrieve campaign details for moderation review. | `campaigns`, `ngoProfiles` |
| `POST` | `/api/v1/moderation/campaigns/:campaignId/decide` | `MODERATOR` / `PLATFORM_ADMIN` | Approve or reject pending campaign (SoD enforced; appends `moderationHistory`). | `campaigns`, `notifications`, `auditLogs` |
| `GET` | `/api/v1/moderation/expenses` | `MODERATOR` / `PLATFORM_ADMIN` | List campaign expenses for verification review. | `campaignExpenses` |
| `GET` | `/api/v1/moderation/expenses/:expenseId/receipt` | `MODERATOR` / `PLATFORM_ADMIN` | Audited access to private expense receipt. | `campaignExpenses`, `auditLogs` |
| `POST` | `/api/v1/moderation/expenses/:expenseId/verify` | `MODERATOR` / `PLATFORM_ADMIN` | Verify or reject campaign expense. | `campaignExpenses`, `auditLogs` |
| `GET` | `/api/v1/moderation/impact-reports` | `MODERATOR` / `PLATFORM_ADMIN` | List impact reports for review. | `impactReports` |
| `POST` | `/api/v1/moderation/impact-reports/:reportId/verify` | `MODERATOR` / `PLATFORM_ADMIN` | Verify or reject impact report. | `impactReports`, `notifications`, `auditLogs` |
| `GET` | `/api/v1/moderation/fulfillments` | `MODERATOR` / `PLATFORM_ADMIN` | List submitted fulfillments for verification review. | `requirementFulfillments` |
| `POST` | `/api/v1/moderation/fulfillments/:fulfillmentId/verify` | `MODERATOR` / `PLATFORM_ADMIN` | Decide `VERIFIED`, `DISPUTED`, or `REJECTED` (atomically updates `ngoRequirements` on `VERIFIED`). | `requirementFulfillments`, `ngoRequirements`, `auditLogs` |
| `POST` | `/api/v1/moderation/donations/:donationId/reverse` | `MODERATOR` / `PLATFORM_ADMIN` | Compensating reversal (`SUCCEEDED -> REVERSED`). | `donations`, `campaigns`, `auditLogs` |
| `GET` | `/api/v1/moderation/donations/:donationId/unmask` | `PLATFORM_ADMIN` only | Audited unmasking of anonymous donor identity. | `donations`, `auditLogs` |
| `DELETE` | `/api/v1/admin/ngos/:ngoId` | `PLATFORM_ADMIN` only | Soft-archive an NGO profile (`isDeleted: true`). | `ngoProfiles`, `auditLogs` |
| `GET` | `/api/v1/admin/users` | `MODERATOR` / `PLATFORM_ADMIN` | List/search platform user accounts. | `users` |
| `PATCH` | `/api/v1/admin/users/:userId/role` | `PLATFORM_ADMIN` only | Assign global platform role. | `users`, `auditLogs` |
| `PATCH` | `/api/v1/admin/users/:userId/status` | `MODERATOR` / `PLATFORM_ADMIN` | Activate, suspend, or deactivate a user account (bumps `tokenVersion` on suspend). | `users`, `auditLogs` |
| `POST` | `/api/v1/moderation/reports` | *(Deferred — not implemented)* | Planned endpoint for flagging suspicious campaigns, listings, or updates (`FR-MOD-004`). | `auditLogs` / moderation flags |

**Moderation Errors:** `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 INVALID_STATUS_TRANSITION`.

---

## 2. Consent Management Endpoints (`/api/v1/consents`)

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/consents` | All authenticated roles (`CONSENT_MANAGE_SELF`) | Record a new immutable consent grant or withdrawal (`consentType`, `status`, `policyVersion`, `campaignId?`, `notes?`). |
| `GET` | `/api/v1/consents/me` | All authenticated roles (`CONSENT_MANAGE_SELF`) | Paginated append-only consent history for the authenticated user. |
| `POST` | `/api/v1/ngos/:ngoId/consents/beneficiary` | Owning NGO `CAMPAIGN_MANAGER`/`NGO_ADMIN`/`NGO_OWNER` or platform moderator (`CONSENT_RECORD_BENEFICIARY`) | Append a beneficiary consent record (`subjectUserId`, `consentType`, `status`, `policyVersion`, `campaignId?`, `notes?`). |
| `GET` | `/api/v1/consents/campaign/:campaignId` | Owning NGO `CAMPAIGN_MANAGER`/`NGO_ADMIN`/`NGO_OWNER` or platform `MODERATOR`/`PLATFORM_ADMIN` (`CONSENT_RECORD_BENEFICIARY`) | Paginated append-only consent records linked to a campaign (`?consentType=...&status=...`, strict query validation). Returns safe DTOs without user PII. |

### Consent Enforcement Rules
- **Registration (`POST /api/v1/auth/register`):** Requires `acceptTerms: true` in the strict request payload. Atomically persists a `GRANTED` `DATA_PROCESSING_TERMS` `ConsentRecord` (`policyVersion: "1.0"`) inside the registration transaction.
- **Campaign Updates & Impact Reports:** `createImpactReport`, `submitImpactReport` (re-verified on submission), and `createCampaignUpdate` validate every supplied `consentRecordId` exists, has `status: "GRANTED"`, uses an allowed publication/display type (`BENEFICIARY_STORY_PUBLICATION`, `BENEFICIARY_MEDIA_PUBLICATION`, `PUBLIC_DONOR_DISPLAY`), matches the target `campaignId`, and has **not** been superseded by a newer `WITHDRAWN` append-only record for the same `(userId, consentType, campaignId)` tuple. Violations return `400 CONSENT_REQUIRED` (or `400 INVALID_ID` for malformed ObjectIds).

---

## 3. Notification Endpoints (`/api/v1/notifications`)

All endpoints require authentication and `NOTIFICATION_MANAGE_SELF` (`SELF` scope, granted to all authenticated roles). Every response returns `SafeNotificationDto` (`id`, `recipientUserId`, `type`, `title`, `message`, `relatedEntityType?`, `relatedEntityId?`, `isRead`, `readAt?`, `createdAt?`) and never exposes `_id`, `__v`, `updatedAt`, or `dedupeKey`.

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | Owner only (`SELF`) | Paginated notifications scoped strictly to `req.user.id`. Strict query params: `page`, `limit` (max 100), `sortBy` (`createdAt`), `sortOrder` (`asc`\|`desc`), `isRead` (`"true"`\|`"false"`), `type` (`NOTIFICATION_TYPES`). Unknown params return `400 VALIDATION_ERROR`. |
| `GET` | `/api/v1/notifications/unread-count` | Owner only (`SELF`) | Returns `{ unreadCount: number }` for the authenticated user. |
| `PATCH` | `/api/v1/notifications/:notificationId/read` | Owner only (`SELF`) | Atomically marks an unread notification as read (`isRead: false` guard preserves the original `readAt` timestamp on repeated or concurrent calls). Empty body only; returns `SafeNotificationDto`. Returns `404` for nonexistent or other users' notifications. |
| `POST` | `/api/v1/notifications/read-all` | Owner only (`SELF`) | Atomically marks all unread notifications for the caller as read. Empty body only; returns `{ updatedCount: number }`. |

### Indexes & Deduplication (`notifications`)
- `idx_notifications_recipient_read_created`: `{ recipientUserId: 1, isRead: 1, createdAt: -1 }`
- `idx_notifications_recipient_created`: `{ recipientUserId: 1, createdAt: -1 }`
- `uniq_notifications_dedupeKey`: `{ dedupeKey: 1 }` (`unique: true`, `sparse: true`) — enforces cross-request DB idempotency without affecting legacy records omitting `dedupeKey`.
- Deterministic `dedupeKey` patterns (truncated safely to 200 chars, omitted from API DTOs):
  - `RESOURCE_REQUEST`: `resource_request:<requestId>:created:<recipientUserId>`, `resource_request:<requestId>:decided:<APPROVED|REJECTED>:<recipientUserId>`, `resource_request:<requestId>:cancelled:<recipientUserId>`
  - `RESOURCE_TRANSFER`: `resource_transfer:<transferId>:status:<IN_TRANSIT|DELIVERED|CANCELLED|CONFIRMED>:<recipientUserId>`
  - `REQUIREMENT_SHORTAGE` (`HIGH` / `CRITICAL` only, active `OPEN`/`PARTIALLY_FULFILLED` with `shortageQuantity > 0`): `requirement_shortage:<requirementId>:<urgency>:open:<recipientUserId>`, `requirement_shortage:<requirementId>:<urgency>:reopened:<shortageQuantity>:<recipientUserId>`, `requirement_shortage:<requirementId>:<urgency>:escalated:<recipientUserId>`
- Duplicate-key (`11000`) errors during post-commit emission are handled safely without failing the completed business operation. All staff notifications target active `NGO_OWNER`, `NGO_ADMIN`, and `COORDINATOR` memberships scoped strictly to the recipient NGO tenant (excluding the acting user on cross-tenant `RESOURCE_REQUEST` / `RESOURCE_TRANSFER` events).

---

## 4. Audit Log Endpoints

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/admin/audit-logs` | `MODERATOR` / `PLATFORM_ADMIN` | Filterable, paginated read-only platform audit log (`action`, `actorUserId`, `entityType`, `entityId`, `ngoProfileId`, `from`, `to`). |
| `GET` | `/api/v1/ngos/:ngoId/audit-logs` | Owning NGO `NGO_ADMIN` / `NGO_OWNER` | Tenant-scoped read-only audit log (strips sensitive network fields such as `ipAddress`). |
