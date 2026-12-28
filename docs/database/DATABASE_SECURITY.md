# SOCIALSYNC – Database Security Architecture

## 1. Credential & Projection Protection
- Secrets live solely in gitignored `.env` files (never committed, never logged).
- `users.passwordHash`, `users.refreshSessions`, `users.passwordResetTokenHash`, and `users.passwordResetExpiresAt` use `select: false`.
- `ngoProfiles.verificationDocuments` and `campaignExpenses.receiptUrl` use `select: false` (served exclusively to owning `NGO_ADMIN` and `MODERATOR`).
- `donations` hides donor identity whenever `isAnonymous === true` on public and NGO campaign feeds.

## 2. Role & Multi-NGO Tenant Isolation
- Every protected query/update on NGO-owned private data scopes explicitly by `ngoProfileId: req.user.ngoProfileId` (derived from server-side DB lookup, **never** from `req.body`).
- `MODERATOR` holds governance permissions only (verify NGOs, approve/reject campaigns, suspend accounts, reverse erroneous sandbox donations, dispute fulfillments, read `auditLogs`).
- `auditLogs` is append-only and readable strictly by `MODERATOR`.

## 3. Injection, Financial & Network Safety
- Validate all inputs with Zod before database access; reject Mongo operator keys (`$` / `.`).
- Validate `ObjectId` format before querying.
- Never store bank credentials, card numbers, CVVs, or live payment tokens (`isSandbox: true` immutable).
- **Never expose local MongoDB (`127.0.0.1:27017`) publicly.** Keep `bindIp: 127.0.0.1`, never set `0.0.0.0`, and never port-forward `27017`.
