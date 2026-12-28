# SOCIALSYNC – Integration Guidelines & Milestone Plan

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. Purpose

This document defines how five independently developed modules integrate smoothly into `develop` and `main` without schema drift, duplicate endpoints, or broken cross-module dependencies.

---

## 2. Module Dependency Graph

```mermaid
flowchart TD
    M1["Member 1: Auth, Users, NGO Profiles, Moderation, Consent, Audit, Notifications"]
    M2["Member 2: Campaigns, Updates, Expenses, Impact Reports"]
    M3["Member 3: Sandbox Donations"]
    M4["Member 4: Volunteers, Opportunities, Shifts, Attendance"]
    M5["Member 5: Need-to-Action Intelligence"]

    M2 -->|"requires auth, verified NGO, moderation, consent, audit"| M1
    M3 -->|"requires auth, anonymous consent, audit"| M1
    M3 -->|"atomic totalRaisedMinor update"| M2
    M4 -->|"requires auth, consent, audit"| M1
    M4 -->|"optional campaignId link"| M2
    M5 -->|"requires auth, verified NGO, notifications, audit"| M1
    M5 -->|"optional campaignId link"| M2
    M5 -->|"reads volunteer_profiles for skill matching"| M4
    M5 -->|"links monetary requirement contributions (sandbox)"| M3
```

---

## 3. Shared Interface Contracts Between Members

To avoid tight coupling and merge conflicts, cross-module communication uses explicit **exported service interfaces**:

| Provider | Consumer(s) | Contract / Helper Function | Guarantee |
|---|---|---|---|
| **Member 1** | M2, M3, M4, M5 | `authenticate`, `authorize(...roles)`, `requireVerifiedNgo` middleware | Populates typed `req.user` (`id`, `role`, `accountStatus`, `ngoProfileId?`, `volunteerProfileId?`). |
| **Member 1** | M2, M3, M4, M5 | `auditService.log(entry, session?)` | Writes immutable audit entry; accepts optional Mongoose session. |
| **Member 1** | M2, M3, M4, M5 | `notificationService.notify(payload)` | Safe non-blocking notification dispatch. |
| **Member 1** | M2, M3, M4 | `consentService.hasActiveConsent(subject, purpose)` | Returns boolean + active `ConsentRecord._id`. |
| **Member 2** | M3 | `campaignService.recordSucceededDonation(campaignId, amountMinor, session)` | Atomically increments `totalRaisedMinor` & `donorCount` only if campaign exists & is `active`. |
| **Member 2** | M1 (Moderation) | `campaignService.applyModerationDecision(campaignId, decision, moderatorId, notes)` | Updates status (`approved`/`rejected`) and appends `moderationHistory[]`. |
| **Member 2** | M4, M5 | `campaignService.assertCampaignBelongsToNgo(campaignId, ngoProfileId)` | Validates optional campaign link. |
| **Member 4** | M5 | `volunteerProfileService.findMatchCandidates(filters)` | Returns consented/active volunteer profiles with normalized skills, availability, and location. |
| **Member 5** | M2 | `requirementService.getCampaignShortageSummary(campaignId)` | Returns open requirements & shortage counts for campaign detail/transparency views. |

---

## 4. Integration Sequence & Milestones

1. **Milestone 0 – Foundation Freeze (Day 1–3, Member 1)**
   - Docs, DB schemas agreed, root configs, Express skeleton, MongoDB connection, error/response helpers, Auth & RBAC merged to `develop`.
2. **Milestone 1 – Core Domain Entities (Week 1–2)**
   - M2 merges `campaigns` CRUD & public listing.
   - M4 merges `volunteer_profiles`, `volunteer_opportunities`, `volunteer_shifts`.
   - M5 merges `ngo_requirements` & shortage calculator unit tests.
3. **Milestone 2 – Transactional Flows (Week 2–3)**
   - M1 merges `moderation`, `consent`, `audit_logs`, `notifications`.
   - M3 merges sandbox `donations` integrated with M2's atomic campaign helper.
   - M4 merges atomic shift `registrations` & `attendance`.
4. **Milestone 3 – Reporting & Intelligence (Week 3–4)**
   - M2 merges `campaign_updates`, `campaign_expenses`, `impact_reports`, transparency dashboard.
   - M5 merges `contributions`, rule-based volunteer matching, `resource_listings` / `requests` / `transfers`, `requirement_fulfillments`.
5. **Milestone 4 – End-to-End Integration & Hardening (Week 4–5, All)**
   - Full Postman + automated integration + E2E walkthrough across all 4 roles.
   - Security checklist, performance index verification, bug bash, and deployment readiness.

---

## 5. Rules for Updating Shared Files

The following files are **integration hotspots** — coordinate with Member 1 before editing:
- `backend/src/routes/index.ts` (each module exports its own `<module>.routes.ts`; `index.ts` only mounts one line per module).
- `backend/src/app.ts`
- `backend/src/constants/enums.ts`
- `backend/src/types/express.d.ts`
- `frontend/src/types/api.ts`
- `frontend/src/components/layout/*`
- `frontend/package.json` & `backend/package.json`
