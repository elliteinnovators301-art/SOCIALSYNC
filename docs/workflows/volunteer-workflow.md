# SOCIALSYNC – Volunteer Registration, Capacity & Attendance Workflow

*(Canonical Mermaid source: [volunteer-workflow.mmd](../diagrams/volunteer-workflow.mmd))*

## Key Consistency Guarantees
1. **Duplicate Prevention:** Unique partial index on `(shiftId, volunteerId)` where `status IN ['registered', 'waitlisted']`.
2. **Overbooking Prevention:** Atomic `findOneAndUpdate` checks `$expr: { $lt: ['$confirmedCount', '$capacity'] }` inside a MongoDB transaction before incrementing `confirmedCount`.
3. **Cancellation Safety:** Cancelling an active registration atomically sets `status: 'cancelled'` and decrements `confirmedCount` so capacity is freed immediately.
4. **Attendance Authorization:** Only the shift's owning `ngo_admin` may mark `present`, `absent`, `late`, or `excused` and log hours.

```mermaid
flowchart TD
    A["Volunteer browses open opportunities & shifts"] --> B["Clicks Register for Shift"]
    B --> C["POST /api/v1/volunteers/shifts/:shiftId/register"]
    C --> D{"Authenticated as volunteer?"}
    D -- No --> E["401 / 403 Error"]
    D -- Yes --> F["Start MongoDB Transaction"]
    F --> G{"Atomic Shift Update: confirmedCount < capacity?"}
    G -- No --> H["Abort -> 409 CAPACITY_EXCEEDED"]
    G -- Yes --> I["Insert VolunteerRegistration (status: registered)"]
    I --> J{"Unique Partial Index OK?"}
    J -- Duplicate 11000 --> K["Abort & Rollback confirmedCount -> 409 DUPLICATE_KEY"]
    J -- OK --> L["Commit + AuditLog + Notification -> 201 Created"]
    L --> M["Shift Day: NGO records attendance"]
    M --> N["Upsert Attendance + Update VolunteerProfile derived hours"]
```
