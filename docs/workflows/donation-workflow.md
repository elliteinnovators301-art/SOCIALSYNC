# SOCIALSYNC – Sandbox Donation Workflow

*(Canonical Mermaid source: [donation-workflow.mmd](../diagrams/donation-workflow.mmd))*

## Key Consistency Guarantees
1. **Sandbox Only:** `isSandbox: true` is always enforced server-side. No real money moves.
2. **Idempotency:** Every submission generates a unique `Idempotency-Key`. Replays return the original transaction (`200`) with zero duplicate totals.
3. **Atomic Outcome Handling:**
   - `simulateOutcome: 'success'` → `transactionStatus: 'succeeded'` + atomic `$inc` on `campaigns.totalRaisedMinor` & `donorCount`.
   - `simulateOutcome: 'failure'` → `transactionStatus: 'failed'` + **no change** to campaign totals.
4. **Anonymous Privacy:** When `isAnonymous: true`, donor name/email/ID are omitted from public and NGO campaign views while remaining visible in the donor's private history.
5. **Reversals:** Only authorized moderators record compensating `reversed` status with audit logs (never hard-deleted).

```mermaid
sequenceDiagram
    actor D as Donor
    participant UI as Next.js DonationForm
    participant API as Express DonationController/Service
    participant DB as MongoDB (Transaction)

    D->>UI: Enter amount, anonymous toggle, outcome (success/failure)
    UI->>API: POST /api/v1/donations + Idempotency-Key + CSRF
    API->>DB: Lookup (donorId, idempotencyKey)
    alt Existing transaction found
        DB-->>API: Existing Donation
        API-->>UI: 200 OK (idempotentReplay: true)
    else New transaction
        API->>DB: Verify campaign exists & status === 'active'
        alt Outcome === 'success'
            API->>DB: Insert Donation (succeeded) + $inc Campaign totals + AuditLog
            DB-->>API: Commit Transaction
            API-->>UI: 201 Created (receipt + updated progress)
        else Outcome === 'failure'
            API->>DB: Insert Donation (failed) + AuditLog (NO campaign update)
            DB-->>API: Commit Transaction
            API-->>UI: 201 Created (status: failed, totals unchanged)
        end
    end
```
