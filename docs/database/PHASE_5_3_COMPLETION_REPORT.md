# SOCIALSYNC – Phase 5.3 Database Recovery & Schema Hardening Completion Report

**Date:** 2026-12-27  
**Status:** **COMPLETE — READY FOR PHASE 4**  
**Database:** `socialsync_db` on MongoDB Community Server `8.3.2` (`rs0`, `PRIMARY`)  
**ODM:** Mongoose `9.13.6`

---

## 1. Stage 1 — Database Safety (H-01) & Index Recovery

### H-01 Fix
- Updated `backend/src/scripts/initializeDatabase.ts` to explicitly pass `{ autoCreate: false, autoIndex: false }` when connecting, while retaining the intentional `ModelRef.createIndexes()` loop.

### Before / After Database Integrity Counts
| Metric | Pre-Recovery (After Phase 5.2) | Post-Recovery (Run 1 & Run 2) |
|---|---|---|
| **Collections** | `21 / 21` | `21 / 21` |
| **Total Documents** | `0` | `0` |
| **Secondary Indexes** | **`8 / 59`** (`51` missing) | **`59 / 59`** (`0` missing) |
| **Total Indexes (incl. `_id_`)** | `29 / 80` | **`80 / 80`** |
| **Index Name Mismatches** | `51` | **`0`** |
| **Replica Set `rs0`** | `PRIMARY`, `isWritablePrimary: true` | `PRIMARY`, `isWritablePrimary: true` |

*(Note: The campaigns text index `txt_campaigns_title_summary` compiles internally in MongoDB to `{ _fts: "text", _ftsx: 1 }`, which is expected native MongoDB behavior — all 59 secondary index names, unique/sparse flags, and partial filter expressions match.)*

### Idempotency Evidence
- **Run 1 (`RUN1_EXIT=0`):** `21 models processed | 0 created | 21 already existed` — restored all 51 missing secondary indexes cleanly with zero conflicts.
- **Run 2 (`RUN2_EXIT=0`):** `21 models processed | 0 created | 21 already existed` — zero duplicate indexes, zero documents inserted.

---

## 2. Stage 2 — Approved Schema Hardening Details

### H-02 — Derived Quantity Consistency Validation
- **`backend/src/models/NGORequirement.ts`:** Added validator on `shortageQuantity` enforcing `value === Math.max(0, requiredQuantity - ((onHandQuantity ?? 0) + (fulfilledQuantity ?? 0)))` on document validation/save.
- **`backend/src/models/ResourceListing.ts`:** Added validator on `availableQuantity` enforcing `value === Math.max(0, totalQuantity - (allocatedQuantity ?? 0))` on document validation/save.
- **Query-update note:** Validators safely skip cross-field comparison when sibling fields are absent (i.e., query-update context); Phase 4 services MUST continue using atomic aggregation-pipeline updates for concurrent mutations.

### H-03 — URL & Upload Path Allow-List Validation
- **New utility:** `backend/src/utils/urlValidator.ts` (`isSafeUrlOrUploadPath`, `SAFE_URL_OR_PATH_VALIDATOR`, `SAFE_URL_ARRAY_VALIDATOR`).
  - **Allows:** valid `https://` and `http://` URLs (parsed via `URL`) and safe relative `/uploads/<segment>` paths (rejects `..` traversal, backslashes `\`, control characters, protocol-relative `//`, `javascript:`, `data:`, `vbscript:`, `file:`, and arbitrary paths like `/private/...`).
- **Applied to:**
  - `User.ts` (`avatarUrl`)
  - `NGOProfile.ts` (`websiteUrl`, `logoUrl`, `verificationDocuments[].fileUrl`)
  - `Campaign.ts` (`images[].url`)
  - `CampaignUpdate.ts` (`mediaUrls[]`)
  - `CampaignExpense.ts` (`receiptUrl`)
  - `ImpactReport.ts` (`supportingEvidenceUrls[]`)
  - `RequirementFulfillment.ts` (`evidenceUrls[]`)

### M-01 — Donation Reversal Conditional Validation
- **`backend/src/models/Donation.ts`:** Added conditional `required` functions requiring `reversalReason`, `reversedBy`, and `reversedAt` **only** when `status === "REVERSED"`. Ordinary `PENDING`, `SUCCEEDED`, and `FAILED` donations remain unaffected.

### M-02 — Volunteer Availability Time Validation
- **`backend/src/models/VolunteerProfile.ts`:** Inspected existing `HH:mm` string representation (not `Date`). Added `endTime` validator parsing `HH:mm` into total minutes and requiring `endMin > startMin`.

### M-03 — `AuditLog` & `ConsentRecord` Immutability Safeguards
- **`backend/src/models/AuditLog.ts` & `backend/src/models/ConsentRecord.ts`:** Added `pre` middleware hooks blocking `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and `save()` when `!this.isNew`.
- **Preserved legitimate workflows:** Creating new audit records and inserting new `ConsentRecord` entries (including `status: 'WITHDRAWN'`) continue to work normally.

*No index definitions were altered by Stage 2 hardening.*

---

## 3. Files Created / Modified
- **Created:**
  - `backend/src/utils/urlValidator.ts`
  - `backend/tests/unit/hardening.test.ts` (11 new tests)
  - `docs/database/PHASE_5_3_COMPLETION_REPORT.md`
- **Modified:**
  - `backend/src/scripts/initializeDatabase.ts` (H-01)
  - `backend/src/models/User.ts` (H-03)
  - `backend/src/models/NGOProfile.ts` (H-03)
  - `backend/src/models/Campaign.ts` (H-03)
  - `backend/src/models/CampaignUpdate.ts` (H-03)
  - `backend/src/models/CampaignExpense.ts` (H-03)
  - `backend/src/models/ImpactReport.ts` (H-03)
  - `backend/src/models/RequirementFulfillment.ts` (H-03)
  - `backend/src/models/NGORequirement.ts` (H-02)
  - `backend/src/models/ResourceListing.ts` (H-02)
  - `backend/src/models/Donation.ts` (M-01)
  - `backend/src/models/VolunteerProfile.ts` (M-02)
  - `backend/src/models/AuditLog.ts` (M-03)
  - `backend/src/models/ConsentRecord.ts` (M-03)
  - `docs/database/SCHEMA_AUDIT_REPORT.md` (status updated)

---

## 4. Verification & Test Results
| Verification | Result |
|---|---|
| `npm.cmd --prefix backend run typecheck` | **PASS** (`exit 0`, 0 errors) |
| `npm.cmd --prefix backend run build` | **PASS** (`exit 0`, compiled to `backend/dist/`) |
| `npm.cmd --prefix backend test` | **PASS** (`exit 0`, **4/4 test files, 35/35 tests passed**) |
| Live DB Collections & Docs | `21/21` collections, **`0`** documents |
| Live DB Indexes | **`59/59`** secondary indexes, **`80/80`** total incl. `_id_`, **`0`** name mismatches |
| Replica Set Health | `rs0`, `stateStr: "PRIMARY"`, `isWritablePrimary: true` |
| Live Transaction Check (`__socialsync_tx_verify_p53`) | **`committed: 2`, `aborted: 0`, `TMP_CLEANUP: OK`** |
| Secrets / `.env` / `mongod.cfg` | **Untouched** |

### New Unit Test Coverage (`hardening.test.ts` — 11 tests)
1. H-02: `ngoRequirements.shortageQuantity` valid & invalid cases.
2. H-02: `resourceListings.availableQuantity` valid & invalid cases.
3. H-03: `https://`, `http://`, and `/uploads/` acceptance.
4. H-03: `javascript:`, `data:`, `file:`, `//evil`, traversal, backslash, and unexpected path rejection.
5. H-03: URL/path enforcement across all 7 affected Mongoose models.
6. M-01: Ordinary `SUCCEEDED` donations pass without reversal fields.
7. M-01: `REVERSED` donations require `reversalReason`, `reversedBy`, `reversedAt`.
8. M-02: Volunteer `availability` accepts `endTime > startTime`, rejects equal/earlier.
9. M-03: Mutation-blocking `pre` hooks registered on `AuditLog` and `ConsentRecord`.
10. M-03: Creating/validating new `AuditLog` and `ConsentRecord` docs remains allowed.
11. H-01: `initializeDatabase.ts` explicitly sets `autoCreate: false`, `autoIndex: false`, calls `createIndexes()`, and contains no drop calls.

---

## 5. Remaining Limitations & Compatibility Notes
1. **No native MongoDB `$jsonSchema` validators:** Database validation remains enforced at the Mongoose ODM + Express service layers.
2. **Pre-existing `receiptUrl` convention note:** Older example docs in `docs/database/collection-design.md` used `/private/receipts/...`; **H-03** strictly enforces `https://`, `http://`, or `/uploads/...`. Store private receipts under `/uploads/receipts/...` (access-gated via authenticated Express download route, never served publicly via static middleware) or use signed `https://` object-storage URLs in Phase 4.
3. **Immutability bypass caveat:** Mongoose middleware blocks application-level updates/deletes via Mongoose, not raw native driver or MongoDB Compass commands. Pair with least-privilege DB users in staging/production.
4. **ESLint** is still not installed; `backend/src/lib/api.ts` (frontend fetch snippet) remains untouched.
5. **Migration impact:** Zero existing documents exist (`0` docs in all 21 collections), so no data migration is required.

---

## 6. Final Readiness Verdict
**YES — SOCIALSYNC's database foundation is recovered, hardened, verified, and READY to begin Phase 4 REST API development.**
