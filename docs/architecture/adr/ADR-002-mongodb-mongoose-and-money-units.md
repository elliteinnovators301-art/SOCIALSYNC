# ADR-002: MongoDB with Mongoose & Integer Minor Currency Units

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decision Makers:** Member 1 (Team Lead)

## Context
MongoDB is the mandatory primary database. Financial records (donations, campaign goals, expenses, impact totals) suffer from floating-point rounding bugs if stored as `Number` floats (e.g., `0.1 + 0.2 !== 0.3`). Additionally, MongoDB does not enforce SQL-style foreign keys natively.

## Decision
1. Use **Mongoose ODM** with explicit TypeScript interfaces, strict validation, explicit `collection` names (`snake_case`), and `timestamps: true`.
2. Store **all monetary values as integer minor units** (e.g., `amountMinor: 50000` for ₹500.00) paired with explicit ISO 4217 `currency` (`'INR'`, `'USD'`, etc.).
3. Enforce referential integrity in the Express **service layer** and use soft-deletion/archival on entities with historical records.

## Consequences
- **Positive:** Exact financial arithmetic, multi-currency readiness, clean auditability.
- **Negative:** Frontend/backend must consistently convert display amounts to/from minor units via shared helpers (`money.ts` / `currency.ts`).
