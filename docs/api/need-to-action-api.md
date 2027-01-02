# SOCIALSYNC – Need-to-Action & Resource Redistribution API

**Owner:** Member 5 / Member 4
**Collections:** `ngoRequirements`, `contributions`, `resourceListings`, `resourceRequests`, `resourceTransfers`, `requirementFulfillments`, `auditLogs`, `notifications`
**Document Version:** 1.1.0 *(Reconciled with `resource.routes.ts` — 2027-01-02)*

---

## 1. Public Discovery

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/requirements` | Public | Browse open/incomplete NGO requirements (`category`, `urgency`, `status`, `city`, pagination). Sorted by urgency/shortage with zero-shortage exclusions. *(Serves the shortage-discovery use case.)* |
| `GET` | `/api/v1/resource-listings` | Public | Browse publicly available surplus listings from `VERIFIED`, non-deleted partner NGOs (`category`, `status`, `city`, pagination). |

---

## 2. Tenant Requirements & Surplus Listings (`/api/v1/ngos/:ngoId`)

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/ngos/:ngoId/requirements` | `REQUIREMENT_MANAGE_TENANT` | Create NGO requirement (`shortageQuantity = max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))`). Emits `REQUIREMENT_SHORTAGE` notifications for `HIGH`/`CRITICAL` shortages. |
| `GET` | `/api/v1/ngos/:ngoId/requirements` | `REQUIREMENT_MANAGE_TENANT` | List tenant requirements. |
| `GET` | `/api/v1/ngos/:ngoId/requirements/eligible-options` | `FULFILLMENT_MANAGE_TENANT` | Minimal eligible requirement options for `FINANCE_MANAGER` / `COORDINATOR` contribution forms without granting `REQUIREMENT_MANAGE_TENANT`. |
| `PATCH` | `/api/v1/ngos/:ngoId/requirements/:requirementId` | `REQUIREMENT_MANAGE_TENANT` | Update requirement (enforces terminal status transitions and non-overlapping quantity invariants). |
| `POST` | `/api/v1/ngos/:ngoId/resource-listings` | `LISTING_MANAGE_TENANT` | Create surplus resource listing (`availableQuantity = totalQuantity - allocatedQuantity`). |
| `GET` | `/api/v1/ngos/:ngoId/resource-listings` | `LISTING_MANAGE_TENANT` | List tenant surplus listings. |
| `PATCH` | `/api/v1/ngos/:ngoId/resource-listings/:listingId` | `LISTING_MANAGE_TENANT` | Update listing description, `totalQuantity`, or status (`WITHDRAWN` / `EXPIRED`), with audit log. |

---

## 3. Dual-Tenant Resource Requests & Transfers (`/api/v1/ngos/:ngoId`)

| Method | Endpoint | Permission / Guard | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/ngos/:ngoId/resource-requests` | `requireVerifiedNgo` + `RESOURCE_REQUEST_CREATE` | Create outgoing request against a verified partner NGO's listing (`resourceListingId`, `linkedRequirementId?`, `requestedQuantity`, `justification?`). |
| `GET` | `/api/v1/ngos/:ngoId/resource-requests` | `RESOURCE_REQUEST_READ_PARTICIPANT` | List incoming/outgoing resource requests (`approvalStatus` filter). |
| `POST` | `/api/v1/ngos/:ngoId/resource-requests/:requestId/decide` | `requireVerifiedNgo` + `RESOURCE_REQUEST_DECIDE_OWNER` | Approve or reject incoming request (`decision: "APPROVED" | "REJECTED"`). Approval atomically reserves `allocatedQuantity` and spawns a `SCHEDULED` `ResourceTransfer`. |
| `POST` | `/api/v1/ngos/:ngoId/resource-requests/:requestId/cancel` | `RESOURCE_REQUEST_CANCEL_REQUESTER` | Cancel pending outgoing request. |
| `GET` | `/api/v1/ngos/:ngoId/resource-transfers` | `RESOURCE_REQUEST_READ_PARTICIPANT` | List dual-tenant resource transfers (`status` filter). |
| `POST` | `/api/v1/ngos/:ngoId/resource-transfers/:transferId/status` | `requireVerifiedNgo` + `RESOURCE_TRANSFER_UPDATE_SOURCE` | Source NGO advances transfer (`IN_TRANSIT`, `DELIVERED`, `CANCELLED`). Cancelling preserves terminal `WITHDRAWN`/`EXPIRED` listing states. |
| `POST` | `/api/v1/ngos/:ngoId/resource-transfers/:transferId/confirm` | `requireVerifiedNgo` + `RESOURCE_TRANSFER_CONFIRM_RECEIVER` | Receiving NGO confirms delivery (`CONFIRMED`). |

*(Resource request and transfer transitions emit deduplicated `RESOURCE_REQUEST` / `RESOURCE_TRANSFER` notifications post-commit.)*

---

## 4. Requirement Fulfillments & Moderation Verification

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/ngos/:ngoId/fulfillments` | Tenant (`FULFILLMENT_MANAGE_TENANT`) | List tenant fulfillment records (`verificationStatus`, `requirementId`). |
| `POST` | `/api/v1/ngos/:ngoId/requirements/:requirementId/fulfillments` | Tenant (`FULFILLMENT_MANAGE_TENANT`) | Submit `PENDING` fulfillment linked to exactly one of `contributionId` or `resourceTransferId` (dual unique partial indexes prevent double-counting). |
| `GET` | `/api/v1/moderation/fulfillments` | `MODERATOR` / `PLATFORM_ADMIN` (`FULFILLMENT_VERIFY`) | Moderation fulfillment review queue. |
| `POST` | `/api/v1/moderation/fulfillments/:fulfillmentId/verify` | `MODERATOR` / `PLATFORM_ADMIN` (`FULFILLMENT_VERIFY`) | Decide `VERIFIED`, `DISPUTED`, or `REJECTED` (`notes?`). `VERIFIED` atomically increments `NGORequirement.fulfilledQuantity` and recomputes `shortageQuantity`. |

---

## 5. Planned / Not Implemented Endpoints (Tracked in Audit `FND-P2-01`)

The following endpoints from the initial v1.0 specification are **not currently mounted** in `backend/src/routes/`:
- `GET /api/v1/shortages` (`FR-N2A-010`) — shortage filtering/sorting is currently served via `GET /api/v1/requirements`.
- `GET /api/v1/matching/volunteers` & `GET /api/v1/matching/resources` (`FR-N2A-004`) — explainable rule-based scoring engine is not yet implemented; volunteer opportunities currently support `city`/`skill` filtering on `GET /api/v1/opportunities`.
