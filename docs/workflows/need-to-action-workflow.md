# SOCIALSYNC – Need-to-Action Intelligence System Workflow

*(Canonical Mermaid source: [need-to-action-workflow.mmd](../diagrams/need-to-action-workflow.mmd))*

## Integrated Flow Across All 5 Innovation Modules (A–E)
1. **NGO Publishes Requirement:** Initialized with `shortageQuantity = requiredQuantity` and computed `shortageSeverity`.
2. **Module D – Dynamic Shortage Detection:** Active shortage feed (`GET /api/v1/shortages`) surfaces incomplete requirements ordered by severity and deadline.
3. **Three Parallel Action Paths:**
   - **Module A (Donor Contribution):** Donor pledges in-kind or sandbox monetary units toward the requirement.
   - **Module B (Volunteer Skill Matching):** Deterministic rule-based engine scores volunteer compatibility (0–100) with explainable `scoreBreakdown`.
   - **Module C (Resource Redistribution):** Another verified NGO offers surplus inventory; requesting NGO submits request; owning NGO accepts with atomic quantity reservation; transfer moves `scheduled -> in_transit -> delivered -> confirmed`.
4. **Module E – Requirement Fulfillment Verification:** Verified contributions/transfers/updates record append-only `requirement_fulfillments` rows, atomically updating `fulfilledQuantity`, `remainingQuantity`, and `shortageQuantity` (never negative, never exceeding `requiredQuantity`). When `shortageQuantity === 0`, status flips to `fulfilled` and the item exits the active shortage feed.

```mermaid
flowchart TD
    REQ["NGO publishes NGORequirement"] --> CALC["Module D: Shortage Calculator (shortage = required - fulfilled)"]
    CALC --> FEED["GET /api/v1/shortages (Active Urgent Needs)"]

    FEED --> MODA["Module A: Donor Contribution (in-kind / sandbox monetary)"]
    FEED --> MODB["Module B: Rule-Based Volunteer Matching (0-100 explainable score)"]
    FEED --> MODC["Module C: Resource Redistribution (Surplus -> Request -> Atomic Reserve -> Transfer)"]

    MODA --> VERIFY["Module E: Fulfillment Verification (evidence + bounds check)"]
    MODC -->|"Transfer confirmed"| VERIFY

    VERIFY --> TX["Atomic Update: fulfilled += delta, shortage -= delta"]
    TX --> CHECK{"shortageQuantity === 0?"}
    CHECK -- No --> PART["status = partially_fulfilled (recompute severity)"]
    CHECK -- Yes --> DONE["status = fulfilled, severity = none (removed from active shortages)"]
    PART --> FEED
```
