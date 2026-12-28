# SOCIALSYNC – Indexing, Concurrency & Data Consistency Guide

**Document Version:** 1.0.0  
**Owner:** Member 1 – Database Architect

---

## 1. Unique & Partial Constraint Indexes

| Collection | Index Definition | Constraint Purpose |
|---|---|---|
| `users` | `{ email: 1 }`, `unique: true` | Prevent duplicate accounts (emails normalized lowercase). |
| `ngo_profiles` | `{ adminUserId: 1 }`, `unique: true` | Enforce 1:1 primary NGO Admin → NGOProfile. |
| `ngo_profiles` | `{ registrationNumber: 1 }`, `unique: true` | Prevent duplicate NGO registrations. |
| `volunteer_profiles` | `{ userId: 1 }`, `unique: true` | Enforce 1:1 Volunteer User → VolunteerProfile. |
| `campaigns` | `{ slug: 1 }`, `unique: true` | Clean unique campaign URLs. |
| `donations` | `{ donorId: 1, idempotencyKey: 1 }`, `unique: true` | **Duplicate donation prevention.** |
| `donations` | `{ receiptNumber: 1 }`, `unique: true` | Unique sandbox receipt ID. |
| `volunteer_registrations` | `{ shiftId: 1, volunteerId: 1 }`, `unique: true`, `partialFilterExpression: { status: { $in: ['registered', 'waitlisted'] } }` | **Prevents duplicate active registrations while allowing re-registration after cancellation.** |
| `attendance` | `{ registrationId: 1 }`, `unique: true` | One attendance record per registration. |
| `resource_transfers` | `{ resourceRequestId: 1 }`, `unique: true` | One transfer per accepted resource request. |

---

## 2. Concurrency Control Patterns

### 2.1 Volunteer Shift Registration (Prevents Overbooking)
Executed inside a MongoDB transaction (or strict atomic sequence):
```typescript
const shift = await VolunteerShift.findOneAndUpdate(
  {
    _id: shiftId,
    status: 'scheduled',
    $expr: { $lt: ['$confirmedCount', '$capacity'] },
  },
  { $inc: { confirmedCount: 1 } },
  { new: true, session }
);
if (!shift) throw new ConflictError('CAPACITY_EXCEEDED', 'Shift is full or closed.');
```
Then insert `VolunteerRegistration` with `{ shiftId, volunteerId, status: 'registered' }`. If unique partial index throws `11000`, transaction aborts and `confirmedCount` rolls back automatically!

### 2.2 Sandbox Donation Processing (Prevents Double-Counting)
Inside a MongoDB transaction:
1. Check existing donation by `{ donorId, idempotencyKey }`. If found, return existing record immediately (idempotent replay).
2. Verify campaign exists and `status === 'active'`, `currency === dto.currency`.
3. Insert `Donation` with `isSandbox: true`, `transactionStatus: simulateOutcome === 'success' ? 'succeeded' : 'failed'`.
4. **Only if `succeeded`:**
   ```typescript
   await Campaign.updateOne(
     { _id: campaignId, status: 'active' },
     { $inc: { totalRaisedMinor: amountMinor, donorCount: 1 } },
     { session }
   );
   ```
5. Write `audit_logs` entry using the same `session`. Commit.

### 2.3 Surplus Resource Request Acceptance (Prevents Over-Allocation)
Inside a MongoDB transaction:
```typescript
const listing = await ResourceListing.findOneAndUpdate(
  {
    _id: request.resourceListingId,
    ownerNgoProfileId: actorNgoId,
    availableQuantity: { $gte: request.requestedQuantity },
    status: { $in: ['available', 'partially_allocated'] },
  },
  [
    {
      $set: {
        allocatedQuantity: { $add: ['$allocatedQuantity', request.requestedQuantity] },
        availableQuantity: { $subtract: ['$availableQuantity', request.requestedQuantity] },
      },
    },
  ],
  { new: true, session }
);
if (!listing) throw new ConflictError('INSUFFICIENT_QUANTITY', 'Requested quantity unavailable.');
```
Update `listing.status` (`allocated` if `availableQuantity === 0`, else `partially_allocated`), mark `request.status = 'accepted'`, and create `ResourceTransfer` (`status: 'scheduled'`).

### 2.4 Requirement Fulfillment Verification (Prevents Over-Fulfillment & Negative Shortages)
Inside a MongoDB transaction:
```typescript
const reqDoc = await NGORequirement.findOneAndUpdate(
  {
    _id: requirementId,
    status: { $in: ['open', 'partially_fulfilled'] },
    $expr: { $lte: [{ $add: ['$fulfilledQuantity', delta] }, '$requiredQuantity'] },
  },
  { $inc: { fulfilledQuantity: delta, remainingQuantity: -delta, shortageQuantity: -delta } },
  { new: true, session }
);
if (!reqDoc) throw new ConflictError('OVER_FULFILLMENT', 'Quantity exceeds remaining requirement.');
```
Recompute `status` (`fulfilled` when `shortageQuantity === 0`, else `partially_fulfilled`) and `shortageSeverity` (`none` when fulfilled), then append immutable `RequirementFulfillment` history record.

---

## 3. Financial Reconciliation Formula

| Metric | Source of Truth (Aggregation) | Cached Field |
|---|---|---|
| Funds Received | `SUM(donations.amountMinor)` where `campaignId = X AND transactionStatus = 'succeeded'` | `campaigns.totalRaisedMinor` |
| Funds Spent | `SUM(campaign_expenses.amountMinor)` where `campaignId = X AND status = 'active'` | `campaigns.totalSpentMinor` |
| Remaining Funds | `fundsReceivedMinor - fundsSpentMinor` | Computed dynamically in DTO |

Reconciliation rule: **Never** mix donations and expenses into one collection. Run a verification aggregation check in tests and transparency reporting endpoints.

---

## 4. Dynamic Shortage Severity Formula

```text
shortageQuantity = max(0, requiredQuantity - fulfilledQuantity)
if shortageQuantity === 0 -> status = 'fulfilled', severity = 'none'
else:
  shortageRatio = shortageQuantity / requiredQuantity
  daysToDeadline = ceil((deadline - now) / 86400000)

  if (priority === 'critical' && shortageQuantity > 0) OR (daysToDeadline <= 3 && shortageRatio >= 0.30) -> 'critical'
  else if (daysToDeadline <= 7 && shortageRatio >= 0.40) OR (priority === 'high' && shortageRatio >= 0.50) -> 'high'
  else if shortageRatio >= 0.25 -> 'medium'
  else -> 'low'
```
Active shortage API (`GET /api/v1/shortages`) filters strictly on:
`status: { $in: ['open', 'partially_fulfilled'] }, shortageQuantity: { $gt: 0 }`.
