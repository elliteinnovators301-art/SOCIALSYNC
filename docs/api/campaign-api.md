# SOCIALSYNC – Campaign Management API

**Owner:** Member 2  
**Collections:** `campaigns`, `ngo_profiles`, `audit_logs`, `notifications`

---

## 1. Endpoints (`/api/v1/campaigns`)

### `POST /api/v1/campaigns`
- **Purpose:** Create a new campaign in `draft` status.
- **Auth / Role:** `ngo_admin` (verified NGO required to submit later; drafts allowed).
- **Body:**
  ```json
  {
    "title": "Winter Blanket Drive 2026",
    "summary": "Providing 500 thermal blankets to shelter families.",
    "description": "Full campaign narrative...",
    "category": "shelter",
    "currency": "INR",
    "goalAmountMinor": 50000000,
    "location": { "city": "Kochi", "state": "Kerala", "country": "India" },
    "startDate": "2026-12-01T00:00:00.000Z",
    "deadline": "2027-01-31T23:59:59.000Z",
    "images": [{ "url": "/uploads/campaigns/blankets.jpg", "altText": "Blankets", "isCover": true }]
  }
  ```
- **Validation:** `goalAmountMinor` positive integer; `deadline > startDate`; max 5 images; `currency` ISO 4217.
- **Response (`201`):** Created campaign document (`status: 'draft'`, auto-generated unique `slug`).
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN`.

### `GET /api/v1/campaigns`
- **Purpose:** List campaigns with filtering, search, sorting, and pagination.
- **Auth / Role:** Public (optional auth).
  - Public / `donor` / `volunteer`: returns **only** `active` and `completed` campaigns.
  - `ngo_admin` with `?mine=true`: returns **all statuses** for own `ngoProfileId`.
  - `moderator`: can filter across any status.
- **Query Params:** `page`, `limit`, `search`, `category`, `city`, `status`, `mine`, `sortBy` (`createdAt` | `deadline` | `totalRaisedMinor` | `goalAmountMinor`), `sortOrder`.
- **Response (`200`):** Paginated list with derived `progressPercentage` and `remainingFundsMinor`.

### `GET /api/v1/campaigns/:id`
- **Purpose:** Retrieve campaign details by ObjectId or slug.
- **Auth / Role:** Public (non-public statuses restricted to owning `ngo_admin` or `moderator`).
- **Response (`200`):** Campaign + verified NGO summary + derived financials (`totalRaisedMinor`, `totalSpentMinor`, `remainingFundsMinor`, `progressPercentage`, `donorCount`).
- **Errors:** `400 INVALID_ID`, `404 NOT_FOUND`.

### `PUT /api/v1/campaigns/:id`
- **Purpose:** Update campaign details.
- **Auth / Role:** `ngo_admin` (owner).
- **Rules:** `goalAmountMinor` cannot be lowered below `totalRaisedMinor`; `currency` immutable once donations exist; editing `active` campaign allows safe metadata updates only.
- **Response (`200`):** Updated campaign.
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`.

### `POST /api/v1/campaigns/:id/submit`
- **Purpose:** Transition `draft` or `rejected` campaign to `pending_approval` for Moderator review.
- **Auth / Role:** `ngo_admin` (`requireVerifiedNgo`, owner).
- **Response (`200`):** Campaign with `status: 'pending_approval'`, `submittedAt`.
- **Errors:** `403 NGO_NOT_VERIFIED`, `409 INVALID_STATUS_TRANSITION`.

### `PATCH /api/v1/campaigns/:id/status`
- **Purpose:** Owner lifecycle transitions (`approved -> active`, `active -> completed`, `* -> cancelled`). *(Cannot self-approve!)*
- **Auth / Role:** `ngo_admin` (owner).
- **Body:** `{ "status": "active", "reason": "Launching drive" }`
- **Response (`200`):** Updated campaign.
- **Errors:** `403 FORBIDDEN`, `409 INVALID_STATUS_TRANSITION`.

### `DELETE /api/v1/campaigns/:id`
- **Purpose:** Hard-delete `draft` campaign with zero donations/expenses; otherwise soft-archives (`status: 'cancelled'`, `isDeleted: true`).
- **Auth / Role:** `ngo_admin` (owner) or `moderator`.
- **Response (`200`):** `{ "deleted": true, "mode": "hard" | "archived" }`.
- **Errors:** `403 FORBIDDEN`, `404 NOT_FOUND`.

---

## 2. Allowed Campaign Status Transitions

```text
draft ─────────────► pending_approval ──► approved ──► active ──► completed
  │                       │                  │           │
  │                       ▼                  │           │
  │                   rejected ──► draft     │           │
  │                       └──► pending_approval          │
  └──────────────────────────────────────────┴───────────┴──► cancelled
```
*(Only `moderator` can perform `pending_approval -> approved | rejected` via `/api/v1/moderation/campaigns/:id/*`.)*
