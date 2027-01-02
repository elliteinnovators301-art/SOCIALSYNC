# SOCIALSYNC – Authentication, NGO Profile & Membership API

**Owner:** Member 1
**Collections:** `users`, `ngoProfiles`, `ngoMemberships`, `ngoInvitations`, `consentRecords`, `auditLogs`
**Document Version:** 1.1.0 *(Reconciled with `auth.routes.ts`, `ngo.routes.ts`, `membership.routes.ts` — 2027-01-02)*

> **Role Note:** Global roles (`users.role`) use `UPPER_SNAKE_CASE`: `PLATFORM_ADMIN`, `MODERATOR`, `NGO_ADMIN`, `DONOR`, `VOLUNTEER`. Tenant-scoped NGO membership roles (`ngoMemberships.role`) are strictly separate: `NGO_OWNER`, `NGO_ADMIN`, `CAMPAIGN_MANAGER`, `FINANCE_MANAGER`, `COORDINATOR`.

---

## 1. Authentication & Self Profile (`/api/v1/auth`)

*(Note: There is no `/api/v1/users/*` router. Self-profile management lives at `/api/v1/auth/me`, and platform user administration lives at `/api/v1/admin/users/*`.)*

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public (rate-limited) | Register `DONOR`, `VOLUNTEER`, or `NGO_ADMIN` (rejects privileged roles). Requires `acceptTerms: true` and atomically appends a `GRANTED` `DATA_PROCESSING_TERMS` `ConsentRecord`. |
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Authenticate email/password; sets `HttpOnly` refresh cookie + session-bound CSRF cookie and returns access token + safe user DTO. |
| `POST` | `/api/v1/auth/refresh` | Refresh cookie + CSRF + `Origin` | Rotates refresh token and issues a new access token; reuse detection revokes the session family. |
| `POST` | `/api/v1/auth/logout` | Refresh cookie + CSRF + `Origin` | Revokes active refresh session and clears auth/CSRF cookies. |
| `POST` | `/api/v1/auth/logout-all` | Authenticated | Revokes all active refresh sessions and bumps `tokenVersion`. |
| `POST` | `/api/v1/auth/forgot-password` | Public (rate-limited) | Requests a single-use password reset token with generic non-enumerating response. |
| `POST` | `/api/v1/auth/reset-password` | Public (rate-limited) | Completes password reset, bumps `tokenVersion`, and revokes all active sessions. |
| `POST` | `/api/v1/auth/verify-email` | Public (rate-limited) | Verifies email address using single-use hashed token. |
| `POST` | `/api/v1/auth/resend-verification` | Public (rate-limited) | Re-issues email verification token (non-enumerating response). |
| `GET` | `/api/v1/auth/me` | Authenticated | Returns safe current user DTO (`id`, `fullName`, `email`, `role`, `accountStatus`, `emailVerified`, `phone`, `avatarUrl`, `location`). |
| `PATCH` | `/api/v1/auth/me` | Authenticated | Strict allow-list profile update: `fullName`, `phone`, `location`, `avatarUrl` only. Rejects `role`, `email`, `accountStatus`, `emailVerified`, `passwordHash`, `tokenVersion`, `refreshSessions`, `isDeleted`. |
| `POST` | `/api/v1/auth/change-password` | Authenticated (rate-limited) | Verifies current password, enforces policy + 72-byte bcrypt limit, rejects same-password reuse, atomically updates hash / revokes sessions / increments `tokenVersion`, and clears cookies. |

### Development Email Outbox (Development Only)
- `GET /api/v1/dev/email-outbox?email=<email>&purpose=<purpose>` — mounted only when `NODE_ENV=development`, `ENABLE_DEV_EMAIL_OUTBOX=true`, and `EMAIL_PROVIDER=disabled`. Enforces direct loopback socket check and `Cache-Control: no-store`.

---

## 2. NGO Profile Endpoints (`/api/v1/ngos`)

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/ngos` | Public | List `VERIFIED`, non-deleted NGOs (paginated, filterable). |
| `POST` | `/api/v1/ngos` | Authenticated (`NGO_CREATE`, `SELF`) | Create NGO profile in `PENDING` verification and atomically bootstrap `NGO_OWNER` membership. |
| `GET` | `/api/v1/ngos/:ngoId` | Tenant (`NGO_READ_TENANT`) | Retrieve tenant NGO profile (uniform `404` for non-members/missing/deleted). |
| `PATCH` | `/api/v1/ngos/:ngoId` | Tenant (`NGO_UPDATE_PROFILE`) | Update NGO profile metadata. |
| `GET` | `/api/v1/ngos/:ngoId/verification` | Tenant (`NGO_READ_VERIFICATION_DOCS`) | Retrieve verification status and uploaded document metadata. |
| `POST` | `/api/v1/ngos/:ngoId/verification` | Tenant (`NGO_UPDATE_PROFILE`) | Submit verification document references for moderation review. |
| `DELETE` | `/api/v1/ngos/:ngoId` | Tenant (`NGO_ARCHIVE`) | Soft-archive NGO profile (`isDeleted: true`). |
| `GET` | `/api/v1/ngos/:ngoId/audit-logs` | Tenant (`AUDIT_READ_TENANT`) | Paginated tenant-scoped audit log (sensitive fields such as `ipAddress` omitted). |

---

## 3. Memberships & Invitations

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/me/memberships` | Authenticated | List authenticated user's NGO memberships. |
| `POST` | `/api/v1/invitations/accept` | Authenticated (`INVITATION_ACCEPT_SELF`) | Accept invitation using raw token (`{ token }`). Raw tokens are hashed with SHA-256 (`tokenHash`) in DB and never returned in invitation APIs. |
| `GET` | `/api/v1/ngos/:ngoId/members` | Tenant (`MEMBER_READ`) | Paginated member directory enriched via batched `User` lookup. |
| `PATCH` | `/api/v1/ngos/:ngoId/members/:membershipId/role` | Tenant (`MEMBER_UPDATE_ROLE`) | Update member role (protects last active `NGO_OWNER`). |
| `POST` | `/api/v1/ngos/:ngoId/members/:membershipId/suspend` | Tenant (`MEMBER_REMOVE`) | Suspend active membership. |
| `DELETE` | `/api/v1/ngos/:ngoId/members/:membershipId` | Tenant (`MEMBER_REMOVE`) | Soft-revoke membership (`status: "REVOKED"`). |
| `POST` | `/api/v1/ngos/:ngoId/ownership/transfer` | Tenant (`MEMBER_TRANSFER_OWNERSHIP`) | Transfer `NGO_OWNER` role atomically. |
| `GET` | `/api/v1/ngos/:ngoId/invitations` | Tenant (`INVITATION_READ`) | List NGO invitations (never exposes `tokenHash` or raw tokens). |
| `POST` | `/api/v1/ngos/:ngoId/invitations` | Tenant (`INVITATION_CREATE`) | Create invitation (`NGO_ADMIN`, `CAMPAIGN_MANAGER`, `FINANCE_MANAGER`, or `COORDINATOR` only — `NGO_OWNER` excluded). |
| `POST` | `/api/v1/ngos/:ngoId/invitations/:invitationId/reissue` | Tenant (`INVITATION_CREATE`) | Rotate token hash and resend invitation (fenced against stale email delivery results). |
| `POST` | `/api/v1/ngos/:ngoId/invitations/:invitationId/revoke` | Tenant (`INVITATION_REVOKE`) | Revoke pending invitation. |
