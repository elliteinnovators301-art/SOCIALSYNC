# SOCIALSYNC – Sandbox Donation & Contribution API

**Owner:** Member 3 / Member 4
**Collections:** `donations`, `contributions`, `campaigns`, `ngoRequirements`, `auditLogs`, `notifications`
**Document Version:** 1.1.0 *(Reconciled with `donation.routes.ts` — 2027-01-02)*
**Important:** All donations operate strictly in **Sandbox Simulation Mode** (`isSandbox: true` is immutable). No real payment gateway or financial credentials exist.

---

## 1. Donor Self-Scoped Endpoints

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/campaigns/:campaignId/donations` | `DONATION_CREATE` (`SELF`) | Create simulated sandbox donation (`Idempotency-Key` supported; full payload mismatch check returns `409` on key reuse with different payload). Atomically increments `campaigns.totalRaisedMinor` and `successfulDonationCount` on `SUCCEEDED`. |
| `GET` | `/api/v1/donations/me/summary` | `DONATION_READ_SELF` (`SELF`) | Personal donation totals summary (registered strictly before `/donations/:donationId`). |
| `GET` | `/api/v1/donations/me` | `DONATION_READ_SELF` (`SELF`) | Paginated personal donation history (including own anonymous donations). |
| `GET` | `/api/v1/donations/:donationId` | `DONATION_READ_SELF` (`SELF`) | Retrieve own single donation receipt/details. |

---

## 2. Tenant-Scoped Donation & Contribution Endpoints (`/api/v1/ngos/:ngoId`)

Anonymous donor/contributor identities are masked server-side (`donorName: "Anonymous Donor"`, `isIdentityMasked: true`) for NGO views.

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/ngos/:ngoId/donations/eligible-options` | `FULFILLMENT_MANAGE_TENANT` | Minimal eligible donation options for linking monetary sandbox contributions. |
| `GET` | `/api/v1/ngos/:ngoId/donations` | `DONATION_READ_TENANT` | Paginated NGO donations enriched with batched non-anonymous donor names and sandbox metadata (`sandboxTransactionRef`, `isSandbox`, `isIdentityMasked`). |
| `GET` | `/api/v1/ngos/:ngoId/donations/:donationId` | `DONATION_READ_TENANT` | Single tenant-scoped donation (anonymous identity masked). |
| `POST` | `/api/v1/ngos/:ngoId/contributions` | `FULFILLMENT_MANAGE_TENANT` | Create `MONETARY_SANDBOX` (requires linked `donationId`) or `IN_KIND` contribution against an NGO requirement. |
| `GET` | `/api/v1/ngos/:ngoId/contributions` | `CONTRIBUTION_READ_TENANT` | Paginated contributions enriched with batched requirement name, non-anonymous contributor name, and linked donation summary. |
| `PATCH` | `/api/v1/ngos/:ngoId/contributions/:contributionId/status` | `FULFILLMENT_MANAGE_TENANT` | Validated lifecycle transition (`PLEDGED`, `IN_TRANSIT`, `DELIVERED`, `VERIFIED`, `CANCELLED`). Guards `DELIVERED -> CANCELLED` against `PENDING`, `VERIFIED`, or `DISPUTED` linked fulfillments (only `REJECTED` or unlinked may cancel). |

---

## 3. Platform Moderation Endpoints

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/moderation/donations/:donationId/reverse` | `MODERATOR` / `PLATFORM_ADMIN` (`DONATION_REVERSE`) | Compensating reversal (`SUCCEEDED -> REVERSED`); atomically decrements campaign totals and logs audit event. |
| `GET` | `/api/v1/moderation/donations/:donationId/unmask` | `PLATFORM_ADMIN` only (`DONATION_READ_ANONYMOUS_IDENTITY`) | Audited unmasking of anonymous donor identity (`MODERATOR` and NGO roles receive `403`). |
