# SOCIALSYNC – Functional Requirements Specification

**Project Title:** SOCIALSYNC – Intelligent NGO Resource, Campaign and Impact Management Platform  
**Tagline:** Connecting Needs. Creating Impact.  
**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead, System Architect & Backend Foundation Developer  
**Status:** Baseline Approved for Five-Member Development

---

## 1. Purpose and Scope

This document defines the functional requirements (FRs) for **SOCIALSYNC** across all **10 development phases**, including the dedicated **Need-to-Action Intelligence System** (Modules A–E). Every requirement is assigned a unique identifier (`FR-<MODULE>-<NNN>`), owning role(s), priority (`Must` / `Should` / `Could`), owning developer, and acceptance criteria.

> **Implementation Alignment Note (2027-01-02):** The tables below preserve the original v1.0 baseline specification. Where the implemented codebase intentionally evolved or deferred items, the following canonical differences apply:
> - **Roles & Enums:** Implemented strictly in **`UPPER_SNAKE_CASE`** (`PLATFORM_ADMIN`, `MODERATOR`, `NGO_ADMIN`, `DONOR`, `VOLUNTEER`). Tenant-scoped NGO staff roles live separately in `ngoMemberships` (`NGO_OWNER`, `NGO_ADMIN`, `CAMPAIGN_MANAGER`, `FINANCE_MANAGER`, `COORDINATOR`).
> - **API Routing:** Routers mount directly in `backend/src/app.ts` under `/api/v1/*`, with tenant-scoped NGO operations under `/api/v1/ngos/:ngoId/*`. See [docs/api/api-overview.md](../api/api-overview.md) for exact implemented endpoints.
> - **Frontend Routes:** Role workspace homes use `/ngo`, `/donor`, `/volunteer`, and `/moderator` (without `/dashboard` suffixes). Needs discovery is authenticated at `/donor/needs` (no public `/needs` route). Shared Notification Center lives at `/notifications`; consent self-management lives on `/account`.
> - **`FR-AUTH-006` (Profile `bio`):** Implemented `fullName`, `phone`, `location`, and `avatarUrl` via `PATCH /api/v1/auth/me`; optional `bio` is not present in `User.ts`.
> - **`FR-REP-005` (Transparency Summary):** Implemented via client-side aggregation on `/transparency`; no server-side `GET /api/v1/transparency/summary` endpoint yet (audit finding `FND-P2-02`).
> - **`FR-N2A-004` (Rule-Based Matching Engine):** Dedicated `/api/v1/matching/*` scoring endpoints are not yet implemented; volunteer discovery currently filters by `city`/`skill` on `GET /api/v1/opportunities` (audit finding `FND-P2-01`).
> - **`FR-N2A-010` (`/api/v1/shortages`):** Shortage sorting/filtering and zero-shortage exclusion are served via `GET /api/v1/requirements` rather than a separate `/shortages` route.
> - **`FR-MOD-004` (Content Reporting):** Intentionally **deferred** (`POST /api/v1/moderation/reports` not implemented).
> - **Module 3 Registration Modes (Option C):** Extended with opportunity-level `registrationMode` (`INSTANT_CONFIRMATION` default, `NGO_APPROVAL_REQUIRED`); server strictly derives initial status and rejects client-supplied `initialStatus`.

---

## 2. Phase-to-Module Traceability

| Phase | Phase Name | Primary Module(s) | Primary Owner |
|---|---|---|---|
| Phase 1 | Requirement Analysis & Planning | Architecture, Roles, Use Cases, DB Design | Member 1 |
| Phase 2 | UI/UX Design & Project Setup | Shared Next.js + Express + MongoDB Foundation | Member 1 (shared UI) |
| Phase 3 | User Authentication & Role Management | Auth, Users, RBAC, Account Status, Password Reset | Member 1 |
| Phase 4 | Campaign Management | Campaigns, Status Lifecycle, Progress | Member 2 |
| Phase 5 | Sandbox Donation Management | Donations, Idempotency, Anonymous Giving | Member 3 |
| Phase 6 | Volunteer Management | Profiles, Opportunities, Shifts, Attendance | Member 4 |
| Phase 7 | Progress, Expense & Impact Reporting | Updates, Expenses, Impact Reports, Transparency | Member 2 (w/ M1, M3) |
| Phase 8 | Need-to-Action Intelligence System | Requirements, Matching, Redistribution, Shortages, Fulfillment | Member 5 |
| Phase 9 | Moderation, Consent & Security | Moderation, Consent Records, Security, Audit Logs | Member 1 |
| Phase 10 | Testing & Deployment | Unit/Integration/E2E Testing, Docs, Deployment | All (coord. Member 1) |

---

## 3. Detailed Functional Requirements

### 3.1 Authentication, Users & RBAC (Phase 3 – Member 1)

| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-AUTH-001 | **User Registration** – Register as `donor`, `volunteer`, or `ngo_admin`. Public signup must reject `moderator` role requests. | Visitor | Must | Email normalized lowercase & unique; password hashed with bcrypt; `ngo_admin` creates linked `NGOProfile` in `pending` verification status. |
| FR-AUTH-002 | **Login** – Authenticate using email and password, issuing `HttpOnly` JWT access cookie (`15m`) and refresh cookie (`7d`). | All Roles | Must | Returns sanitized user profile (no `passwordHash`); rejects suspended/deactivated accounts; logs audit event on repeated failures. |
| FR-AUTH-003 | **Logout** – Invalidate the active refresh session server-side and clear auth cookies. | All Roles | Must | Refresh token hash removed from `users.refreshSessions`; subsequent refresh call returns `401`. |
| FR-AUTH-004 | **Current Session Check** – Return authenticated user summary, role, account status, and linked profile IDs. | All Roles | Must | `GET /api/v1/auth/me` works across page reloads using cookies. |
| FR-AUTH-005 | **Password Reset Architecture** – Forgot/reset password flow using single-use, hashed, time-limited tokens (`15–30 min`). | All Roles | Must | Endpoint never reveals whether email exists (prevents user enumeration); revokes active refresh sessions upon reset. |
| FR-AUTH-006 | **Profile Management** – View and update own profile fields (name, phone, avatar, location, bio). Role and verification fields are immutable via self-update. | All Roles | Must | Backend allow-list strips disallowed fields; `email` change requires re-verification (future enhancement). |
| FR-AUTH-007 | **Account Status Management** – Moderators can activate, suspend, or deactivate user accounts. | Moderator | Must | Suspended users receive `403 ACCOUNT_SUSPENDED` on protected routes; action logged in `audit_logs`. |
| FR-AUTH-008 | **Role-Based Access Control (RBAC)** – Enforce role and resource ownership checks on every protected API endpoint. | System | Must | Frontend route guards are UX-only; Express middleware is authoritative. |

---

### 3.2 Campaign Management (Phase 4 – Member 2)

| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-CMP-001 | **Create Campaign** – NGO Admins create campaigns with title, slug, description, category, images, funding goal (`goalAmountMinor` + `currency`), location, start date, and deadline. | NGO Admin | Must | New campaigns start as `draft`; `goalAmountMinor` is a positive integer in minor currency units. |
| FR-CMP-002 | **Edit Campaign** – Edit draft/rejected campaigns and permitted metadata of active campaigns (e.g., images, description). Core financial goals cannot be lowered below `totalRaisedMinor`. | NGO Admin (owner) | Must | Ownership checked against `ngoProfileId`; status changes follow allowed transition map. |
| FR-CMP-003 | **Campaign Submission for Approval** – Transition `draft` or `rejected` campaign to `pending_approval`. | NGO Admin (owner) | Must | Required fields validated before submission; moderator notification emitted. |
| FR-CMP-004 | **Campaign Lifecycle Statuses** – Support `draft`, `pending_approval`, `approved`, `rejected`, `active`, `completed`, `cancelled`. | System / NGO Admin / Moderator | Must | Invalid transitions return `409 INVALID_STATUS_TRANSITION`. |
| FR-CMP-005 | **Public Campaign Listing & Filtering** – Browse `active` and `completed` campaigns with search, category, city/region, status, urgency, sorting, and pagination. | Public / All | Must | Unapproved (`draft`, `pending_approval`, `rejected`) campaigns are never exposed publicly. |
| FR-CMP-006 | **Campaign Details & Progress** – Display description, verified NGO summary, funding progress (`totalRaisedMinor` / `goalAmountMinor`), donor count (anonymity respected), deadline, updates, and linked requirements. | Public / All | Must | Progress percentage capped visually at 100% while displaying actual raised amount. |
| FR-CMP-007 | **Campaign Deletion/Archival** – Soft-delete/archive `draft` campaigns without transactions; campaigns with donations must be `cancelled` rather than hard-deleted. | NGO Admin (owner) / Moderator | Must | Preserves referential integrity for donations, updates, and expenses. |

---

### 3.3 Sandbox Donation Management (Phase 5 – Member 3)

> **Explicit Constraint:** All donations are **sandbox simulations**. No real payment gateway or real money transfer occurs.

| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-DON-001 | **Initiate Sandbox Donation** – Donors select an `active` campaign, enter `amountMinor` and `currency`, choose `isAnonymous`, and select `simulateOutcome` (`success` or `failure`). | Donor | Must | `isSandbox` is strictly stored as `true`. Rejects non-active campaigns or non-positive amounts. |
| FR-DON-002 | **Idempotent Processing** – Accept an `Idempotency-Key` header (or body `idempotencyKey`) to prevent duplicate donation records or double-counted campaign totals. | System | Must | Repeated request with same `(donorId, idempotencyKey)` returns the existing transaction without creating a duplicate or re-incrementing totals. |
| FR-DON-003 | **Successful Simulation Handling** – Mark transaction `succeeded`, record receipt number & `processedAt`, and atomically increment `campaigns.totalRaisedMinor` and `campaigns.donorCount`. | System | Must | Performed within a MongoDB transaction (with documented fallback pattern if standalone server). |
| FR-DON-004 | **Failed Simulation Handling** – Mark transaction `failed` with simulated failure reason; **never** update campaign totals. | System | Must | Campaign `totalRaisedMinor` and `donorCount` remain unchanged. |
| FR-DON-005 | **Anonymous Donations** – Support `isAnonymous: true` so donor name, email, and ID are omitted from public campaign donor feeds and NGO public lists. | Donor | Must | Donor still sees the record in their own private history; backend DTO serializer enforces masking. |
| FR-DON-006 | **Donation History** – Donors view paginated personal donation history (including succeeded, failed, reversed). NGO Admins view campaign-scoped donations (with anonymous masking unless legal/audit role). | Donor / NGO Admin | Must | Filterable by status, date range, and campaign. |
| FR-DON-007 | **Donation Reversal / Correction** – Moderators (authorized adjustment workflow) can record a compensating reversal rather than deleting a transaction record. | Moderator | Should | Marks `transactionStatus: 'reversed'`, links reversal reason, decrements campaign total atomically, writes `audit_logs`. |

---

### 3.4 Volunteer Management (Phase 6 – Member 4)

| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-VOL-001 | **Volunteer Profile Management** – Volunteers create/update profile with skills (normalized lowercase tags), experience years, weekly availability windows, preferred activities, location, interests, and directory consent flag. | Volunteer | Must | One-to-one with `users` via unique `userId`. |
| FR-VOL-002 | **Create Volunteer Opportunity** – NGO Admins publish opportunities linked optionally to a campaign, specifying required skills, location, remote flag, priority, and description. | NGO Admin (owner) | Must | Validated against owning `ngoProfileId`. |
| FR-VOL-003 | **Create & Manage Volunteer Shifts** – NGO Admins define shift date, start/end time, location, and `capacity` (`>= 1`). | NGO Admin (owner) | Must | Prevents reducing `capacity` below current `confirmedCount`. |
| FR-VOL-004 | **Browse & Filter Opportunities** – Volunteers search opportunities by skill, location, date, remote option, and open slots. | Volunteer / Public | Must | Excludes unpublished/cancelled opportunities from public browse. |
| FR-VOL-005 | **Atomic Shift Registration** – Volunteers register for a shift; backend prevents **duplicate registrations** and **overbooking** (`confirmedCount < capacity`). | Volunteer | Must | Unique partial index on active `(shiftId, volunteerId)` + atomic conditional increment `$inc: { confirmedCount: 1 }` with `{ confirmedCount: { $lt: capacity } }` filter. |
| FR-VOL-006 | **Cancel Shift Registration** – Volunteers cancel an upcoming shift registration; atomically decrements `confirmedCount`. | Volunteer (owner) | Must | Cancelled registration changes status to `cancelled` and frees capacity immediately. |
| FR-VOL-007 | **Attendance Recording** – NGO Admins mark registered volunteers as `present`, `absent`, `late`, or `excused` with optional hours logged and notes. | NGO Admin (owner) | Must | Creates/updates `attendance` record; unauthorized NGOs receive `403`. |
| FR-VOL-008 | **Participation History** – Volunteers view past/upcoming registrations, attendance status, and total verified service hours. | Volunteer | Must | Derived consistently from `volunteer_registrations` and `attendance`. |

---

### 3.5 Progress, Expense & Impact Reporting (Phase 7 – Member 2)

| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-REP-001 | **Campaign Progress Updates** – NGO Admins post timestamped updates with title, body, milestones, and media attachments. | NGO Admin (owner) | Must | Updates linked to `campaignId`; visible on public campaign page for approved/active/completed campaigns. |
| FR-REP-002 | **Campaign Expense Records** – NGO Admins log expenses with category, description, `amountMinor`, `currency`, vendor, date incurred, and optional receipt document. | NGO Admin (owner) | Must | Keeps expenses completely separate from donations; edits/deletes are audited (or soft-voided). |
| FR-REP-003 | **Financial Calculation Consistency** – Compute `fundsReceivedMinor` (sum of `succeeded` donations), `fundsSpentMinor` (sum of approved/active expenses), and `remainingFundsMinor = fundsReceivedMinor - fundsSpentMinor`. | System | Must | Aggregation service reconciles against cached campaign summary fields. |
| FR-REP-004 | **Impact Reports** – NGO Admins create and publish impact reports containing beneficiary counts (non-PII aggregates), completed activities, outcomes, expense breakdown, and consent-checked stories/photos. | NGO Admin (owner) | Must | Publishing beneficiary stories/photos requires explicit linked `ConsentRecord`. |
| FR-REP-005 | **Public Transparency Dashboard** – Public view displaying aggregate platform & per-campaign funds received, funds spent, remaining funds, verified expenses, and published impact reports. | Public / All | Must | No private donor PII, private receipts with sensitive bank details, or unconsented beneficiary PII exposed. |

---

### 3.6 Need-to-Action Intelligence System (Phase 8 – Member 5)

> **Important Honesty Statement:** Matching uses an **explainable, deterministic rule-based scoring algorithm**. It is **not** a trained ML/AI model.

#### Module A – Need-Based Contribution Matching
| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-N2A-001 | **Publish NGO Requirement** – NGOs publish requirements (`food_kits`, `blankets`, `medical_supplies`, `clothing`, `educational_materials`, `essential_supplies`, etc.) with required quantity, unit, priority, location/service area, deadline, and optional `campaignId`. | NGO Admin | Must | Initializes `fulfilledQuantity: 0`, `remainingQuantity: requiredQuantity`, `shortageQuantity: requiredQuantity`, `status: 'open'`. |
| FR-N2A-002 | **Browse & Filter Requirements** – Donors browse requirements filtered by category, priority, urgency/shortage, location, status, and deadline. | Public / Donor | Must | Completed (`fulfilled`) requirements are excluded from active shortage lists by default. |
| FR-N2A-003 | **Contribute to Requirement** – Donors pledge/contribute monetary (sandbox) or in-kind quantities toward a specific requirement. | Donor | Must | Rejects contributions exceeding remaining unfulfilled quantity; creates `contributions` record linked to `requirementId`. |

#### Module B – Skill-Based Volunteer Matching
| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-N2A-004 | **Rule-Based Volunteer Matching Engine** – Compute an explainable compatibility score (0–100) matching volunteer profiles to requirements/opportunities using: skill overlap, availability compatibility, location compatibility (or remote), and requirement priority boost. | NGO Admin / Volunteer / System | Must | Response includes itemized `scoreBreakdown` (e.g., `skillScore`, `availabilityScore`, `locationScore`, `priorityBonus`) and `matchedSkills` list. |

#### Module C – Resource Redistribution
| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-N2A-005 | **Publish Surplus Resource Listing** – NGOs list surplus items with category, quantity available, condition, expiry (if perishable), pickup location, and notes. | NGO Admin | Must | Tracks `totalQuantity`, `allocatedQuantity`, and `availableQuantity = totalQuantity - allocatedQuantity`. |
| FR-N2A-006 | **Browse Surplus Resources** – Other verified NGOs browse available surplus resources by category, location, and condition. | NGO Admin | Must | Excludes `allocated`, `expired`, and `withdrawn` listings by default. |
| FR-N2A-007 | **Resource Requests & Decisions** – Receiving NGOs request a quantity (`<= availableQuantity`). Owning NGO accepts or rejects. | NGO Admin | Must | Accepting atomically reserves `allocatedQuantity` so overlapping requests cannot over-allocate. |
| FR-N2A-008 | **Resource Transfer Tracking** – Track transfer lifecycle (`scheduled` -> `in_transit` -> `delivered` -> `confirmed` / `cancelled`) and transferred quantity, preserving full ownership history. | NGO Admin (source & recipient) | Must | Delivery confirmation updates destination requirement fulfillment (when linked) and writes audit log. |

#### Module D – Dynamic Shortage Detection
| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-N2A-009 | **Shortage Calculation Service** – Calculate `shortageQuantity = requiredQuantity - fulfilledQuantity` (never negative). Assign dynamic shortage severity (`critical`, `high`, `medium`, `low`) based on shortage percentage and days until deadline. | System | Must | Automatically re-evaluated on every verified fulfillment or requirement quantity update. |
| FR-N2A-010 | **Active Shortage Feed** – Expose `GET /api/v1/shortages` returning only incomplete (`open` / `partially_fulfilled`) requirements with `shortageQuantity > 0`, sorted by severity and deadline. | Public / All | Must | Fulfilled requirements **never** appear as active shortages. |

#### Module E – Requirement Fulfillment Verification
| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-N2A-011 | **Update & Verify Fulfillment** – NGOs record fulfillment increments with date, quantity delta, supporting evidence URLs, and notes. Transitions requirement status to `partially_fulfilled` or `fulfilled`. | NGO Admin (owner) / Moderator | Must | Strictly rejects any update where `newFulfilledQuantity > requiredQuantity` or unauthorized actor attempts status change. |
| FR-N2A-012 | **Fulfillment History** – Store immutable append-only history entries in `requirement_fulfillments` linking contribution/transfer references. | System | Must | Reconcilable audit trail between `contributions`, `resource_transfers`, and `ngo_requirements.fulfilledQuantity`. |

---

### 3.7 Moderation, Consent & Security (Phase 9 – Member 1)

| ID | Requirement | Actor(s) | Priority | Acceptance Criteria |
|---|---|---|---|---|
| FR-MOD-001 | **Pending Campaign Review Queue** – Moderators view campaigns in `pending_approval` ordered by submission time. | Moderator | Must | Displays campaign details, NGO verification status, and linked docs. |
| FR-MOD-002 | **Approve / Reject Campaign** – Moderators approve or reject campaigns with mandatory notes on rejection. | Moderator | Must | Records moderator ID, timestamp, decision, reason in `campaigns.moderationHistory[]` and `audit_logs`; notifies NGO Admin. |
| FR-MOD-003 | **NGO Profile Verification** – Moderators verify/reject newly registered NGO profiles before NGOs can publish live campaigns. | Moderator | Must | Unverified NGOs can save drafts but cannot move campaigns to `active`. |
| FR-MOD-004 | **User/Content Reporting** – Authenticated users can flag suspicious campaigns, listings, or updates for moderator review. | All Roles | Should | Stored with reporter reference, reason, target entity, and moderation resolution. |
| FR-MOD-005 | **Consent Management** – Record granular consent decisions (`public_donor_display`, `public_volunteer_profile`, `beneficiary_story_publication`, `beneficiary_media_publication`, etc.) with version, timestamp, and revocation support. | All Roles / NGO Admin | Must | Append-only history in `consent_records`; public APIs check consent before exposing protected fields. |
| FR-MOD-006 | **Audit Logging** – Append immutable logs for authentication events, role/status changes, moderation actions, financial records/reversals, resource transfers, and fulfillments. | System / Moderator | Must | Read-only endpoint restricted to `moderator` role. |
| FR-MOD-007 | **Notifications** – In-app notification records for campaign approvals/rejections, donations, shift registrations, resource requests, and critical shortages. | All Roles | Should | Users can read and mark only their own notifications as read. |

---

### 3.8 Frontend Pages Required (Phase 2 – Shared)

| Page | Route Group | Access |
|---|---|---|
| Landing page | `(public)/` | Public |
| Campaign listing page | `(public)/campaigns` | Public |
| Campaign details page | `(public)/campaigns/[id]` | Public |
| Public transparency & reporting dashboard | `(public)/transparency` | Public |
| Need-to-Action shortage explorer | `(public)/needs` | Public |
| Login page | `(auth)/login` | Guest |
| Registration page | `(auth)/register` | Guest |
| Forgot / Reset password | `(auth)/forgot-password`, `(auth)/reset-password` | Guest |
| NGO Admin dashboard | `(ngo)/ngo/dashboard` | `ngo_admin` |
| Campaign creation / management | `(ngo)/ngo/campaigns` | `ngo_admin` |
| Volunteer & shift management | `(ngo)/ngo/volunteers` | `ngo_admin` |
| Expense & impact reporting | `(ngo)/ngo/reports` | `ngo_admin` |
| Need-to-Action NGO workspace | `(ngo)/ngo/requirements` | `ngo_admin` |
| Resource redistribution marketplace | `(ngo)/ngo/resources` | `ngo_admin` |
| Donor dashboard & donation interface | `(donor)/donor/dashboard`, `(donor)/donor/donations` | `donor` |
| Volunteer dashboard & opportunity/shift browse | `(volunteer)/volunteer/dashboard`, `(volunteer)/volunteer/opportunities` | `volunteer` |
| Moderator dashboard & queues | `(moderator)/moderator/dashboard`, `(moderator)/moderator/campaigns` | `moderator` |
