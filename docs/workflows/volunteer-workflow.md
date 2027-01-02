# SOCIALSYNC – Volunteer Registration, Capacity & Attendance Workflow

*(Canonical Mermaid source: [volunteer-workflow.mmd](../diagrams/volunteer-workflow.mmd))*

## 1. NGO Registration-Mode Configuration
Registration policy is configured by the NGO at the **opportunity level** (`VolunteerOpportunity.registrationMode`):
- **`INSTANT_CONFIRMATION`** *(default for new opportunities and runtime fallback for legacy documents missing `registrationMode`)*
- **`NGO_APPROVAL_REQUIRED`**

NGOs can set `registrationMode` when creating an opportunity (`POST /api/v1/ngos/:ngoId/opportunities`) and update it later (`PATCH /api/v1/ngos/:ngoId/opportunities/:opportunityId`). Changing the mode applies to **new registrations only**; existing `PENDING` or `APPROVED` registrations are never silently mutated.

## 2. NGO Verification Requirement
Before accepting any shift registration, the transaction checks the owning `NGOProfile`:
- Missing or soft-deleted (`isDeleted: true`) NGO → `404 NOT_FOUND`.
- Non-verified NGO (`PENDING`, `REJECTED`, or `SUSPENDED`) → `403 FORBIDDEN` (`NGO_NOT_VERIFIED`).
- Only `VERIFIED`, non-deleted NGOs can accept volunteer registrations.

## 3. Server-Controlled Registration Modes
Volunteers **cannot** submit `initialStatus` (or any extra field) in the registration body. `registerShiftSchema` uses `.strict()` so client-supplied `initialStatus` is rejected with `400 VALIDATION_ERROR`. The backend reads `opportunity.registrationMode ?? "INSTANT_CONFIRMATION"` inside the MongoDB transaction and assigns the initial status:

### Mode A — `INSTANT_CONFIRMATION`
1. Atomically checks `$expr: { $lt: ["$confirmedCount", "$maxCapacity"] }` and increments `VolunteerShift.confirmedCount` by `1` (otherwise aborts with `409 CONFLICT`).
2. Creates `VolunteerRegistration` with `status: "APPROVED"`, `approvedAt` set to current timestamp, and **`approvedBy` left unset** (distinguishing automatic confirmation from human NGO approval).
3. Volunteer is immediately eligible for attendance recording.

### Mode B — `NGO_APPROVAL_REQUIRED`
1. Does **not** increment `VolunteerShift.confirmedCount`.
2. Creates `VolunteerRegistration` with `status: "PENDING"`, leaving both `approvedAt` and `approvedBy` unset.
3. Attendance cannot be recorded while `status` is `PENDING` (`409 CONFLICT`).
4. When an authorized NGO member calls `PATCH /api/v1/ngos/:ngoId/registrations/:registrationId`:
   - `PENDING` → `APPROVED`: atomically checks `confirmedCount < maxCapacity`, increments `confirmedCount` by `1`, and sets both `approvedBy` (actor) and `approvedAt`. Fails with `409 CONFLICT` if the shift is full.
   - `PENDING` → `REJECTED`: leaves `confirmedCount` unchanged, sets `cancelledAt` and optional `cancelReason`. The volunteer may re-apply later because `REJECTED` is excluded from the active partial unique index.

## 4. Duplicate Protection & Capacity Accounting
1. **Duplicate Prevention:** Partial unique index `uniq_volunteerRegistrations_active_shift_volunteer` on `(shiftId, volunteerUserId)` where `status IN ["PENDING", "APPROVED"]`. Duplicate `PENDING` or `APPROVED` attempts trigger Mongo `11000`, rolling back any seat increment and returning `409 DUPLICATE_KEY`.
2. **Capacity Invariant:** `VolunteerShift.confirmedCount` counts **only** slot-consuming statuses (`APPROVED`, `COMPLETED`, `NO_SHOW`).
3. **Withdrawal Behaviour:** Volunteers may withdraw only their own `PENDING` or `APPROVED` registration via `POST /api/v1/volunteers/me/registrations/:registrationId/withdraw`:
   - Withdrawing `PENDING` sets `status: "WITHDRAWN"` and leaves `confirmedCount` unchanged.
   - Withdrawing `APPROVED` sets `status: "WITHDRAWN"` and atomically decrements `confirmedCount` by `1` (guarded by `confirmedCount >= 1`).
4. **Attendance Isolation:** Recording attendance (`POST /api/v1/ngos/:ngoId/registrations/:registrationId/attendance`) requires a slot-consuming status (`APPROVED`, `COMPLETED`, or `NO_SHOW`), updates `VolunteerProfile.totalVerifiedHours` for `PRESENT`/`LATE`, and **never** alters `VolunteerShift.confirmedCount`.

## 5. Terminal Registration States & Audit Trail
- **Terminal states:** `WITHDRAWN`, `REJECTED`, `CANCELLED`, `COMPLETED`, and `NO_SHOW`.
- Transitioning out of any terminal state via `PATCH /api/v1/ngos/:ngoId/registrations/:registrationId` is rejected with `409 CONFLICT` (`Cannot transition registration from terminal status <STATUS>`).
- Audit entries recorded:
  - `VOLUNTEER_REGISTERED` (metadata includes `{ shiftId, registrationMode, status }`)
  - `VOLUNTEER_REGISTRATION_WITHDRAWN`
  - `VOLUNTEER_REGISTRATION_<STATUS>`
  - `VOLUNTEER_ATTENDANCE_RECORDED`
- *(Note: Post-commit in-app `VOLUNTEER_SHIFT` notifications are active for registration confirmation/application, staff alerts, approval/rejection/cancellation/completion/no-show transitions, withdrawals, and attendance recording.)*

```mermaid
flowchart TD
    A["Volunteer browses OPEN opportunities & SCHEDULED shifts"] --> B["Clicks Register / Apply for Shift"]
    B --> C["POST /api/v1/opportunities/:opportunityId/shifts/:shiftId/register (empty body)"]
    C --> D{"Authenticated with REGISTRATION_CREATE_SELF & valid strict empty body?"}
    D -- "No (401 / 403 / 400 initialStatus rejected)" --> E["401 UNAUTHENTICATED / 403 INSUFFICIENT_PERMISSION / 400 VALIDATION_ERROR"]
    D -- Yes --> F["Start MongoDB Transaction"]
    F --> G{"Opportunity OPEN?"}
    G -- No --> G1["Abort -> 404 NOT_FOUND"]
    G -- Yes --> H{"Owning NGO not deleted & VERIFIED?"}
    H -- "Missing / deleted" --> H1["Abort -> 404 NOT_FOUND"]
    H -- "PENDING / REJECTED / SUSPENDED" --> H2["Abort -> 403 NGO_NOT_VERIFIED"]
    H -- Yes --> I{"Shift SCHEDULED for opportunity & NGO?"}
    I -- No --> I1["Abort -> 404 NOT_FOUND"]
    I -- Yes --> J["Server resolves registrationMode (missing legacy -> INSTANT_CONFIRMATION)"]
    J --> K{"registrationMode"}
    K -- "INSTANT_CONFIRMATION" --> L{"Atomic Shift Update: confirmedCount < maxCapacity?"}
    L -- No --> L1["Abort -> 409 CONFLICT"]
    L -- Yes --> M["Insert VolunteerRegistration (status: APPROVED, approvedAt set, approvedBy unset)"]
    K -- "NGO_APPROVAL_REQUIRED" --> N["Insert VolunteerRegistration (status: PENDING, confirmedCount unchanged, approvedAt/approvedBy unset)"]
    M --> O{"Partial unique index (PENDING/APPROVED)"}
    N --> O
    O -- "Duplicate 11000" --> P["Abort & rollback -> 409 DUPLICATE_KEY"]
    O -- OK --> Q["Commit + AuditLog VOLUNTEER_REGISTERED -> 201 Created"]
    N -. "Later NGO review: PATCH /api/v1/ngos/:ngoId/registrations/:registrationId" .-> R{"NGO approves PENDING?"}
    R -- "APPROVED" --> S{"Atomic Shift Update: confirmedCount < maxCapacity?"}
    S -- No --> S1["409 CONFLICT"]
    S -- Yes --> T["status: APPROVED, confirmedCount + 1, approvedBy & approvedAt set"]
    R -- "REJECTED" --> U["status: REJECTED, confirmedCount unchanged"]
    M --> V["Attendance eligible (APPROVED) / NGO records attendance (never alters confirmedCount)"]
    T --> V
    V --> W["Optional terminal status (COMPLETED / NO_SHOW) — no backward transitions"]
```
