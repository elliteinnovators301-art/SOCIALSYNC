# SOCIALSYNC – Sandbox Donation Management API

**Owner:** Member 3  
**Collections:** `donations`, `campaigns` *(via `campaignService` atomic helper)*, `audit_logs`, `notifications`  
**Important:** All endpoints operate strictly in **Sandbox Simulation Mode**. No real payment processing occurs.

---

## 1. Endpoints (`/api/v1/donations`)

### `POST /api/v1/donations`
- **Purpose:** Create and process a simulated sandbox donation (success or failure).
- **Auth / Role:** `donor` (CSRF required; rate-limited).
- **Headers:** `Idempotency-Key: <unique-uuid-or-key>` (required, 8–128 chars).
- **Body:**
  ```json
  {
    "campaignId": "676d1a001122334455668001",
    "requirementId": null,
    "amountMinor": 100000,
    "currency": "INR",
    "isAnonymous": true,
    "donorMessage": "Stay warm!",
    "simulateOutcome": "success"
  }
  ```
- **Validation:**
  - `amountMinor` positive integer (`>= 100`, max sanity cap e.g. `100000000`).
  - `currency` matches target campaign currency.
  - Target campaign must exist with `status === 'active'`.
  - `simulateOutcome` strictly `'success'` or `'failure'`.
  - Server forces `isSandbox: true`.
- **Business Logic:**
  - Duplicate `(donorId, idempotencyKey)` returns the existing transaction (`200`) with `{ idempotentReplay: true }` — **never** creates a duplicate or double-increments totals.
  - `success` → `transactionStatus: 'succeeded'`, atomically increments `campaigns.totalRaisedMinor` & `donorCount` inside MongoDB transaction.
  - `failure` → `transactionStatus: 'failed'`, sets `failureReason: 'SIMULATED_PAYMENT_DECLINED'`, **never** modifies campaign totals.
- **Response (`201` new / `200` replay):**
  ```json
  {
    "success": true,
    "message": "Sandbox donation processed successfully",
    "data": {
      "id": "676d1a001122334455668101",
      "receiptNumber": "SS-SBX-2026-000123",
      "campaignId": "676d1a001122334455668001",
      "amountMinor": 100000,
      "currency": "INR",
      "isSandbox": true,
      "transactionStatus": "succeeded",
      "isAnonymous": true,
      "processedAt": "2026-12-27T06:15:00.000Z"
    }
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN`, `404 NOT_FOUND` (campaign), `409 INVALID_STATUS_TRANSITION` (campaign not active), `409 IDEMPOTENCY_CONFLICT` (same key reused with different payload).

### `GET /api/v1/donations/history`
- **Purpose:** Paginated donation history for the authenticated donor (includes `succeeded`, `failed`, `reversed`, and own anonymous donations).
- **Auth / Role:** `donor`.
- **Query Params:** `page`, `limit`, `status`, `campaignId`, `fromDate`, `toDate`, `sortOrder`.
- **Response (`200`):** Paginated list of donor's own transactions.

### `GET /api/v1/donations/:id`
- **Purpose:** View single donation receipt/details.
- **Auth / Role:** Owning `donor`, owning campaign's `ngo_admin` *(anonymous donor masked!)*, or `moderator`.
- **Response (`200`):** Donation DTO (donor identity strictly masked if `isAnonymous === true` for NGO Admins).
- **Errors:** `400 INVALID_ID`, `403 FORBIDDEN`, `404 NOT_FOUND`.

### `GET /api/v1/donations/campaign/:campaignId`
- **Purpose:** List donations received by a specific campaign (public donor wall returns **only** `succeeded` + masked anonymous names; owning NGO gets private summary w/ anonymous masking; Moderator gets full audit view).
- **Auth / Role:** Public (optional auth).
- **Query Params:** `page`, `limit`, `status` (ignored/forced to `succeeded` for public).
- **Response (`200`):** Paginated list with `{ donorDisplayName: "Anonymous Donor" }` whenever `isAnonymous === true` (and `donorId` omitted!).

### `POST /api/v1/donations/:id/reverse`
- **Purpose:** Record a compensating reversal on a `succeeded` sandbox transaction.
- **Auth / Role:** `moderator`.
- **Body:** `{ "reason": "Duplicate simulated entry reported by donor" }`
- **Business Logic:** Sets `transactionStatus: 'reversed'`, decrements `campaigns.totalRaisedMinor` & `donorCount` atomically inside transaction, writes `audit_logs`.
- **Errors:** `403 FORBIDDEN`, `404 NOT_FOUND`, `409 INVALID_STATUS_TRANSITION`.
