# SOCIALSYNC – Volunteer Management API

**Collections:** `volunteerProfiles`, `volunteerOpportunities`, `volunteerShifts`, `volunteerRegistrations`, `attendance`, `auditLogs`
**Source of Truth:** `backend/src/routes/volunteer.routes.ts`, `backend/src/validators/volunteer.validators.ts`, `backend/src/services/volunteer.service.ts`

---

## 1. Public Opportunity Discovery

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/opportunities` | Public | Paginated list of `OPEN` opportunities (`page`, `limit`, `city`, `skill`, `sortBy`, `sortOrder`). |
| `GET` | `/api/v1/opportunities/:opportunityId` | Public | Retrieve an `OPEN` opportunity (including `registrationMode`) and its `SCHEDULED` shifts. |
| `GET` | `/api/v1/opportunities/:opportunityId/shifts` | Public | Retrieve `SCHEDULED` shifts for an `OPEN` opportunity. |

---

## 2. Volunteer Self-Service Endpoints

| Method | Endpoint | Permission (Scope) | Purpose |
|---|---|---|---|
| `PUT` | `/api/v1/volunteers/me/profile` | `volunteer_profile:manage_self` (`SELF`) | Create or update own volunteer profile. |
| `GET` | `/api/v1/volunteers/me/profile` | `volunteer_profile:manage_self` (`SELF`) | Retrieve own volunteer profile and `totalVerifiedHours`. |
| `GET` | `/api/v1/volunteers/me/registrations` | `registration:read_self` (`SELF`) | Paginated list of own registrations (`applicationDate`, `status`). |
| `GET` | `/api/v1/volunteers/me/attendance` | `attendance:read_self` (`SELF`) | Paginated list of own attendance records. |
| `POST` | `/api/v1/opportunities/:opportunityId/shifts/:shiftId/register` | `registration:create_self` (`SELF`) | Register/apply for a shift (status strictly server-derived). |
| `POST` | `/api/v1/volunteers/me/registrations/:registrationId/withdraw` | `registration:create_self` (`SELF`) | Withdraw own `PENDING` or `APPROVED` registration (optional `{ reason? }`). |

### `POST /api/v1/opportunities/:opportunityId/shifts/:shiftId/register`
- **Request Body:** Must be **empty or `{}`**. `registerShiftSchema` uses `.strict()` and **does not accept `initialStatus`** or any other field.
- **Owning NGO Verification:** Verifies the owning `NGOProfile` exists with `isDeleted: false` (`404 NOT_FOUND` otherwise) and `verificationStatus === "VERIFIED"` (`403 NGO_NOT_VERIFIED` for `PENDING`, `REJECTED`, or `SUSPENDED` NGOs).
- **Server-Derived Status:** Reads `opportunity.registrationMode` inside the transaction (missing legacy field defaults to `INSTANT_CONFIRMATION`):
  - `INSTANT_CONFIRMATION` → creates registration with `status: "APPROVED"`, atomically increments `VolunteerShift.confirmedCount` (guarded by `confirmedCount < maxCapacity`), sets `approvedAt`, and leaves `approvedBy` unset.
  - `NGO_APPROVAL_REQUIRED` → creates registration with `status: "PENDING"`, leaves `confirmedCount` unchanged, and leaves both `approvedAt` and `approvedBy` unset.
- **Success (`201 Created`):**
  - `APPROVED`: `"Registered for volunteer shift"` + `{ registration }`.
  - `PENDING`: `"Volunteer registration submitted for NGO approval"` + `{ registration }`.
- **Errors:**
  - `400 VALIDATION_ERROR` (e.g., client-supplied `initialStatus` or unexpected body field).
  - `400 INVALID_ID` (malformed ObjectId param).
  - `401 UNAUTHENTICATED` (missing/invalid token).
  - `403 INSUFFICIENT_PERMISSION` (caller lacks `registration:create_self`).
  - `403 NGO_NOT_VERIFIED` (owning NGO is `PENDING`, `REJECTED`, or `SUSPENDED`).
  - `404 NOT_FOUND` (opportunity not `OPEN`, NGO missing/deleted, or shift not `SCHEDULED`).
  - `409 CONFLICT` (shift at full capacity in `INSTANT_CONFIRMATION` mode).
  - `409 DUPLICATE_KEY` (volunteer already has an active `PENDING` or `APPROVED` registration for the shift).

### `POST /api/v1/volunteers/me/registrations/:registrationId/withdraw`
- **Body (optional):** `{ "reason"?: string }` (max 500 chars, `.strict()`).
- **Behavior:** Only allows withdrawing the caller's own `PENDING` or `APPROVED` registration. Decrements `confirmedCount` by `1` **only** if prior status was slot-consuming (`APPROVED`).
- **Errors:** `401`, `403`, `404 NOT_FOUND`, `409 CONFLICT`.

---

## 3. NGO Tenant-Scoped Management Endpoints

All tenant endpoints require `authenticate` + `resolveTenantContext` (`404 NOT_FOUND` for non-members, suspended/revoked memberships, or missing/deleted NGOs).

### `POST /api/v1/ngos/:ngoId/opportunities`
- **Permission:** `opportunity:manage_tenant` (`NGO`)
- **Body (`.strict()`):**
  - `campaignId?`: ObjectId belonging to the NGO
  - `title` (5–160 chars), `description` (10–4000 chars)
  - `requiredSkills` (string array, max 30)
  - `location`: `{ city, state, country, venue?, isRemote? }`
  - `requiredVolunteers` (positive integer)
  - `status`: `"DRAFT" | "OPEN" | "CLOSED" | "CANCELLED"` (default `"OPEN"`)
  - **`registrationMode`**: `"INSTANT_CONFIRMATION" | "NGO_APPROVAL_REQUIRED"` (default **`"INSTANT_CONFIRMATION"`**)
- **Response (`201`):** `{ opportunity }`.

### `GET /api/v1/ngos/:ngoId/opportunities`
- **Permission:** `opportunity:manage_tenant` (`NGO`)
- **Query Params:** `page`, `limit`, `status`, `sortBy`, `sortOrder`.

### `PATCH /api/v1/ngos/:ngoId/opportunities/:opportunityId`
- **Permission:** `opportunity:manage_tenant` (`NGO`)
- **Body (`.strict()`, at least one field required):**
  - Optional: `title`, `description`, `requiredSkills`, `requiredVolunteers`, `status`, **`registrationMode`** (`"INSTANT_CONFIRMATION" | "NGO_APPROVAL_REQUIRED"`).
- **Note:** Updating `registrationMode` affects new registrations only and does not retroactively alter existing registrations.

### `POST /api/v1/ngos/:ngoId/opportunities/:opportunityId/shifts`
- **Permission:** `opportunity:manage_tenant` (`NGO`)
- **Body (`.strict()`):** `{ title, startTime, endTime (> startTime), location, maxCapacity (>= 1) }`.
- **Response (`201`):** `{ shift }` (`confirmedCount: 0`, `status: "SCHEDULED"`).

### `GET /api/v1/ngos/:ngoId/registrations`
- **Permission:** `registration:manage_tenant` (`NGO`)
- **Query Params:** `page`, `limit`, `status`, `shiftId`, `sortBy`, `sortOrder`.

### `PATCH /api/v1/ngos/:ngoId/registrations/:registrationId`
- **Permission:** `registration:manage_tenant` (`NGO`)
- **Body (`.strict()`):** `{ "status": "APPROVED" | "REJECTED" | "CANCELLED" | "COMPLETED" | "NO_SHOW", "reason"?: string }`.
- **Approval / Rejection Behavior:**
  - `PENDING` → `APPROVED`: atomically checks `confirmedCount < maxCapacity` (`409 CONFLICT` if full), increments `confirmedCount` by `1`, sets `approvedBy` (actor) and `approvedAt`.
  - `PENDING` → `REJECTED`: leaves `confirmedCount` unchanged, sets `cancelledAt` and optional `cancelReason`; allows re-applying later.
  - `APPROVED` → `REJECTED`/`CANCELLED`: atomically decrements `confirmedCount` by `1`.
  - `APPROVED` → `COMPLETED`/`NO_SHOW`: keeps `confirmedCount` unchanged (both are slot-consuming).
  - Transitions out of terminal states (`WITHDRAWN`, `REJECTED`, `CANCELLED`, `COMPLETED`, `NO_SHOW`) are rejected with `409 CONFLICT`.
- **Errors:** `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `404 NOT_FOUND` (missing registration, non-member, or cross-NGO), `409 CONFLICT` (shift full, concurrent change, or terminal status).

### `POST /api/v1/ngos/:ngoId/registrations/:registrationId/attendance`
- **Permission:** `attendance:record_tenant` (`NGO`)
- **Body (`.strict()`):** `{ status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED", checkInTime?, checkOutTime?, hoursLogged (0..24), notes? }`.
- **Behavior:** Requires a slot-consuming registration status (`APPROVED`, `COMPLETED`, or `NO_SHOW`; `PENDING` returns `409 CONFLICT`). Increments `VolunteerProfile.totalVerifiedHours` for `PRESENT`/`LATE`. **Never** modifies `VolunteerShift.confirmedCount`.
- **Errors:** `400 VALIDATION_ERROR`, `401`, `404 NOT_FOUND`, `409 CONFLICT` / `409 DUPLICATE_KEY`.
