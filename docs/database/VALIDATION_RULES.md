# SOCIALSYNC – Validation Rules & Transaction Consistency

## 1. Schema-Level Validation Guarantees
- All integer counts and monetary fields (`*Minor`) enforce **`Number.isSafeInteger`** (rejects floats & unsafe integers).
- `currency` enforces uppercase ISO 4217 regex (`/^[A-Z]{3}$/`).
- Email fields normalized lowercase & trimmed with format validation.
- Temporal guards: `campaigns.endDate > startDate`, `volunteerShifts.endTime > startTime`, `impactReports.reportingPeriodEnd >= start`, `attendance.checkOutTime >= checkInTime`.
- Conditional required fields:
  - `campaignExpenses.voidReason` required when `status === 'VOIDED'`.
  - `contributions.donationId` required when `contributionType === 'MONETARY_SANDBOX'`.
  - `consentRecords.withdrawnAt` required when `status === 'WITHDRAWN'`.
- Mutual exclusivity:
  - `requirementFulfillments` rejects setting both `contributionId` and `resourceTransferId`.
  - `resourceRequests` rejects `requestingNgoProfileId === ownerNgoProfileId`.
  - `resourceTransfers` rejects `sourceNgoProfileId === receivingNgoProfileId`.
- Sandbox enforcement: `donations.isSandbox` is `immutable: true` and strictly validates `=== true`.

## 2. Pure Calculation Helpers
- `backend/src/utils/requirementMath.ts` → `computeRequirementState()` enforces:
  - `onHandQuantity + fulfilledQuantity <= requiredQuantity`
  - `shortageQuantity = Math.max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))`
  - Deterministic status (`OPEN` / `PARTIALLY_FULFILLED` / `FULFILLED`; preserves terminal `EXPIRED`/`CANCELLED`).
- `backend/src/utils/money.ts` → `isPositiveMinorInt`, `isNonNegativeMinorInt`, `isValidCurrencyCode`.

## 3. 8-Point Fulfillment Pre-Check (Service Layer, Inside Transaction)
1. Source existence (`contributionId` / `resourceTransferId`).
2. Owning / receiving NGO matches `requirement.ngoProfileId`.
3. Requirement linkage matches `requirement._id`.
4. Eligible status (`DELIVERED`/`VERIFIED` contribution; `SUCCEEDED` donation if `MONETARY_SANDBOX`; `CONFIRMED` transfer).
5. Quantity bounds and normalized `unit` match.
6. No duplicate usage (backed by unique partial indexes).
7. Atomic guard `onHandQuantity + fulfilledQuantity + delta <= requiredQuantity`.
8. Recompute `shortageQuantity` & `status` (reopening `FULFILLED` only via increased requirement target, moderator dispute/rejection, or audited `onHandQuantity` reduction).

## 4. Transaction Retry Responsibilities (`backend/src/utils/transaction.ts`)
- **Single retry owner:** `session.withTransaction()` from the official MongoDB driver. **No duplicate outer retry loops.**
- **Callback retries (`TransientTransactionError`):** Driver re-invokes callback. Cooperative guard tracks `callbackAttempts` (`default: 3`) and `maxElapsedMs` (`default: 5000ms` checked **at callback entry**). Exceeding either throws unlabeled `TransactionGuardError` to stop retries.
- **Commit retries (`UnknownTransactionCommitResult`):** Driver retries **only `commitTransaction`**, NOT the callback body (`callbackAttempts` does not increment).
- **Important caveat:** `maxElapsedMs` is a **cooperative entry guard**, NOT a hard preemptive wall-clock timeout on an in-flight query or internal driver commit retry.
- **Callback purity:** Never dispatch emails, notifications, or external HTTP calls inside a transaction callback.
