# SOCIALSYNC – Five-Member Team Responsibilities & Module Ownership

**Document Version:** 1.0.0  
**Team Lead:** Member 1

---

## 1. Team Ownership Matrix

| Member | Role | Owned Backend Modules | Owned Collections | Owned Frontend Routes | Branch |
|---|---|---|---|---|---|
| **Member 1** | Team Lead, System Architect & Backend Foundation | `auth`, `users`, `moderation`, `consent`, `notifications`, `audit`, `health`, shared middleware/config | `users`, `ngo_profiles`, `notifications`, `consent_records`, `audit_logs` | `(auth)/*`, `(moderator)/*`, shared `layout/` & `common/` components | `feature/authentication` |
| **Member 2** | Campaign Management & Reporting Developer | `campaigns`, `campaignUpdates`, `campaignExpenses`, `impactReports` | `campaigns`, `campaign_updates`, `campaign_expenses`, `impact_reports` | `(public)/campaigns/*`, `(public)/transparency`, `(ngo)/ngo/campaigns/*`, `(ngo)/ngo/reports/*` | `feature/campaigns` |
| **Member 3** | Donation Management Developer | `donations` (sandbox simulation, idempotency, reversals, receipts) | `donations` *(atomic update helper into `campaigns`)* | `(donor)/donor/*`, campaign donation modal/panel | `feature/donations` |
| **Member 4** | Volunteer Management Developer | `volunteers`, `opportunities`, `shifts`, `registrations`, `attendance` | `volunteer_profiles`, `volunteer_opportunities`, `volunteer_shifts`, `volunteer_registrations`, `attendance` | `(volunteer)/volunteer/*`, `(ngo)/ngo/volunteers/*` | `feature/volunteers` |
| **Member 5** | Need-to-Action Intelligence Developer | `requirements`, `contributions`, `matching`, `shortages`, `fulfillments`, `resources`, `transfers` | `ngo_requirements`, `contributions`, `resource_listings`, `resource_requests`, `resource_transfers`, `requirement_fulfillments` | `(public)/needs/*`, `(ngo)/ngo/requirements/*`, `(ngo)/ngo/resources/*` | `feature/intelligence` |

---

## 2. Detailed Individual Deliverables

### Member 1 – Team Lead & Architecture Owner
- Establish master architecture, database design, API conventions, ADRs, and repository foundation.
- Implement Express foundation (`app.ts`, `server.ts`, MongoDB connection, env loader, centralized error handler, request logger, rate limiter, CSRF/CORS/helmet setup).
- Implement authentication (`register`, `login`, `logout`, `me`, password reset), RBAC middleware (`authenticate`, `authorize`, `requireVerifiedNgo`), user/NGO profile APIs, moderation endpoints, consent service, audit logger helper, and notification service.
- Manage GitHub repository rules, branch protection, PR reviews, integration checkpoints, security reviews, and deployment coordination.

### Member 2 – Campaign Management & Reporting
- Implement campaign CRUD, status transition validator, filtering/pagination/search, image metadata handling, progress calculation DTO.
- Implement campaign updates, expense records (separate from donations), impact report creation/publishing (calling Member 1's consent verification helper), and public transparency aggregations.
- Expose a clean service helper `campaignService.assertCampaignOwnedAndActive()` and `campaignService.incrementDonationTotals()` (shared contract with Member 3).

### Member 3 – Donation Management
- Implement sandbox donation initiation (`simulateOutcome: 'success' | 'failure'`), `Idempotency-Key` enforcement, receipt code generation, anonymous masking DTO serializer, donation history (donor + NGO masked views).
- Coordinate MongoDB transaction / atomic update of `campaigns.totalRaisedMinor` & `campaigns.donorCount` strictly on `succeeded` status.
- Implement reversal hook invoked by Member 1's moderator controller.

### Member 4 – Volunteer Management
- Implement volunteer profile CRUD (normalized skills, availability windows, location, consent linkage).
- Implement NGO volunteer opportunities, shift scheduling, capacity guards, atomic registration/cancellation (`$inc` + conditional filter preventing overbooking), attendance tracking, and participation history.
- Expose read-only query helpers used by Member 5's volunteer matching service.

### Member 5 – Need-to-Action Intelligence System
- **Module A:** NGO requirements CRUD & donor requirement contribution flow.
- **Module B:** Explainable rule-based volunteer matching algorithm (`scoreBreakdown` + `matchedSkills`) reading Member 4's `volunteer_profiles`.
- **Module C:** Surplus resource listings, inter-NGO resource requests with atomic reservation, and transfer tracking.
- **Module D:** Dynamic shortage calculation service (`shortageQuantity = requiredQuantity - fulfilledQuantity`) and active shortage feed.
- **Module E:** Requirement fulfillment verification with append-only history and strict quantity bounds (`<= requiredQuantity`).

---

## 3. Shared Responsibilities (All 5 Members)

1. UI/UX consistency using shared Tailwind tokens and reusable components in `frontend/src/components/common/` & `layout/`.
2. Unit, integration, and API tests (Postman collections + automated Jest/Vitest tests) for owned modules.
3. Keeping API docs in `docs/api/` synchronized with implementation changes (update docs in the **same PR**).
4. Peer pull request reviews (at least 1 reviewer; Member 1 reviews cross-module & schema changes).
5. Integration testing and bug fixing prior to each milestone freeze.

---

## 4. Cross-Module Contact & Escalation Rules

- **Schema changes** to any existing collection require approval from the owning member **and** Member 1 before editing the Mongoose model.
- **Direct cross-module database writes are prohibited.** For example, Member 3 does not mutate `campaigns` using raw ad-hoc queries outside the shared transactional helper agreed with Member 2.
- **Blocking dependencies** are raised via GitHub Issues with label `blocked` and tagged to the blocking module owner + Member 1.
