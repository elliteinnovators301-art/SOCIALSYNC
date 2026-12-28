# SOCIALSYNC – Team Database Guidelines (5 Members)

## 1. Local vs. Shared Team Connectivity
- **`127.0.0.1:27017` is strictly local to one developer's computer.** Teammates cannot reach it.
- **Day-to-Day Development:** Each member runs an independent local MongoDB 8.3 replica set (`rs0`) with `socialsync_db`, initialized via `backend/src/scripts/initializeDatabase.ts`.
- **Shared Integration / Demo:** Use one **MongoDB Atlas M0** cluster (TLS, auth, replica set enabled, IP allow-list) configured solely in each member's gitignored `.env`.

## 2. Collection Ownership Summary
| Member | Owned Collections |
|---|---|
| **Member 1 (Lead)** | `users`, `ngoProfiles`, `notifications`, `consentRecords`, `auditLogs` |
| **Member 2** | `campaigns`, `campaignUpdates`, `campaignExpenses`, `impactReports` |
| **Member 3** | `donations` *(calls M2 `campaignService` for atomic totals)* |
| **Member 4** | `volunteerProfiles`, `volunteerOpportunities`, `volunteerShifts`, `volunteerRegistrations`, `attendance` |
| **Member 5** | `ngoRequirements`, `contributions`, `resourceListings`, `resourceRequests`, `resourceTransfers`, `requirementFulfillments` |

## 3. Collaboration Rules
1. Import all collection names and enums from `backend/src/constants/enums.ts` — no ad-hoc strings.
2. Import models from `backend/src/models` (`ALL_MODELS` or named exports).
3. Never write directly to another member's collection; call their exported service helper (passing Mongoose `session` when inside `runInTransaction`).
4. Any schema or index change requires PR review by **the owning member AND Member 1** plus updated docs in the same PR.
5. Never commit `.env` files, real secrets, or hardcoded production sample data.
