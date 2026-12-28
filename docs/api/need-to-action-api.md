# SOCIALSYNC – Need-to-Action Intelligence & Resource Redistribution API

**Owner:** Member 5  
**Collections:** `ngo_requirements`, `contributions`, `resource_listings`, `resource_requests`, `resource_transfers`, `requirement_fulfillments`, `volunteer_profiles`, `audit_logs`

---

## 1. Requirements & Contributions (`/api/v1/requirements` — Modules A & E)

### `POST /api/v1/requirements`
- **Purpose:** Publish a specific NGO requirement.
- **Auth / Role:** `ngo_admin` (`requireVerifiedNgo`).
- **Body:** `{ title, description, category, unit, requiredQuantity, priority, requiredSkills[]?, location, deadline, campaignId? }`
- **Business Logic:** Sets `fulfilledQuantity: 0`, `remainingQuantity: requiredQuantity`, `shortageQuantity: requiredQuantity`, computes initial `shortageSeverity`, `status: 'open'`.
- **Response (`201`):** Created requirement.

### `GET /api/v1/requirements`
- **Purpose:** Browse requirements with filters (`category`, `priority`, `status`, `city`, `campaignId`, `onlyUrgent`, `page`, `limit`).
- **Auth / Role:** Public.

### `GET /api/v1/requirements/:id`
- **Purpose:** Retrieve requirement details, shortage status, and fulfillment summary.
- **Auth / Role:** Public (private fulfillment evidence URLs masked if sensitive).

### `PUT /api/v1/requirements/:id`
- **Purpose:** Update requirement metadata or increase/adjust `requiredQuantity` (never below `fulfilledQuantity`).
- **Auth / Role:** `ngo_admin` (owner).

### `POST /api/v1/requirements/:id/contribute`
- **Purpose:** Submit a donor pledge/contribution (`in_kind` or sandbox `monetary`) toward a requirement.
- **Auth / Role:** `donor` (CSRF required).
- **Body:** `{ contributionType: "in_kind" | "monetary", quantity: 25, amountMinor?, currency?, donationId?, isAnonymous?, notes? }`
- **Validation:** `quantity` must be integer `>= 1` and `<= requirement.remainingQuantity`.
- **Response (`201`):** Created contribution record (`status: 'pledged'`).
- **Errors:** `409 OVER_FULFILLMENT` (exceeds remaining needed), `409 INVALID_STATUS_TRANSITION` (requirement already fulfilled/cancelled).

### `POST /api/v1/requirements/:id/fulfillments` *(Module E)*
- **Purpose:** Record verified fulfillment progress with supporting evidence.
- **Auth / Role:** `ngo_admin` (owner).
- **Body:** `{ sourceType: "contribution" | "resource_transfer" | "direct_ngo_update", sourceId?, quantityFulfilledDelta: 25, fulfillmentDate?, evidenceUrls[]?, notes? }`
- **Business Logic:** Atomically increments `fulfilledQuantity`, decrements `remainingQuantity` & `shortageQuantity` (rejects `> requiredQuantity` with `409 OVER_FULFILLMENT`), recalculates `shortageSeverity` and `status` (`partially_fulfilled` / `fulfilled`), appends immutable `requirement_fulfillments` ledger record.
- **Response (`201`):** Updated requirement + fulfillment history record.

### `PATCH /api/v1/requirements/:id/fulfillments/:fulfillmentId/verify` *(Module E)*
- **Purpose:** Moderator or authorized owner marks a fulfillment entry `verified`, `disputed`, or `rejected` with notes.
- **Auth / Role:** `moderator` (or owning `ngo_admin` for `verified`).
- **Response (`200`):** Updated fulfillment record + audit log.

### `GET /api/v1/requirements/:id/fulfillments`
- **Purpose:** Paginated append-only fulfillment history for a requirement.
- **Auth / Role:** Public (summary) / Owner & Moderator (full evidence links).

---

## 2. Dynamic Shortage Detection (`/api/v1/shortages` — Module D)

### `GET /api/v1/shortages`
- **Purpose:** Return **only active incomplete shortages** (`status IN ['open','partially_fulfilled']` AND `shortageQuantity > 0`), sorted by severity (`critical -> low`) then nearest deadline.
- **Auth / Role:** Public.
- **Query Params:** `category`, `severity`, `city`, `ngoProfileId`, `page`, `limit`.
- **Guarantee:** Fulfilled (`shortageQuantity === 0`), expired, or cancelled requirements **never** appear here.

---

## 3. Explainable Rule-Based Matching (`/api/v1/matching` — Module B)

> **Honesty Label:** All matching endpoints use a deterministic **rule-based scoring algorithm**, not ML/AI.

### `GET /api/v1/matching/volunteers`
- **Purpose:** Find ranked suitable volunteers for an NGO requirement or opportunity.
- **Auth / Role:** `ngo_admin` (owner of target) or `moderator` (or `volunteer` fetching own matched opportunities via `?mode=opportunities`).
- **Query Params:** `requirementId` OR `opportunityId` (one required), `limit` (default `20`).
- **Response (`200`):**
  ```json
  {
    "success": true,
    "message": "Rule-based volunteer matches computed",
    "data": [
      {
        "volunteerProfileId": "676d1a001122334455667901",
        "displayName": "Consented Volunteer Name",
        "matchScore": 85,
        "engineType": "rule_based_v1",
        "matchedSkills": ["first_aid", "logistics"],
        "scoreBreakdown": {
          "skillScore": 50,
          "availabilityScore": 20,
          "locationScore": 15,
          "priorityBonus": 0
        }
      }
    ]
  }
  ```

### `GET /api/v1/matching/resources`
- **Purpose:** Suggest available surplus `resource_listings` from other NGOs matching a target `requirementId` (category, available quantity, and location proximity).
- **Auth / Role:** `ngo_admin` (owner of requirement) or `moderator`.
- **Query Params:** `requirementId` (required), `limit`.
- **Response (`200`):** Ranked surplus listings with explainable `matchScore` & `coveragePercentage`.

---

## 4. Resource Redistribution (`/api/v1/resources` — Module C)

### `POST /api/v1/resources`
- **Purpose:** Publish a surplus resource listing.
- **Auth / Role:** `ngo_admin` (`requireVerifiedNgo`).
- **Body:** `{ title, description, category, unit, totalQuantity, condition, expiryDate?, pickupLocation }`
- **Response (`201`):** Created listing (`allocatedQuantity: 0`, `availableQuantity: totalQuantity`, `status: 'available'`).

### `GET /api/v1/resources`
- **Purpose:** Browse available surplus resources (`available` / `partially_allocated` by default).
- **Auth / Role:** `ngo_admin` (verified) or `moderator` *(or `?public=true` sanitized summary)*.
- **Query Params:** `category`, `city`, `condition`, `mine`, `page`, `limit`.

### `POST /api/v1/resources/:id/requests`
- **Purpose:** Request a quantity from another NGO's surplus listing.
- **Auth / Role:** `ngo_admin` (`requireVerifiedNgo`, **must differ** from listing owner).
- **Body:** `{ requestedQuantity, justification, linkedRequirementId? }`
- **Validation:** `requestedQuantity <= listing.availableQuantity`.
- **Response (`201`):** Created request (`status: 'pending'`).
- **Errors:** `400 BAD_REQUEST` (self-request), `409 INSUFFICIENT_QUANTITY`.

### `GET /api/v1/resources/requests`
- **Purpose:** List incoming (as owner) or outgoing (as requester) resource requests.
- **Auth / Role:** `ngo_admin` (scoped to own NGO) or `moderator`.
- **Query Params:** `direction` (`incoming` | `outgoing`), `status`, `page`, `limit`.

### `PATCH /api/v1/resources/requests/:id`
- **Purpose:** Accept or reject an incoming resource request (or requester cancels pending request).
- **Auth / Role:** Listing owner `ngo_admin` (`accept`/`reject`) or requester `ngo_admin` (`cancel`).
- **Body:** `{ "action": "accept" | "reject" | "cancel", "decisionNotes": "Ready for pickup" }`
- **Business Logic:** On `accept`, executes atomic reservation transaction incrementing `allocatedQuantity`, decrementing `availableQuantity`, updating listing status, and creating `resource_transfers` (`status: 'scheduled'`).
- **Errors:** `403 FORBIDDEN`, `409 INSUFFICIENT_QUANTITY`, `409 INVALID_STATUS_TRANSITION`.

### `POST /api/v1/resources/transfers`
- **Purpose:** Retrieve/create transfer record for an accepted request (if manually scheduled outside auto-create).
- **Auth / Role:** Source/destination `ngo_admin` or `moderator`.

### `PATCH /api/v1/resources/transfers/:id/status`
- **Purpose:** Advance transfer lifecycle (`scheduled -> in_transit -> delivered -> confirmed` or `cancelled`).
- **Auth / Role:** Source `ngo_admin` (`in_transit`, `delivered`), destination `ngo_admin` (`confirmed`), or `moderator`.
- **Business Logic:** On `confirmed`, if `linkedRequirementId` is set, atomically records `requirement_fulfillments` entry & updates requirement shortage.
- **Response (`200`):** Updated transfer + audit log.
