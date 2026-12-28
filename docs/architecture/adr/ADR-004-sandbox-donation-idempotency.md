# ADR-004: Sandbox-Only Donations with Idempotency Keys

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decision Makers:** Member 1 & Member 3

## Context
SOCIALSYNC requires complete donation workflow modeling (success, failure, anonymous giving, history, accurate campaign totals) without transferring real money or integrating regulated payment gateways. Double-clicks or retried network requests can otherwise double-count simulated donations.

## Decision
1. Implement **sandbox simulation only** (`isSandbox: true` hard-enforced server-side; `simulateOutcome: 'success' | 'failure'`).
2. Support/require an **Idempotency-Key** enforced by a unique index on `(donorId, idempotencyKey)` in `donations`.
3. Update `campaigns.totalRaisedMinor` and `campaigns.donorCount` **only** when `transactionStatus === 'succeeded'` inside a MongoDB transaction.
4. Never delete donation documents; corrections use compensating `reversed` records with audit logs.

## Consequences
- **Positive:** Zero financial compliance risk, duplicate-safe simulation, realistic architecture easily adaptable to a real payment gateway later.
- **Negative:** UI must prominently disclose that donations are simulated.
