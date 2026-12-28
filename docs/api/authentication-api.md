# SOCIALSYNC – Authentication, User & NGO Profile API

**Owner:** Member 1  
**Collections:** `users`, `ngo_profiles`, `consent_records`, `audit_logs`

---

## 1. Authentication Endpoints (`/api/v1/auth`)

### `POST /api/v1/auth/register`
- **Purpose:** Register a new `donor`, `volunteer`, or `ngo_admin`. *(Rejects `moderator`.)*
- **Auth:** Public (rate-limited).
- **Body:**
  ```json
  {
    "fullName": "Asha Nair",
    "email": "asha@hopebridge.org",
    "password": "StrongPassword!123",
    "role": "ngo_admin",
    "acceptTerms": true,
    "organization": {
      "organizationName": "HopeBridge Foundation",
      "registrationNumber": "KL-NGO-2021-0452",
      "description": "Food & shelter relief NGO",
      "contactEmail": "contact@hopebridge.org",
      "address": { "line1": "14 MG Road", "city": "Kochi", "state": "Kerala", "postalCode": "682016", "country": "India" }
    }
  }
  ```
  *(`organization` required when `role === 'ngo_admin'`; ignored otherwise.)*
- **Validation:** Email format, password min 8 chars (upper/lower/digit/symbol), `role` in `['donor','volunteer','ngo_admin']`, `acceptTerms === true`.
- **Response (`201`):** Sets `socialsync_access`, `socialsync_refresh`, `socialsync_csrf` cookies. Returns `{ user: { id, fullName, email, role, accountStatus, ngoProfileId, volunteerProfileId } }`.
- **Errors:** `400 VALIDATION_ERROR`, `409 DUPLICATE_KEY` (email or registration number), `429 RATE_LIMIT_EXCEEDED`.

### `POST /api/v1/auth/login`
- **Purpose:** Authenticate user and issue session cookies.
- **Auth:** Public (rate-limited).
- **Body:** `{ "email": "asha@hopebridge.org", "password": "StrongPassword!123" }`
- **Response (`200`):** Sets auth + CSRF cookies; returns sanitized user summary.
- **Errors:** `401 INVALID_CREDENTIALS`, `403 ACCOUNT_SUSPENDED`, `429 RATE_LIMIT_EXCEEDED`.

### `POST /api/v1/auth/refresh`
- **Purpose:** Rotate refresh token cookie and issue new access JWT cookie.
- **Auth:** Requires valid `socialsync_refresh` cookie + CSRF/Origin check.
- **Response (`200`):** Sets rotated cookies; returns `{ refreshed: true }`.
- **Errors:** `401 INVALID_TOKEN` (triggers reuse revocation if stale).

### `POST /api/v1/auth/logout`
- **Purpose:** Revoke current refresh session and clear auth/CSRF cookies.
- **Auth:** Authenticated (CSRF required).
- **Response (`200`):** `{ "loggedOut": true }`.

### `GET /api/v1/auth/me`
- **Purpose:** Fetch current authenticated user session & linked profile statuses.
- **Auth:** Authenticated (All roles).
- **Response (`200`):** `{ id, fullName, email, role, accountStatus, avatarUrl, location, ngoProfileId, ngoVerificationStatus?, volunteerProfileId? }`.
- **Errors:** `401 UNAUTHENTICATED`, `403 ACCOUNT_SUSPENDED`.

### `POST /api/v1/auth/forgot-password`
- **Purpose:** Request a single-use password reset token.
- **Auth:** Public (strict rate limit).
- **Body:** `{ "email": "user@example.org" }`
- **Response (`200`):** Always generic: `"If an account exists for that email, reset instructions have been sent."`

### `POST /api/v1/auth/reset-password`
- **Purpose:** Complete password reset, bump `tokenVersion`, revoke all active refresh sessions.
- **Auth:** Public (with valid reset token).
- **Body:** `{ "token": "<raw-reset-token>", "newPassword": "NewStrongPassword!456" }`
- **Response (`200`):** `{ "passwordReset": true }`.
- **Errors:** `400 INVALID_TOKEN` (expired/used/invalid), `400 VALIDATION_ERROR`.

---

## 2. User Endpoints (`/api/v1/users`)

### `GET /api/v1/users/profile`
- **Purpose:** Get authenticated user's full private profile.
- **Auth:** Authenticated (All roles).
- **Response (`200`):** User profile excluding secrets (`passwordHash`, `refreshSessions`).

### `PUT /api/v1/users/profile`
- **Purpose:** Update own allowed profile fields.
- **Auth:** Authenticated (All roles).
- **Body:** `{ fullName?, phone?, avatarUrl?, location?: { city, state, country } }` *(strips/rejects `role`, `accountStatus`, `email`, `ngoProfileId`).*
- **Response (`200`):** Updated user profile.
- **Errors:** `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`.

### `GET /api/v1/users/:id`
- **Purpose:** View public non-PII summary of a user (or full summary for self / Moderator).
- **Auth:** Authenticated (All roles).
- **Response (`200`):**
  - Self / Moderator: profile summary.
  - Other users: consent-gated public summary (`id`, `fullName`, `role`, `avatarUrl`, `location.city`, **no email/phone**).
- **Errors:** `400 INVALID_ID`, `404 NOT_FOUND`.

---

## 3. NGO Profile Endpoints (`/api/v1/ngos`)

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/ngos` | Public | List verified NGOs (paginated, filterable by city/focusArea). |
| `GET` | `/api/v1/ngos/:id` | Public | Get verified NGO public profile (own/moderator can view pending). |
| `PUT` | `/api/v1/ngos/profile` | `ngo_admin` (owner) | Update own NGO description, logo, website, contact, focusAreas. |
| `POST` | `/api/v1/ngos/profile/documents` | `ngo_admin` (owner) | Upload verification document (PDF/JPG/PNG, max 10 MB, private). |
