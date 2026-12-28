# SOCIALSYNC – Testing Strategy & QA Architecture

**Document Version:** 1.0.0  
**Owner:** Member 1 (Coordinator) + All Members  
**Execution Status:** *Strategy defined; automated tests have not yet been executed because feature modules are not implemented yet.*

---

## 1. Testing Pyramid & Recommended Tooling

| Level | Tooling (Recommended) | Focus | Owner |
|---|---|---|---|
| **Unit Tests** | Vitest or Jest (TypeScript) | Pure functions, validators, state machines, rule-based matching score, shortage calculations, money math, auth helpers. | Each module owner |
| **Integration Tests** | Supertest + `mongodb-memory-server` (replica set mode) | Express endpoints, cookies/CSRF, RBAC, MongoDB constraints, transactions, idempotency, shift capacity races, fulfillment bounds. | Each module owner + M1 |
| **API / Contract Tests** | Postman Collection + Newman (optional CI) | Full `/api/v1/` contract checks, error envelopes, pagination, cross-role negative calls. | Shared |
| **End-to-End (E2E) Tests** | Playwright | Complete user journeys across Next.js UI + Express API + MongoDB. | Shared (M1 coordinates) |

---

## 2. Mandatory Test Scenario Matrix

### 2.1 Unit Testing Scope
- Zod schema validation (missing fields, invalid `ObjectId`, negative/float money amounts, disallowed roles).
- Campaign status state machine (`draft -> pending_approval -> approved -> active -> completed`, reject illegal jumps).
- Currency conversion & integer minor-unit formatting (`formatMoney(50000, 'INR')` → `₹500.00`).
- **Dynamic Shortage Calculation:**
  - `required: 100, fulfilled: 0` → `shortage: 100`, active shortage.
  - `required: 100, fulfilled: 60` → `shortage: 40`, `partially_fulfilled`.
  - `required: 100, fulfilled: 100` → `shortage: 0`, `fulfilled`, excluded from active shortages.
  - Guard rejects `fulfilled: 101` (`OVER_FULFILLMENT`).
- **Rule-Based Volunteer Matching:**
  - Exact skill match vs partial match vs zero match.
  - Availability overlap & location/remote compatibility.
  - Priority boost & deterministic tie-breaking.
  - Response always includes explainable `scoreBreakdown` and `matchedSkills`.
- RBAC & ownership policy helpers.

### 2.2 Integration Testing Scope
- Registration: valid donor/volunteer/ngo_admin; duplicate email (`409`); attempting `role: 'moderator'` (`400`/`403`).
- Login, logout, token refresh rotation, refresh reuse detection, suspended user denial (`403`).
- CSRF missing/mismatched token rejected (`403`) on mutations.
- Unauthorized cross-role & cross-NGO mutations return `403`.
- Campaign creation, submission, moderator approve/reject, rejection history, public visibility filtering.
- **Sandbox Donations:**
  - `simulateOutcome: 'success'` increments campaign `totalRaisedMinor` & `donorCount`.
  - `simulateOutcome: 'failure'` records `failed` transaction and **does not** modify campaign totals.
  - Duplicate `Idempotency-Key` returns existing transaction without double-incrementing.
  - `isAnonymous: true` masks identity on public/NGO feeds while visible in donor's private history.
  - Reversal decrements totals and preserves transaction record.
- **Volunteer Shifts:**
  - Duplicate registration prevented (`409`).
  - Concurrent registrations exceeding `capacity` reject overflow (`409 CAPACITY_EXCEEDED`).
  - Cancellation decrements `confirmedCount` and allows a new registration.
  - Attendance restricted to owning NGO Admin.
- **Expenses & Impact Reports:**
  - Funds received, spent, remaining reconciled accurately.
  - Publishing beneficiary story without active `ConsentRecord` fails (`400 CONSENT_REQUIRED`).
- **Need-to-Action & Resources:**
  - Requesting more than `availableQuantity` fails (`409`).
  - Concurrent request acceptances cannot over-allocate surplus listing.
  - Delivery confirmation updates fulfillment & recalculates shortage atomically.
- Invalid inputs, malformed IDs (`400 INVALID_ID`), NoSQL operator injection (`$ne`), oversized/disallowed uploads.

### 2.3 End-to-End (E2E) Critical Journeys
1. Register NGO Admin → Verify NGO (as Moderator) → Create & Submit Campaign → Approve (as Moderator) → Activate → Verify visible on public page.
2. Register Donor → Donate (success) → Donate (failure) → Anonymous donation → Verify campaign progress & masked donor feed.
3. Register Volunteer → Add skills & availability → View opportunity match → Register for shift → NGO records attendance → Verify participation history.
4. NGO publishes urgent requirement → Appears in `/needs` shortage dashboard → Donor contributes → NGO verifies fulfillment → Shortage drops / disappears when fulfilled.
5. NGO A lists surplus blankets → NGO B requests → NGO A accepts → Transfer tracked to `confirmed` → Quantities updated accurately.
6. NGO logs campaign expense → Transparency dashboard shows accurate Received / Spent / Remaining breakdown.
7. Network error / API `500` simulation → Frontend shows graceful `ErrorMessage` with retry button and no silent crash.

---

## 3. Target Coverage Guidelines (Baseline Goals)
- Core business services (donations, capacity, shortage, matching, auth, RBAC): **>= 80%** line/branch coverage.
- Controllers & validation schemas: key happy paths + all error codes covered.
- Do not pursue vanity 100% coverage on trivial boilerplate.
