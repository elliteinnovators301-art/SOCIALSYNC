# ADR-006: Atomic Conditional Updates & Replica-Set Transactions

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decision Makers:** Member 1, Member 3, Member 4 & Member 5

## Context
Naive read-modify-write patterns in MongoDB allow race conditions across three critical domains:
1. Simultaneous volunteer registrations exceeding shift capacity.
2. Simultaneous resource requests over-allocating surplus inventory.
3. Simultaneous donation processing / requirement fulfillments causing inconsistent derived totals.

## Decision
1. Use **atomic conditional updates** (`findOneAndUpdate` with strict precondition filters such as `confirmedCount: { $lt: capacity }`, `availableQuantity: { $gte: qty }`, `fulfilledQuantity: { $lte: maxAllowed }`).
2. Use **unique partial indexes** to guarantee uniqueness constraints (e.g., active shift registration per `(shiftId, volunteerId)`, donation `(donorId, idempotencyKey)`).
3. Use **MongoDB multi-document transactions** (requiring replica set / Atlas) for operations spanning multiple collections (donation + campaign total + audit log; resource acceptance + transfer; fulfillment + requirement totals).

## Consequences
- **Positive:** Strong consistency guarantees without sacrificing MongoDB scalability.
- **Negative:** Developers must run MongoDB Atlas M0 or a local replica set (`--replSet rs0`) to execute transaction code paths locally.
