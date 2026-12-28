# SOCIALSYNC – Indexing Strategy & Query Optimization

## 1. Unique & Partial Unique Indexes (Constraint Enforcement)

| Collection | Index Name | Key & Options | Guarantee |
|---|---|---|---|
| `users` | `uniq_users_email` | `{ email: 1 }`, `unique: true` | Prevents duplicate accounts |
| `ngoProfiles` | `uniq_ngoProfiles_adminUserId` | `{ adminUserId: 1 }`, `unique: true` | 1:1 NGO Admin → NGO Profile |
| `ngoProfiles` | `uniq_ngoProfiles_registrationNumber` | `{ registrationNumber: 1 }`, `unique: true` | Prevents duplicate NGOs |
| `campaigns` | `uniq_campaigns_slug` | `{ slug: 1 }`, `unique: true` | Unique public campaign slugs |
| `donations` | `uniq_donations_donor_idempotency` | `{ donorUserId: 1, idempotencyKey: 1 }`, `unique: true` | Idempotent sandbox donations |
| `donations` | `uniq_donations_sandboxRef` | `{ sandboxTransactionRef: 1 }`, `unique: true` | Unique receipt ref |
| `volunteerProfiles` | `uniq_volunteerProfiles_userId` | `{ userId: 1 }`, `unique: true` | 1:1 User → Volunteer Profile |
| `volunteerRegistrations` | `uniq_volunteerRegistrations_active_shift_volunteer` | `{ shiftId: 1, volunteerUserId: 1 }`, `unique: true`, `partialFilterExpression: { status: { $in: ['PENDING', 'APPROVED'] } }` | Prevents duplicate active registration while allowing re-apply after `CANCELLED`/`WITHDRAWN`/`REJECTED` |
| `attendance` | `uniq_attendance_registrationId` | `{ registrationId: 1 }`, `unique: true` | 1 attendance record per registration |
| `contributions` | `uniq_contributions_donationId` | `{ donationId: 1 }`, `unique: true`, `partialFilterExpression: { donationId: { $type: 'objectId' } }` | 1 sandbox donation can back at most 1 contribution |
| `resourceTransfers` | `uniq_resourceTransfers_requestId` | `{ resourceRequestId: 1 }`, `unique: true` | 1 transfer per approved request |
| `requirementFulfillments` | `uniq_requirementFulfillments_contributionId` | `{ contributionId: 1 }`, `unique: true`, `partialFilterExpression: { contributionId: { $type: 'objectId' } }` | Prevents double-counting a contribution |
| `requirementFulfillments` | `uniq_requirementFulfillments_resourceTransferId` | `{ resourceTransferId: 1 }`, `unique: true`, `partialFilterExpression: { resourceTransferId: { $type: 'objectId' } }` | Prevents double-counting a transfer |

### MongoDB 8.3 Partial Filter Verification Note
- Per official **MongoDB 8.0+ Partial Indexes** documentation, `$in` inside `partialFilterExpression` has been supported since MongoDB 5.0 (including 8.0 / 8.3).
- **Important:** Live index creation against local MongoDB 8.3 has **not** yet been executed (awaiting Phase 5 approval). Queries seeking planner coverage of this partial index must include a matching subset predicate on `status`.

## 2. Key Read-Path Compound & Search Indexes
- `users`: `{ role: 1, accountStatus: 1 }`
- `ngoProfiles`: `{ verificationStatus: 1, 'address.city': 1 }`
- `campaigns`: `{ status: 1, category: 1, endDate: 1 }`, `{ ngoProfileId: 1, status: 1 }`, text `{ title, summary }`
- `campaignUpdates`: `{ campaignId: 1, updateDate: -1 }`
- `campaignExpenses`: `{ campaignId: 1, status: 1, expenseDate: -1 }`, `{ ngoProfileId: 1, verificationStatus: 1 }`
- `impactReports`: `{ campaignId: 1, verificationStatus: 1, publishedAt: -1 }`
- `donations`: `{ campaignId: 1, status: 1, donationDate: -1 }`, `{ donorUserId: 1, donationDate: -1 }`
- `volunteerProfiles`: `{ skills: 1, 'preferredLocation.city': 1 }`, `{ isProfileComplete: 1 }`
- `volunteerOpportunities`: `{ status: 1, requiredSkills: 1, 'location.city': 1 }`, `{ ngoProfileId: 1, status: 1 }`
- `volunteerShifts`: `{ opportunityId: 1, startTime: 1 }`, `{ ngoProfileId: 1, status: 1, startTime: 1 }`
- `ngoRequirements`: `{ status: 1, urgency: 1, shortageQuantity: -1, requiredByDate: 1 }` (powers `/api/v1/shortages`)
- `resourceListings`: `{ status: 1, category: 1, 'location.city': 1, availableQuantity: -1 }`
- `resourceRequests`: `{ ownerNgoProfileId: 1, approvalStatus: 1 }`, `{ requestingNgoProfileId: 1, approvalStatus: 1 }`
- `notifications`: `{ recipientUserId: 1, isRead: 1, createdAt: -1 }`
- `consentRecords`: `{ userId: 1, consentType: 1, consentedAt: -1 }`
- `auditLogs`: `{ actorUserId: 1, timestamp: -1 }`, `{ entityType: 1, entityId: 1, timestamp: -1 }`, `{ action: 1, timestamp: -1 }`
