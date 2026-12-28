# SOCIALSYNC – Cross-Module Integration Strategy

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. Integration Philosophy

SOCIALSYNC is developed in parallel by five developers. To prevent "big bang" integration failures at the end of the project, integration follows **contract-first, incremental merging into `develop`**:

1. **Freeze contracts early:** Database field names, status enums, API envelopes, and shared service interfaces documented in `docs/` are the single source of truth before coding begins.
2. **Stub shared boundaries during parallel development:** Each member can develop against shared interface signatures (e.g., Member 3 calling `campaignService.recordSucceededDonation()`).
3. **Integrate continuously:** Merge small, passing PRs into `develop` weekly at Milestones 0–4 rather than holding massive branches for a month.

---

## 2. Critical Cross-Module Integration Points

| Integration Pair | Integration Mechanism | Data Consistency Rule | Fallback / Failure Behavior |
|---|---|---|---|
| **M3 Donations → M2 Campaigns** | `campaignService.recordSucceededDonation(campaignId, amountMinor, session)` inside MongoDB transaction | Only `succeeded` donations increment `totalRaisedMinor` and `donorCount`. `failed` never mutates campaign. | Transaction aborts atomically; donation & campaign remain consistent; `500` returned safely. |
| **M1 Moderation → M2 Campaigns** | `campaignService.applyModerationDecision(...)` | Only `pending_approval` campaigns can be approved/rejected. Appends `moderationHistory[]` + `audit_logs`. | Rejects stale/duplicate moderation decision with `409 INVALID_STATUS_TRANSITION`. |
| **M2 Impact Reports → M1 Consent** | `consentService.hasActiveConsent(...)` | Beneficiary stories/photos cannot be published without active `ConsentRecord`. | Returns `422` / `400 CONSENT_REQUIRED` listing missing consent IDs. |
| **M5 Matching → M4 Volunteers** | `volunteerProfileService.findMatchCandidates(...)` | Excludes inactive/suspended volunteers; respects public visibility consent when surfacing contact fields. | Returns deterministic explainable empty list if no candidates match. |
| **M5 Resource Transfer → M5 Requirement Fulfillment** | Internal service call on transfer `confirmed` status | Confirmation atomically creates `requirement_fulfillments` entry and recalculates `shortageQuantity`. | Guarded against exceeding `requiredQuantity`; rejects excess with `409 OVER_FULFILLMENT`. |
| **M5 Contributions → M3 Sandbox Donations** | Monetary requirement contributions optionally store `donationId` link | Prevents double-counting; `fulfilledQuantity` updates only on verified delivery/success. | Reconcilable via `requirement_fulfillments` ledger. |
| **All Modules → M1 Audit & Notifications** | `auditService.log()` & `notificationService.notify()` | Critical state changes pass Mongoose `session` to `auditService.log()`; non-critical notifications run post-commit. | Notification failure logs warning and never rolls back a succeeded business transaction. |

---

## 3. Contract Verification Checklist (Per Integration Merge)

- [ ] All collection names and field names match `docs/database/collection-design.md`.
- [ ] All monetary fields use integer minor units + `currency`.
- [ ] All endpoints use `/api/v1/` prefix and standard JSON envelope.
- [ ] Enum values import from `backend/src/constants/enums.ts` (zero ad-hoc string mismatches).
- [ ] Cross-role negative tests executed (e.g., Donor attempting NGO endpoint returns `403`).
- [ ] Postman collection updated with happy-path and error-path sample requests.
- [ ] Frontend `src/types/` matches exact backend response DTOs.
