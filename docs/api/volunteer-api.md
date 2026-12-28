# SOCIALSYNC – Volunteer Management API

**Owner:** Member 4  
**Collections:** `volunteer_profiles`, `volunteer_opportunities`, `volunteer_shifts`, `volunteer_registrations`, `attendance`, `audit_logs`

---

## 1. Volunteer Profile Endpoints

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/volunteers/profile` | `volunteer` | Create/upsert authenticated volunteer's profile (skills, experience, availability, interests, location, consent flag). |
| `GET` | `/api/v1/volunteers/profile` | `volunteer` | Retrieve own volunteer profile + verified hours summary. |
| `PUT` | `/api/v1/volunteers/profile` | `volunteer` | Update own volunteer profile (skills normalized lowercase). |
| `GET` | `/api/v1/volunteers/history` | `volunteer` | Paginated participation history (upcoming/past shifts + attendance + hours logged). |

## 2. Volunteer Opportunity Endpoints

### `GET /api/v1/volunteers/opportunities`
- **Purpose:** Browse open volunteer opportunities with embedded/summary shift slot availability.
- **Auth / Role:** Public / All (`ngo_admin` can pass `?mine=true` for own opportunities of any status).
- **Query Params:** `page`, `limit`, `skill`, `city`, `isRemote`, `priority`, `campaignId`, `search`.
- **Response (`200`):** Paginated list of opportunities.

### `POST /api/v1/volunteers/opportunities`
- **Purpose:** Create a new volunteer opportunity.
- **Auth / Role:** `ngo_admin` (`requireVerifiedNgo`).
- **Body:** `{ title, description, campaignId?, requiredSkills[], preferredSkills[]?, location, priority }`
- **Response (`201`):** Created opportunity.

### `GET /api/v1/volunteers/opportunities/:id`
- **Purpose:** Retrieve opportunity details and all associated shifts (with `remainingSlots = capacity - confirmedCount`).
- **Auth / Role:** Public (for `open` opportunities) / Owner / Moderator.

### `PUT /api/v1/volunteers/opportunities/:id`
- **Purpose:** Edit own opportunity.
- **Auth / Role:** `ngo_admin` (owner).

## 3. Shift Management & Atomic Registration Endpoints

### `POST /api/v1/volunteers/opportunities/:opportunityId/shifts`
- **Purpose:** Create a volunteer shift with positive integer `capacity`.
- **Auth / Role:** `ngo_admin` (owner).
- **Body:** `{ title, shiftDate, startTime: "09:00", endTime: "13:00", capacity: 15 }`
- **Response (`201`):** Created shift (`confirmedCount: 0`).

### `PUT /api/v1/volunteers/shifts/:shiftId`
- **Purpose:** Update shift details. Rejects reducing `capacity` below `confirmedCount` (`409 CAPACITY_EXCEEDED`).
- **Auth / Role:** `ngo_admin` (owner).

### `POST /api/v1/volunteers/shifts/:shiftId/register`
- **Purpose:** Register the authenticated volunteer for a shift (**overbooking-safe & duplicate-safe**).
- **Auth / Role:** `volunteer` (CSRF required).
- **Business Logic:** MongoDB transaction executes atomic conditional increment on `volunteer_shifts` (`confirmedCount < capacity`) and inserts `volunteer_registrations` protected by unique partial index.
- **Response (`201`):** Registration confirmation + updated shift slots.
- **Errors:** `401`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CAPACITY_EXCEEDED`, `409 DUPLICATE_KEY` (already registered).

### `DELETE /api/v1/volunteers/shifts/:shiftId/register`
- **Purpose:** Cancel volunteer's active shift registration and free capacity atomically.
- **Auth / Role:** `volunteer` (owner).
- **Body (optional):** `{ "cancelReason": "Schedule conflict" }`
- **Response (`200`):** Updated registration (`status: 'cancelled'`).
- **Errors:** `404 NOT_FOUND`, `409 INVALID_STATUS_TRANSITION` (shift already completed/started).

### `GET /api/v1/volunteers/shifts/:shiftId/registrations`
- **Purpose:** View registered volunteers for a shift (includes attendance status if recorded).
- **Auth / Role:** `ngo_admin` (owner) or `moderator`.

## 4. Attendance Endpoints

### `POST /api/v1/volunteers/shifts/:shiftId/attendance`
- **Purpose:** Record/update attendance for a registered volunteer on an owned shift.
- **Auth / Role:** `ngo_admin` (owner).
- **Body:** `{ "registrationId": "...", "status": "present", "hoursLogged": 4, "notes": "Completed morning shift" }`
- **Validation:** `status` in `['present','absent','late','excused']`; `0 <= hoursLogged <= 24`; updates volunteer's derived `totalVerifiedHours` & `completedShiftsCount` atomically.
- **Response (`200` / `201`):** Attendance record.
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 NOT_FOUND`.
