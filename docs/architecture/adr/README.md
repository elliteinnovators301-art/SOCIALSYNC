# Architecture Decision Records (ADRs)

This folder documents major technical decisions for **SOCIALSYNC** using lightweight ADR format (*Context → Decision → Consequences*).

| ADR | Title | Status | Date |
|---|---|---|---|
| [ADR-001](./ADR-001-modular-monolith-architecture.md) | Separate Next.js & Express Modular Monolith | Accepted | 2026-12-27 |
| [ADR-002](./ADR-002-mongodb-mongoose-and-money-units.md) | MongoDB with Mongoose & Integer Minor Currency Units | Accepted | 2026-12-27 |
| [ADR-003](./ADR-003-jwt-httponly-cookies-and-csrf.md) | JWT in HttpOnly Cookies with Hashed Refresh Rotation & CSRF | Accepted | 2026-12-27 |
| [ADR-004](./ADR-004-sandbox-donation-idempotency.md) | Sandbox-Only Donations with Idempotency Keys | Accepted | 2026-12-27 |
| [ADR-005](./ADR-005-rule-based-matching-engine.md) | Explainable Rule-Based Matching Engine (No ML in v1) | Accepted | 2026-12-27 |
| [ADR-006](./ADR-006-atomic-updates-and-transactions.md) | Atomic Conditional Updates & Replica-Set Transactions | Accepted | 2026-12-27 |

## Creating a New ADR
Any major architectural change (new framework, database change, external auth/payment service, microservices split) requires a new numbered ADR reviewed by **Member 1** and approved by the team before implementation.
