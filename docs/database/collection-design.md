# SOCIALSYNC – Complete Collection & Schema Design (21 Collections)

**Document Version:** 1.0.0  
**Owner:** Member 1 – Database Architect

Every collection uses Mongoose `{ timestamps: true }` (`createdAt`, `updatedAt` as UTC `Date`), explicit `collection` names, and `_id: ObjectId`.

---

## 1. Users (`users`)
**Purpose:** Core authentication, role, account status, and session revocation records for all four user roles.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `fullName` | `String` | Yes | — | trim, min 2, max 120 | — |
| `email` | `String` | Yes | — | lowercase, trim, valid email, **unique** | — |
| `passwordHash` | `String` | Yes | — | `select: false`, bcrypt hash (cost 12) | — |
| `role` | `String` | Yes | — | enum: `ngo_admin`, `donor`, `volunteer`, `moderator` | — |
| `accountStatus` | `String` | Yes | `'active'` | enum: `active`, `pending_verification`, `suspended`, `deactivated` | — |
| `phone` | `String` | No | `null` | E.164 or normalized digits | — |
| `avatarUrl` | `String` | No | `null` | validated URL/path | — |
| `location` | `{ city, state, country }` | No | `{}` | strings, max 80 each | — |
| `ngoProfileId` | `ObjectId` | No | `null` | set only when `role === 'ngo_admin'` | `ngo_profiles` |
| `volunteerProfileId` | `ObjectId` | No | `null` | set only when `role === 'volunteer'` | `volunteer_profiles` |
| `tokenVersion` | `Number` | Yes | `0` | integer `>= 0` (bump to revoke active JWTs) | — |
| `refreshSessions` | `[{ tokenHash, expiresAt, createdAt, userAgent }]` | No | `[]` | `select: false`, max 5 entries | — |
| `passwordResetTokenHash` | `String` | No | `null` | `select: false` (SHA-256 hex) | — |
| `passwordResetExpiresAt` | `Date` | No | `null` | `select: false` | — |
| `lastLoginAt` | `Date` | No | `null` | — | — |
| `isDeleted` | `Boolean` | Yes | `false` | soft-delete flag | — |

**Indexes:** `{ email: 1 }` (unique), `{ role: 1, accountStatus: 1 }`, `{ ngoProfileId: 1 }` (sparse).

```json
{
  "_id": "676d1a001122334455667701",
  "fullName": "Asha Nair",
  "email": "asha@hopebridge.org",
  "role": "ngo_admin",
  "accountStatus": "active",
  "phone": "+919876543210",
  "location": { "city": "Kochi", "state": "Kerala", "country": "India" },
  "ngoProfileId": "676d1a001122334455667801",
  "tokenVersion": 0,
  "isDeleted": false,
  "createdAt": "2026-12-27T06:00:00.000Z",
  "updatedAt": "2026-12-27T06:00:00.000Z"
}
```

---

## 2. NGOProfiles (`ngo_profiles`)
**Purpose:** Organization metadata, registration documents, and moderator verification status for NGO Admin accounts.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `adminUserId` | `ObjectId` | Yes | — | **unique** (1:1 w/ primary NGO Admin) | `users` |
| `organizationName` | `String` | Yes | — | trim, min 3, max 160 | — |
| `registrationNumber` | `String` | Yes | — | trim, uppercase, **unique** | — |
| `description` | `String` | Yes | — | max 2000 | — |
| `focusAreas` | `[String]` | No | `[]` | e.g., `healthcare`, `education`, `disaster_relief` | — |
| `websiteUrl` | `String` | No | `null` | http/https URL | — |
| `contactEmail` | `String` | Yes | — | lowercase valid email | — |
| `contactPhone` | `String` | No | `null` | — | — |
| `address` | `{ line1, city, state, postalCode, country }` | Yes | — | required `city`, `state`, `country` | — |
| `logoUrl` | `String` | No | `null` | image path/URL | — |
| `verificationDocuments` | `[{ docType, fileUrl, uploadedAt }]` | No | `[]` | private access (NGO Admin + Moderator) | — |
| `verificationStatus` | `String` | Yes | `'pending'` | enum: `pending`, `verified`, `rejected`, `suspended` | — |
| `verifiedBy` | `ObjectId` | No | `null` | moderator ID | `users` |
| `verifiedAt` | `Date` | No | `null` | — | — |
| `verificationNotes` | `String` | No | `null` | max 1000 | — |
| `isDeleted` | `Boolean` | Yes | `false` | soft-delete | — |

**Indexes:** `{ adminUserId: 1 }` (unique), `{ registrationNumber: 1 }` (unique), `{ verificationStatus: 1, 'address.city': 1 }`.

```json
{
  "_id": "676d1a001122334455667801",
  "adminUserId": "676d1a001122334455667701",
  "organizationName": "HopeBridge Foundation",
  "registrationNumber": "KL-NGO-2021-0452",
  "description": "Community food, shelter, and medical relief organization.",
  "focusAreas": ["food_relief", "healthcare"],
  "contactEmail": "contact@hopebridge.org",
  "address": { "line1": "14 MG Road", "city": "Kochi", "state": "Kerala", "postalCode": "682016", "country": "India" },
  "verificationStatus": "verified",
  "verifiedBy": "676d1a001122334455667799",
  "verifiedAt": "2026-12-27T07:00:00.000Z",
  "isDeleted": false
}
```

---

## 3. VolunteerProfiles (`volunteer_profiles`)
**Purpose:** Stores volunteer skills, availability windows, location, interests, and directory visibility for matching and shift registration.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `userId` | `ObjectId` | Yes | — | **unique** (1:1 w/ User) | `users` |
| `bio` | `String` | No | `''` | max 1000 | — |
| `skills` | `[String]` | Yes | `[]` | normalized lowercase tags (e.g., `first_aid`, `logistics`) | — |
| `experienceYears` | `Number` | Yes | `0` | integer `0..60` | — |
| `availability` | `[{ dayOfWeek, startTime, endTime }]` | No | `[]` | `dayOfWeek`: `0..6` (Sun–Sat), `HH:mm` | — |
| `preferredActivities` | `[String]` | No | `[]` | normalized tags | — |
| `interests` | `[String]` | No | `[]` | cause categories | — |
| `location` | `{ city, state, country, remoteAvailable }` | Yes | — | `remoteAvailable` default `false` | — |
| `isPublicDirectoryVisible` | `Boolean` | Yes | `false` | gated by `ConsentRecord` | — |
| `totalVerifiedHours` | `Number` | Yes | `0` | derived from `attendance`, `>= 0` | — |
| `completedShiftsCount` | `Number` | Yes | `0` | derived integer `>= 0` | — |

**Indexes:** `{ userId: 1 }` (unique), `{ skills: 1, 'location.city': 1 }`, `{ isPublicDirectoryVisible: 1 }`.

```json
{
  "_id": "676d1a001122334455667901",
  "userId": "676d1a001122334455667702",
  "bio": "EMT volunteer experienced in community camp triage.",
  "skills": ["first_aid", "medical_triage", "logistics"],
  "experienceYears": 3,
  "availability": [{ "dayOfWeek": 6, "startTime": "09:00", "endTime": "17:00" }],
  "preferredActivities": ["medical_camp", "relief_distribution"],
  "interests": ["healthcare", "disaster_relief"],
  "location": { "city": "Kochi", "state": "Kerala", "country": "India", "remoteAvailable": false },
  "isPublicDirectoryVisible": true,
  "totalVerifiedHours": 24,
  "completedShiftsCount": 4
}
```

---

## 4. Campaigns (`campaigns`)
**Purpose:** Fundraising and social impact campaigns created by NGOs, moderated before going public.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `createdByUserId` | `ObjectId` | Yes | — | creating NGO Admin | `users` |
| `title` | `String` | Yes | — | trim, min 5, max 160 | — |
| `slug` | `String` | Yes | — | lowercase slug, **unique** | — |
| `summary` | `String` | Yes | — | max 300 | — |
| `description` | `String` | Yes | — | max 10000 | — |
| `category` | `String` | Yes | — | enum: `healthcare`, `education`, `food_relief`, `shelter`, `environment`, `disaster_relief`, `women_empowerment`, `other` | — |
| `images` | `[{ url, altText, isCover }]` | No | `[]` | max 5 items | — |
| `currency` | `String` | Yes | `'INR'` | ISO 4217 uppercase 3-letter code | — |
| `goalAmountMinor` | `Number` | Yes | — | integer `> 0` (minor units) | — |
| `totalRaisedMinor` | `Number` | Yes | `0` | **derived** from `succeeded` donations, integer `>= 0` | — |
| `totalSpentMinor` | `Number` | Yes | `0` | **derived** from active `campaign_expenses`, integer `>= 0` | — |
| `donorCount` | `Number` | Yes | `0` | **derived** count of succeeded donations, integer `>= 0` | — |
| `location` | `{ city, state, country }` | Yes | — | — | — |
| `startDate` | `Date` | Yes | — | — | — |
| `deadline` | `Date` | Yes | — | `deadline > startDate` | — |
| `status` | `String` | Yes | `'draft'` | enum: `draft`, `pending_approval`, `approved`, `rejected`, `active`, `completed`, `cancelled` | — |
| `moderationHistory` | `[{ decision, moderatorId, notes, decidedAt }]` | No | `[]` | bounded append-only audit inside doc | `users` |
| `submittedAt` | `Date` | No | `null` | — | — |
| `approvedAt` | `Date` | No | `null` | — | — |
| `isDeleted` | `Boolean` | Yes | `false` | soft-delete for drafts/archives | — |

**Indexes:** `{ slug: 1 }` (unique), `{ status: 1, category: 1, deadline: 1 }`, `{ ngoProfileId: 1, status: 1 }`, text index on `{ title: 'text', summary: 'text' }`.

```json
{
  "_id": "676d1a001122334455668001",
  "ngoProfileId": "676d1a001122334455667801",
  "createdByUserId": "676d1a001122334455667701",
  "title": "Winter Blanket Drive 2026",
  "slug": "winter-blanket-drive-2026",
  "summary": "Providing 500 thermal blankets to shelter families.",
  "description": "Detailed campaign plan and distribution schedule...",
  "category": "shelter",
  "images": [{ "url": "/uploads/campaigns/blankets.jpg", "altText": "Blanket distribution", "isCover": true }],
  "currency": "INR",
  "goalAmountMinor": 50000000,
  "totalRaisedMinor": 12500000,
  "totalSpentMinor": 4000000,
  "donorCount": 18,
  "location": { "city": "Kochi", "state": "Kerala", "country": "India" },
  "startDate": "2026-12-01T00:00:00.000Z",
  "deadline": "2027-01-31T23:59:59.000Z",
  "status": "active",
  "moderationHistory": [{ "decision": "approved", "moderatorId": "676d1a001122334455667799", "notes": "Verified NGO docs.", "decidedAt": "2026-12-01T08:00:00.000Z" }],
  "isDeleted": false
}
```

---

## 5. Donations (`donations`)
**Purpose:** Append-only ledger of **sandbox donation simulation** transactions. Source of truth for `campaigns.totalRaisedMinor`.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | target campaign | `campaigns` |
| `ngoProfileId` | `ObjectId` | Yes | — | denormalized ref for NGO queries | `ngo_profiles` |
| `donorId` | `ObjectId` | Yes | — | donating user | `users` |
| `requirementId` | `ObjectId` | No | `null` | optional linked requirement | `ngo_requirements` |
| `receiptNumber` | `String` | Yes | — | **unique**, e.g., `SS-SBX-2026-000123` | — |
| `amountMinor` | `Number` | Yes | — | integer `> 0` (minor units) | — |
| `currency` | `String` | Yes | `'INR'` | must match campaign currency | — |
| `isSandbox` | `Boolean` | Yes | `true` | strictly forced `true` server-side | — |
| `simulatedOutcome` | `String` | Yes | — | enum: `success`, `failure` | — |
| `transactionStatus` | `String` | Yes | `'pending'` | enum: `pending`, `succeeded`, `failed`, `reversed` | — |
| `failureReason` | `String` | No | `null` | populated on `failed` | — |
| `isAnonymous` | `Boolean` | Yes | `false` | hides donor identity in public/NGO views | — |
| `donorMessage` | `String` | No | `''` | max 500 | — |
| `idempotencyKey` | `String` | Yes | — | unique per `(donorId, idempotencyKey)` | — |
| `processedAt` | `Date` | No | `null` | timestamp when finalized | — |
| `reversalReason` | `String` | No | `null` | populated only if `reversed` | — |
| `reversedBy` | `ObjectId` | No | `null` | moderator ID | `users` |
| `reversedAt` | `Date` | No | `null` | — | — |

**Indexes:** `{ donorId: 1, idempotencyKey: 1 }` (**unique**), `{ receiptNumber: 1 }` (unique), `{ campaignId: 1, transactionStatus: 1, createdAt: -1 }`, `{ donorId: 1, createdAt: -1 }`.

```json
{
  "_id": "676d1a001122334455668101",
  "campaignId": "676d1a001122334455668001",
  "ngoProfileId": "676d1a001122334455667801",
  "donorId": "676d1a001122334455667703",
  "receiptNumber": "SS-SBX-2026-000123",
  "amountMinor": 100000,
  "currency": "INR",
  "isSandbox": true,
  "simulatedOutcome": "success",
  "transactionStatus": "succeeded",
  "isAnonymous": true,
  "donorMessage": "Stay warm!",
  "idempotencyKey": "dkey_9f8e7d6c5b4a",
  "processedAt": "2026-12-27T06:15:00.000Z"
}
```

---

## 6. VolunteerOpportunities (`volunteer_opportunities`)
**Purpose:** Volunteer roles/drives posted by NGOs with required skills and location metadata.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `campaignId` | `ObjectId` | No | `null` | optional parent campaign | `campaigns` |
| `title` | `String` | Yes | — | trim, min 5, max 160 | — |
| `description` | `String` | Yes | — | max 4000 | — |
| `requiredSkills` | `[String]` | Yes | `[]` | normalized lowercase tags | — |
| `preferredSkills` | `[String]` | No | `[]` | normalized lowercase tags | — |
| `location` | `{ city, state, country, venue, isRemote }` | Yes | — | `isRemote` default `false` | — |
| `priority` | `String` | Yes | `'medium'` | enum: `low`, `medium`, `high`, `critical` | — |
| `status` | `String` | Yes | `'open'` | enum: `draft`, `open`, `closed`, `cancelled` | — |

**Indexes:** `{ status: 1, requiredSkills: 1, 'location.city': 1 }`, `{ ngoProfileId: 1, status: 1 }`, `{ campaignId: 1 }`.

```json
{
  "_id": "676d1a001122334455668201",
  "ngoProfileId": "676d1a001122334455667801",
  "campaignId": "676d1a001122334455668001",
  "title": "Blanket Distribution Field Team",
  "description": "Help pack and distribute blankets across night shelters.",
  "requiredSkills": ["logistics", "community_outreach"],
  "preferredSkills": ["first_aid"],
  "location": { "city": "Kochi", "state": "Kerala", "country": "India", "venue": "Town Hall", "isRemote": false },
  "priority": "high",
  "status": "open"
}
```

---

## 7. VolunteerShifts (`volunteer_shifts`)
**Purpose:** Time-bound shifts belonging to an opportunity with strict capacity tracking.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `opportunityId` | `ObjectId` | Yes | — | parent opportunity | `volunteer_opportunities` |
| `ngoProfileId` | `ObjectId` | Yes | — | denormalized owner ref | `ngo_profiles` |
| `title` | `String` | Yes | — | max 120 | — |
| `shiftDate` | `Date` | Yes | — | ISO date | — |
| `startTime` | `String` | Yes | — | `HH:mm` (24-hr) | — |
| `endTime` | `String` | Yes | — | `HH:mm`, after `startTime` | — |
| `capacity` | `Number` | Yes | — | integer `>= 1` | — |
| `confirmedCount` | `Number` | Yes | `0` | integer `0 <= confirmedCount <= capacity` | — |
| `status` | `String` | Yes | `'scheduled'` | enum: `scheduled`, `in_progress`, `completed`, `cancelled` | — |

**Indexes:** `{ opportunityId: 1, shiftDate: 1 }`, `{ ngoProfileId: 1, status: 1, shiftDate: 1 }`.

```json
{
  "_id": "676d1a001122334455668301",
  "opportunityId": "676d1a001122334455668201",
  "ngoProfileId": "676d1a001122334455667801",
  "title": "Saturday Morning Distribution",
  "shiftDate": "2027-01-09T00:00:00.000Z",
  "startTime": "09:00",
  "endTime": "13:00",
  "capacity": 15,
  "confirmedCount": 8,
  "status": "scheduled"
}
```

---

## 8. VolunteerRegistrations (`volunteer_registrations`)
**Purpose:** Many-to-many join linking volunteers to shifts without duplicates or overbooking.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `shiftId` | `ObjectId` | Yes | — | target shift | `volunteer_shifts` |
| `opportunityId` | `ObjectId` | Yes | — | denormalized ref | `volunteer_opportunities` |
| `volunteerId` | `ObjectId` | Yes | — | `users._id` of volunteer | `users` |
| `ngoProfileId` | `ObjectId` | Yes | — | denormalized owner ref | `ngo_profiles` |
| `status` | `String` | Yes | `'registered'` | enum: `registered`, `waitlisted`, `cancelled`, `completed`, `no_show` | — |
| `registeredAt` | `Date` | Yes | `Date.now` | — | — |
| `cancelledAt` | `Date` | No | `null` | — | — |
| `cancelReason` | `String` | No | `null` | max 500 | — |

**Indexes:** `{ shiftId: 1, volunteerId: 1 }` (**unique partial index** where `status: { $in: ['registered', 'waitlisted'] }`), `{ volunteerId: 1, registeredAt: -1 }`, `{ ngoProfileId: 1, shiftId: 1, status: 1 }`.

```json
{
  "_id": "676d1a001122334455668401",
  "shiftId": "676d1a001122334455668301",
  "opportunityId": "676d1a001122334455668201",
  "volunteerId": "676d1a001122334455667702",
  "ngoProfileId": "676d1a001122334455667801",
  "status": "registered",
  "registeredAt": "2026-12-27T06:20:00.000Z"
}
```

---

## 9. Attendance (`attendance`)
**Purpose:** Tracks verified volunteer attendance and hours served per shift registration.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `registrationId` | `ObjectId` | Yes | — | **unique** (1:1 w/ registration) | `volunteer_registrations` |
| `shiftId` | `ObjectId` | Yes | — | — | `volunteer_shifts` |
| `volunteerId` | `ObjectId` | Yes | — | — | `users` |
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `status` | `String` | Yes | — | enum: `present`, `absent`, `late`, `excused` | — |
| `hoursLogged` | `Number` | Yes | `0` | `>= 0` and `<= 24` | — |
| `notes` | `String` | No | `''` | max 500 | — |
| `recordedBy` | `ObjectId` | Yes | — | NGO Admin user ID | `users` |
| `recordedAt` | `Date` | Yes | `Date.now` | — | — |

**Indexes:** `{ registrationId: 1 }` (unique), `{ shiftId: 1, status: 1 }`, `{ volunteerId: 1, recordedAt: -1 }`.

```json
{
  "_id": "676d1a001122334455668501",
  "registrationId": "676d1a001122334455668401",
  "shiftId": "676d1a001122334455668301",
  "volunteerId": "676d1a001122334455667702",
  "ngoProfileId": "676d1a001122334455667801",
  "status": "present",
  "hoursLogged": 4,
  "notes": "Led north zone distribution.",
  "recordedBy": "676d1a001122334455667701",
  "recordedAt": "2027-01-09T13:30:00.000Z"
}
```

---

## 10. CampaignUpdates (`campaign_updates`)
**Purpose:** Timestamped progress updates published by NGOs on their campaigns.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | parent campaign | `campaigns` |
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `authorUserId` | `ObjectId` | Yes | — | authoring NGO Admin | `users` |
| `title` | `String` | Yes | — | min 3, max 160 | — |
| `content` | `String` | Yes | — | max 5000 | — |
| `milestoneLabel` | `String` | No | `null` | e.g., `"Phase 1 Complete"` | — |
| `mediaUrls` | `[String]` | No | `[]` | max 5 | — |
| `consentRecordIds` | `[ObjectId]` | No | `[]` | required if identifiable beneficiaries shown | `consent_records` |
| `publishedAt` | `Date` | Yes | `Date.now` | — | — |

**Indexes:** `{ campaignId: 1, publishedAt: -1 }`, `{ ngoProfileId: 1 }`.

```json
{
  "_id": "676d1a001122334455668601",
  "campaignId": "676d1a001122334455668001",
  "ngoProfileId": "676d1a001122334455667801",
  "authorUserId": "676d1a001122334455667701",
  "title": "First 200 Blankets Dispatched",
  "content": "Partnered with two municipal shelters to deliver batch one.",
  "milestoneLabel": "40% Distributed",
  "mediaUrls": [],
  "consentRecordIds": [],
  "publishedAt": "2026-12-20T10:00:00.000Z"
}
```

---

## 11. CampaignExpenses (`campaign_expenses`)
**Purpose:** Expense ledger kept strictly separate from donations; source of truth for `campaigns.totalSpentMinor`.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | parent campaign | `campaigns` |
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `category` | `String` | Yes | — | enum: `supplies`, `logistics`, `medical`, `staff_field`, `operations`, `other` | — |
| `description` | `String` | Yes | — | max 1000 | — |
| `vendorName` | `String` | No | `null` | max 160 | — |
| `amountMinor` | `Number` | Yes | — | integer `> 0` | — |
| `currency` | `String` | Yes | `'INR'` | must match campaign currency | — |
| `incurredDate` | `Date` | Yes | — | — | — |
| `receiptUrl` | `String` | No | `null` | private access (NGO Admin + Moderator) | — |
| `status` | `String` | Yes | `'active'` | enum: `active`, `voided` | — |
| `voidReason` | `String` | No | `null` | required if `status === 'voided'` | — |
| `recordedBy` | `ObjectId` | Yes | — | NGO Admin | `users` |

**Indexes:** `{ campaignId: 1, status: 1, incurredDate: -1 }`, `{ ngoProfileId: 1, category: 1 }`.

```json
{
  "_id": "676d1a001122334455668701",
  "campaignId": "676d1a001122334455668001",
  "ngoProfileId": "676d1a001122334455667801",
  "category": "supplies",
  "description": "Purchased 200 thermal wool blankets",
  "vendorName": "Kerala Textile Co-op",
  "amountMinor": 4000000,
  "currency": "INR",
  "incurredDate": "2026-12-18T00:00:00.000Z",
  "receiptUrl": "/private/receipts/rcpt_001.pdf",
  "status": "active",
  "recordedBy": "676d1a001122334455667701"
}
```

---

## 12. ImpactReports (`impact_reports`)
**Purpose:** Published campaign transparency and beneficiary impact summaries.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `campaignId` | `ObjectId` | Yes | — | parent campaign | `campaigns` |
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `title` | `String` | Yes | — | max 160 | — |
| `reportingPeriodStart` | `Date` | Yes | — | — | — |
| `reportingPeriodEnd` | `Date` | Yes | — | `>= reportingPeriodStart` | — |
| `currency` | `String` | Yes | `'INR'` | ISO 4217 | — |
| `fundsReceivedMinor` | `Number` | Yes | — | snapshot integer `>= 0` | — |
| `fundsSpentMinor` | `Number` | Yes | — | snapshot integer `>= 0` | — |
| `remainingFundsMinor` | `Number` | Yes | — | `fundsReceivedMinor - fundsSpentMinor` | — |
| `beneficiaryCount` | `Number` | Yes | `0` | non-PII aggregate integer `>= 0` | — |
| `beneficiarySummary` | `String` | Yes | — | non-identifying description | — |
| `completedActivities` | `[String]` | Yes | `[]` | list of completed deliverables | — |
| `outcomes` | `String` | Yes | — | max 4000 | — |
| `consentRecordIds` | `[ObjectId]` | No | `[]` | mandatory when stories/media included | `consent_records` |
| `status` | `String` | Yes | `'draft'` | enum: `draft`, `published` | — |
| `publishedAt` | `Date` | No | `null` | — | — |
| `createdBy` | `ObjectId` | Yes | — | NGO Admin | `users` |

**Indexes:** `{ campaignId: 1, status: 1, publishedAt: -1 }`, `{ ngoProfileId: 1 }`.

```json
{
  "_id": "676d1a001122334455668801",
  "campaignId": "676d1a001122334455668001",
  "ngoProfileId": "676d1a001122334455667801",
  "title": "Mid-Drive Impact Summary",
  "reportingPeriodStart": "2026-12-01T00:00:00.000Z",
  "reportingPeriodEnd": "2026-12-25T00:00:00.000Z",
  "currency": "INR",
  "fundsReceivedMinor": 12500000,
  "fundsSpentMinor": 4000000,
  "remainingFundsMinor": 8500000,
  "beneficiaryCount": 180,
  "beneficiarySummary": "Families across 3 temporary night shelters in Kochi.",
  "completedActivities": ["Procured 200 blankets", "Completed batch 1 distribution"],
  "outcomes": "Reduced overnight cold exposure for 180 residents.",
  "consentRecordIds": [],
  "status": "published",
  "publishedAt": "2026-12-26T12:00:00.000Z",
  "createdBy": "676d1a001122334455667701"
}
```

---

## 13. NGORequirements (`ngo_requirements`) *(Need-to-Action Core)*
**Purpose:** Specific material or support requirements published by NGOs, powering shortage detection and matching.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `campaignId` | `ObjectId` | No | `null` | optional campaign link | `campaigns` |
| `title` | `String` | Yes | — | min 5, max 160 | — |
| `description` | `String` | Yes | — | max 2000 | — |
| `category` | `String` | Yes | — | enum: `food_kits`, `blankets`, `medical_supplies`, `clothing`, `educational_materials`, `essential_supplies`, `shelter_materials`, `hygiene_kits`, `other` | — |
| `unit` | `String` | Yes | `'units'` | e.g., `kits`, `blankets`, `boxes`, `kg` | — |
| `requiredQuantity` | `Number` | Yes | — | integer `>= 1` | — |
| `fulfilledQuantity` | `Number` | Yes | `0` | integer `0 <= fulfilledQuantity <= requiredQuantity` | — |
| `remainingQuantity` | `Number` | Yes | — | **derived:** `requiredQuantity - fulfilledQuantity` | — |
| `shortageQuantity` | `Number` | Yes | — | **derived:** `Math.max(0, requiredQuantity - fulfilledQuantity)` | — |
| `shortageSeverity` | `String` | Yes | `'medium'` | enum: `none`, `low`, `medium`, `high`, `critical` | — |
| `priority` | `String` | Yes | `'medium'` | enum: `low`, `medium`, `high`, `critical` | — |
| `requiredSkills` | `[String]` | No | `[]` | optional tags for volunteer matching | — |
| `location` | `{ city, state, country, serviceArea }` | Yes | — | — | — |
| `deadline` | `Date` | Yes | — | — | — |
| `status` | `String` | Yes | `'open'` | enum: `open`, `partially_fulfilled`, `fulfilled`, `expired`, `cancelled` | — |

**Indexes:** `{ status: 1, shortageQuantity: -1, shortageSeverity: 1, deadline: 1 }`, `{ category: 1, status: 1 }`, `{ ngoProfileId: 1, status: 1 }`, `{ campaignId: 1 }`.

```json
{
  "_id": "676d1a001122334455668901",
  "ngoProfileId": "676d1a001122334455667801",
  "campaignId": "676d1a001122334455668001",
  "title": "Emergency Food Kits for Flood Zone",
  "description": "Dry ration kits lasting one week per household.",
  "category": "food_kits",
  "unit": "kits",
  "requiredQuantity": 300,
  "fulfilledQuantity": 120,
  "remainingQuantity": 180,
  "shortageQuantity": 180,
  "shortageSeverity": "critical",
  "priority": "critical",
  "requiredSkills": ["logistics"],
  "location": { "city": "Kochi", "state": "Kerala", "country": "India", "serviceArea": "Aluva" },
  "deadline": "2027-01-05T23:59:59.000Z",
  "status": "partially_fulfilled"
}
```

---

## 14. Contributions (`contributions`) *(Module A)*
**Purpose:** Tracks donor pledges/contributions (in-kind or sandbox monetary) mapped to specific NGO requirements.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `requirementId` | `ObjectId` | Yes | — | target requirement | `ngo_requirements` |
| `ngoProfileId` | `ObjectId` | Yes | — | denormalized owner ref | `ngo_profiles` |
| `contributorUserId` | `ObjectId` | Yes | — | donor user ID | `users` |
| `contributionType` | `String` | Yes | — | enum: `monetary`, `in_kind` | — |
| `quantity` | `Number` | Yes | — | integer `>= 1` (in requirement units) | — |
| `amountMinor` | `Number` | No | `null` | integer `> 0` if `monetary` | — |
| `currency` | `String` | No | `null` | ISO 4217 if `monetary` | — |
| `donationId` | `ObjectId` | No | `null` | linked sandbox donation if `monetary` | `donations` |
| `isAnonymous` | `Boolean` | Yes | `false` | masks donor identity publicly | — |
| `status` | `String` | Yes | `'pledged'` | enum: `pledged`, `in_transit`, `delivered`, `verified`, `cancelled` | — |
| `notes` | `String` | No | `''` | max 500 | — |

**Indexes:** `{ requirementId: 1, status: 1 }`, `{ contributorUserId: 1, createdAt: -1 }`, `{ ngoProfileId: 1, status: 1 }`.

```json
{
  "_id": "676d1a001122334455669001",
  "requirementId": "676d1a001122334455668901",
  "ngoProfileId": "676d1a001122334455667801",
  "contributorUserId": "676d1a001122334455667703",
  "contributionType": "in_kind",
  "quantity": 25,
  "isAnonymous": false,
  "status": "delivered",
  "notes": "Dropping off 25 sealed ration kits at Aluva hub."
}
```

---

## 15. ResourceListings (`resource_listings`) *(Module C)*
**Purpose:** Surplus inventory published by verified NGOs for redistribution to other NGOs.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `ownerNgoProfileId` | `ObjectId` | Yes | — | listing NGO | `ngo_profiles` |
| `title` | `String` | Yes | — | max 160 | — |
| `description` | `String` | Yes | — | max 2000 | — |
| `category` | `String` | Yes | — | same requirement category enum | — |
| `unit` | `String` | Yes | `'units'` | — | — |
| `totalQuantity` | `Number` | Yes | — | integer `>= 1` | — |
| `allocatedQuantity` | `Number` | Yes | `0` | integer `0 <= allocatedQuantity <= totalQuantity` | — |
| `availableQuantity` | `Number` | Yes | — | **derived:** `totalQuantity - allocatedQuantity` | — |
| `condition` | `String` | Yes | `'new'` | enum: `new`, `good`, `fair` | — |
| `expiryDate` | `Date` | No | `null` | optional (perishables/medicine) | — |
| `pickupLocation` | `{ city, state, country, addressLine }` | Yes | — | — | — |
| `status` | `String` | Yes | `'available'` | enum: `available`, `partially_allocated`, `allocated`, `expired`, `withdrawn` | — |

**Indexes:** `{ status: 1, category: 1, availableQuantity: -1 }`, `{ ownerNgoProfileId: 1, status: 1 }`, `{ expiryDate: 1 }` (sparse).

```json
{
  "_id": "676d1a001122334455669101",
  "ownerNgoProfileId": "676d1a001122334455667802",
  "title": "Surplus Sealed Blankets",
  "description": "Unused blankets remaining after December camp.",
  "category": "blankets",
  "unit": "blankets",
  "totalQuantity": 100,
  "allocatedQuantity": 40,
  "availableQuantity": 60,
  "condition": "new",
  "pickupLocation": { "city": "Thrissur", "state": "Kerala", "country": "India", "addressLine": "Relief Depot 2" },
  "status": "partially_allocated"
}
```

---

## 16. ResourceRequests (`resource_requests`) *(Module C)*
**Purpose:** Inter-NGO requests for available surplus resources.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `resourceListingId` | `ObjectId` | Yes | — | target listing | `resource_listings` |
| `ownerNgoProfileId` | `ObjectId` | Yes | — | listing owner NGO | `ngo_profiles` |
| `requesterNgoProfileId` | `ObjectId` | Yes | — | requesting NGO (`!== owner`) | `ngo_profiles` |
| `linkedRequirementId` | `ObjectId` | No | `null` | optional requirement to fulfill | `ngo_requirements` |
| `requestedQuantity` | `Number` | Yes | — | integer `>= 1` | — |
| `justification` | `String` | Yes | — | max 1000 | — |
| `status` | `String` | Yes | `'pending'` | enum: `pending`, `accepted`, `rejected`, `cancelled`, `fulfilled` | — |
| `decisionNotes` | `String` | No | `null` | max 500 | — |
| `decidedByUserId` | `ObjectId` | No | `null` | owning NGO Admin | `users` |
| `decidedAt` | `Date` | No | `null` | — | — |

**Indexes:** `{ ownerNgoProfileId: 1, status: 1 }`, `{ requesterNgoProfileId: 1, status: 1 }`, `{ resourceListingId: 1, status: 1 }`.

```json
{
  "_id": "676d1a001122334455669201",
  "resourceListingId": "676d1a001122334455669101",
  "ownerNgoProfileId": "676d1a001122334455667802",
  "requesterNgoProfileId": "676d1a001122334455667801",
  "requestedQuantity": 40,
  "justification": "Needed for night shelter intake surge.",
  "status": "accepted",
  "decidedByUserId": "676d1a001122334455667704",
  "decidedAt": "2026-12-27T06:30:00.000Z"
}
```

---

## 17. ResourceTransfers (`resource_transfers`) *(Module C)*
**Purpose:** Tracks physical/logical transfer lifecycle and ownership handoff after a resource request is accepted.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `resourceRequestId` | `ObjectId` | Yes | — | **unique** (1:1 w/ accepted request) | `resource_requests` |
| `resourceListingId` | `ObjectId` | Yes | — | source listing | `resource_listings` |
| `sourceNgoProfileId` | `ObjectId` | Yes | — | sending NGO | `ngo_profiles` |
| `destinationNgoProfileId` | `ObjectId` | Yes | — | receiving NGO | `ngo_profiles` |
| `linkedRequirementId` | `ObjectId` | No | `null` | optional fulfillment target | `ngo_requirements` |
| `transferredQuantity` | `Number` | Yes | — | integer `>= 1` | — |
| `status` | `String` | Yes | `'scheduled'` | enum: `scheduled`, `in_transit`, `delivered`, `confirmed`, `cancelled` | — |
| `scheduledDate` | `Date` | No | `null` | — | — |
| `deliveredAt` | `Date` | No | `null` | — | — |
| `confirmedAt` | `Date` | No | `null` | — | — |
| `trackingNotes` | `String` | No | `''` | max 1000 | — |

**Indexes:** `{ resourceRequestId: 1 }` (unique), `{ sourceNgoProfileId: 1, status: 1 }`, `{ destinationNgoProfileId: 1, status: 1 }`.

```json
{
  "_id": "676d1a001122334455669301",
  "resourceRequestId": "676d1a001122334455669201",
  "resourceListingId": "676d1a001122334455669101",
  "sourceNgoProfileId": "676d1a001122334455667802",
  "destinationNgoProfileId": "676d1a001122334455667801",
  "transferredQuantity": 40,
  "status": "in_transit",
  "scheduledDate": "2026-12-28T09:00:00.000Z",
  "trackingNotes": "Dispatched via volunteer van."
}
```

---

## 18. RequirementFulfillments (`requirement_fulfillments`) *(Module E)*
**Purpose:** Append-only verification ledger recording every quantity fulfilled toward an NGO requirement.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `requirementId` | `ObjectId` | Yes | — | target requirement | `ngo_requirements` |
| `ngoProfileId` | `ObjectId` | Yes | — | owning NGO | `ngo_profiles` |
| `sourceType` | `String` | Yes | — | enum: `contribution`, `resource_transfer`, `direct_ngo_update` | — |
| `sourceId` | `ObjectId` | No | `null` | ref to contribution/transfer | — |
| `quantityFulfilledDelta` | `Number` | Yes | — | integer `>= 1` | — |
| `resultingFulfilledTotal` | `Number` | Yes | — | snapshot `<= requiredQuantity` | — |
| `resultingRemainingTotal` | `Number` | Yes | — | snapshot `>= 0` | — |
| `verificationStatus` | `String` | Yes | `'pending'` | enum: `pending`, `verified`, `disputed`, `rejected` | — |
| `fulfillmentDate` | `Date` | Yes | `Date.now` | — | — |
| `evidenceUrls` | `[String]` | No | `[]` | supporting docs/photos | — |
| `notes` | `String` | No | `''` | max 1000 | — |
| `recordedBy` | `ObjectId` | Yes | — | NGO Admin | `users` |
| `verifiedBy` | `ObjectId` | No | `null` | NGO Admin or Moderator | `users` |
| `verifiedAt` | `Date` | No | `null` | — | — |

**Indexes:** `{ requirementId: 1, fulfillmentDate: -1 }`, `{ ngoProfileId: 1, verificationStatus: 1 }`.

```json
{
  "_id": "676d1a001122334455669401",
  "requirementId": "676d1a001122334455668901",
  "ngoProfileId": "676d1a001122334455667801",
  "sourceType": "contribution",
  "sourceId": "676d1a001122334455669001",
  "quantityFulfilledDelta": 25,
  "resultingFulfilledTotal": 120,
  "resultingRemainingTotal": 180,
  "verificationStatus": "verified",
  "fulfillmentDate": "2026-12-27T06:40:00.000Z",
  "evidenceUrls": ["/uploads/fulfillments/aluva_drop.jpg"],
  "recordedBy": "676d1a001122334455667701",
  "verifiedBy": "676d1a001122334455667701",
  "verifiedAt": "2026-12-27T06:45:00.000Z"
}
```

---

## 19. Notifications (`notifications`)
**Purpose:** In-app user notifications for approvals, donations, shifts, resource requests, and shortage alerts.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `recipientUserId` | `ObjectId` | Yes | — | target user | `users` |
| `type` | `String` | Yes | — | enum: `campaign_status`, `donation`, `volunteer_shift`, `requirement_shortage`, `resource_request`, `resource_transfer`, `moderation`, `system` | — |
| `title` | `String` | Yes | — | max 120 | — |
| `message` | `String` | Yes | — | max 500 | — |
| `relatedEntityType` | `String` | No | `null` | e.g., `campaign`, `donation`, `resource_request` | — |
| `relatedEntityId` | `ObjectId` | No | `null` | deep-link target ID | — |
| `isRead` | `Boolean` | Yes | `false` | — | — |
| `readAt` | `Date` | No | `null` | — | — |

**Indexes:** `{ recipientUserId: 1, isRead: 1, createdAt: -1 }`.

```json
{
  "_id": "676d1a001122334455669501",
  "recipientUserId": "676d1a001122334455667701",
  "type": "campaign_status",
  "title": "Campaign Approved",
  "message": "Your campaign 'Winter Blanket Drive 2026' has been approved.",
  "relatedEntityType": "campaign",
  "relatedEntityId": "676d1a001122334455668001",
  "isRead": false
}
```

---

## 20. ConsentRecords (`consent_records`)
**Purpose:** Immutable, versioned privacy consent trail controlling public display of donor, volunteer, and beneficiary information.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `subjectType` | `String` | Yes | — | enum: `user`, `beneficiary_group`, `beneficiary_individual` | — |
| `subjectUserId` | `ObjectId` | No | `null` | set when `subjectType === 'user'` | `users` |
| `ngoProfileId` | `ObjectId` | No | `null` | set when NGO records beneficiary consent | `ngo_profiles` |
| `campaignId` | `ObjectId` | No | `null` | optional campaign scope | `campaigns` |
| `purpose` | `String` | Yes | — | enum: `public_donor_display`, `public_volunteer_profile`, `beneficiary_story_publication`, `beneficiary_media_publication`, `communications_notifications`, `data_processing_terms` | — |
| `granted` | `Boolean` | Yes | — | `true` = granted, `false` = revoked | — |
| `policyVersion` | `String` | Yes | `'1.0'` | version of privacy notice | — |
| `recordedByUserId` | `ObjectId` | Yes | — | actor who submitted consent | `users` |
| `notes` | `String` | No | `''` | non-PII confirmation reference | — |
| `recordedAt` | `Date` | Yes | `Date.now` | immutable timestamp | — |

**Indexes:** `{ subjectUserId: 1, purpose: 1, recordedAt: -1 }`, `{ campaignId: 1, purpose: 1, recordedAt: -1 }`.

```json
{
  "_id": "676d1a001122334455669601",
  "subjectType": "user",
  "subjectUserId": "676d1a001122334455667702",
  "purpose": "public_volunteer_profile",
  "granted": true,
  "policyVersion": "1.0",
  "recordedByUserId": "676d1a001122334455667702",
  "recordedAt": "2026-12-27T06:05:00.000Z"
}
```

---

## 21. AuditLogs (`audit_logs`)
**Purpose:** Append-only security, moderation, and financial audit trail. Read-only for `moderator` role.

| Field | Type | Req | Default | Validation / Constraints | Ref |
|---|---|---|---|---|---|
| `actorUserId` | `ObjectId` | No | `null` | `null` for unauthenticated/system events | `users` |
| `actorRole` | `String` | No | `null` | role snapshot at action time | — |
| `category` | `String` | Yes | — | enum: `auth`, `user`, `campaign`, `donation`, `volunteer`, `expense`, `report`, `requirement`, `resource`, `moderation`, `consent`, `security` | — |
| `action` | `String` | Yes | — | e.g., `campaign.approved`, `donation.reversed` | — |
| `targetType` | `String` | No | `null` | collection/model name | — |
| `targetId` | `ObjectId` | No | `null` | target document ID | — |
| `requestId` | `String` | No | `null` | correlation ID | — |
| `ipAddress` | `String` | No | `null` | IP snapshot | — |
| `metadata` | `Mixed` | No | `{}` | sanitized before/after summary (zero secrets!) | — |
| `timestamp` | `Date` | Yes | `Date.now` | immutable UTC timestamp | — |

**Indexes:** `{ category: 1, timestamp: -1 }`, `{ actorUserId: 1, timestamp: -1 }`, `{ targetType: 1, targetId: 1, timestamp: -1 }`.

```json
{
  "_id": "676d1a001122334455669701",
  "actorUserId": "676d1a001122334455667799",
  "actorRole": "moderator",
  "category": "campaign",
  "action": "campaign.approved",
  "targetType": "campaigns",
  "targetId": "676d1a001122334455668001",
  "requestId": "req_01JEXAMPLE123",
  "metadata": { "previousStatus": "pending_approval", "newStatus": "approved" },
  "timestamp": "2026-12-01T08:00:00.000Z"
}
```
