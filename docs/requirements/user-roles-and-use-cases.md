# SOCIALSYNC – User Roles, Permission Matrix & Use Cases

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & System Architect

---

## 1. User Roles

| Role Key | Display Name | Description | Account Onboarding |
|---|---|---|---|
| `ngo_admin` | NGO Admin | Representative managing an NGO's profile, campaigns, volunteer opportunities/shifts, expenses, impact reports, requirements, and surplus resources. | Self-register; linked `NGOProfile` starts as `verificationStatus: 'pending'` until Moderator verifies. |
| `donor` | Donor | Individual or organization contributing via sandbox donations to campaigns and fulfilling NGO material/monetary requirements. | Self-register; active immediately upon email/account activation. |
| `volunteer` | Volunteer | Individual offering skills, availability, and time by registering for NGO volunteer shifts and receiving rule-based opportunity matches. | Self-register; creates `VolunteerProfile` for matching & registration. |
| `moderator` | Moderator | Platform trust, safety, and governance administrator reviewing NGOs, campaigns, flagged content, compliance reports, and user account statuses. | **Cannot self-register.** Seeded/provisioned via controlled admin bootstrap process. |

*(Unauthenticated visitors are referred to as **Guest / Public** and can view public landing pages, approved/active/completed campaigns, public transparency dashboards, and active public shortages.)*

---

## 2. Comprehensive Role Permission Matrix

Legend:
- **✅ Yes** – Permitted globally for the role.
- **🔒 Own** – Permitted **only** for resources owned by this user / their `ngoProfileId`.
- **👁 Public** – Read-only access to public, non-PII / consented fields only.
- **❌ No** – Strictly denied (`403 FORBIDDEN`).

| Capability | Public | Donor | Volunteer | NGO Admin | Moderator |
|---|---|---|---|---|---|
| **User & Profile Management** | | | | | |
| Register (`donor`, `volunteer`, `ngo_admin`) | ✅ Yes | — | — | — | — |
| View / update own user profile | ❌ No | 🔒 Own | 🔒 Own | 🔒 Own | 🔒 Own |
| View another user's public summary | 👁 Public | 👁 Public | 👁 Public | 👁 Public | ✅ Yes |
| Suspend / activate / deactivate user accounts | ❌ No | ❌ No | ❌ No | ❌ No | ✅ Yes |
| Verify NGO organization profiles | ❌ No | ❌ No | ❌ No | ❌ No | ✅ Yes |
| **Campaign Management** | | | | | |
| Browse `active` / `completed` campaigns | 👁 Public | ✅ Yes | ✅ Yes | ✅ Yes | ✅ Yes |
| View `draft` / `pending_approval` / `rejected` campaigns | ❌ No | ❌ No | ❌ No | 🔒 Own | ✅ Yes |
| Create campaign (`draft`) | ❌ No | ❌ No | ❌ No | ✅ Yes | ❌ No |
| Edit campaign details | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Submit campaign for approval | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Approve / reject campaign | ❌ No | ❌ No | ❌ No | ❌ No | ✅ Yes |
| Delete `draft` / cancel campaign | ❌ No | ❌ No | ❌ No | 🔒 Own | ✅ Yes (cancel) |
| **Donations (Sandbox)** | | | | | |
| Make sandbox donation (incl. anonymous) | ❌ No | ✅ Yes | ❌ No* | ❌ No* | ❌ No |
| View own donation history | ❌ No | 🔒 Own | ❌ No | ❌ No | ❌ No |
| View campaign donations (anonymous masked) | ❌ No | ❌ No | ❌ No | 🔒 Own (masked) | ✅ Yes (audit) |
| Record compensating donation reversal | ❌ No | ❌ No | ❌ No | ❌ No | ✅ Yes |
| **Volunteer Management** | | | | | |
| Create / update volunteer profile | ❌ No | ❌ No | 🔒 Own | ❌ No | ❌ No |
| Browse open volunteer opportunities & shifts | 👁 Public | ✅ Yes | ✅ Yes | ✅ Yes | ✅ Yes |
| Create / edit opportunities & shifts | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Register / cancel shift registration | ❌ No | ❌ No | 🔒 Own | ❌ No | ❌ No |
| View shift registrations list | ❌ No | ❌ No | 🔒 Own only | 🔒 Own (shift) | ✅ Yes |
| Record volunteer attendance | ❌ No | ❌ No | ❌ No | 🔒 Own (shift) | ❌ No |
| **Progress, Expense & Impact Reporting** | | | | | |
| View published updates, impact reports & transparency totals | 👁 Public | ✅ Yes | ✅ Yes | ✅ Yes | ✅ Yes |
| Post campaign progress updates | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Create / void campaign expense records | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Publish impact report (consent verified) | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| **Need-to-Action Intelligence System** | | | | | |
| Publish / edit NGO requirements | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Browse requirements & active shortages | 👁 Public | ✅ Yes | ✅ Yes | ✅ Yes | ✅ Yes |
| Contribute toward a requirement | ❌ No | ✅ Yes | ❌ No | ❌ No | ❌ No |
| View rule-based volunteer matches | ❌ No | ❌ No | 🔒 Own matches | 🔒 Own reqs | ✅ Yes |
| Publish surplus resource listings | ❌ No | ❌ No | ❌ No | 🔒 Own | ❌ No |
| Request surplus resources from other NGOs | ❌ No | ❌ No | ❌ No | ✅ Yes (non-own) | ❌ No |
| Accept / reject incoming resource requests | ❌ No | ❌ No | ❌ No | 🔒 Own listing | ❌ No |
| Schedule / update resource transfer status | ❌ No | ❌ No | ❌ No | 🔒 Source/Dest | ✅ Yes (override) |
| Record requirement fulfillment verification | ❌ No | ❌ No | ❌ No | 🔒 Own req | ✅ Yes (verify/dispute) |
| **Moderation, Consent & Audit** | | | | | |
| Submit content/campaign report flag | ❌ No | ✅ Yes | ✅ Yes | ✅ Yes | ✅ Yes |
| Review & resolve flags / moderation queue | ❌ No | ❌ No | ❌ No | ❌ No | ✅ Yes |
| Manage own consent records | ❌ No | 🔒 Own | 🔒 Own | 🔒 Own | 🔒 Own |
| Record beneficiary consent for campaign/report | ❌ No | ❌ No | ❌ No | 🔒 Own | ✅ Yes (audit) |
| View audit logs | ❌ No | ❌ No | ❌ No | ❌ No | ✅ Yes |
| Manage own notifications | ❌ No | 🔒 Own | 🔒 Own | 🔒 Own | 🔒 Own |

*\*Note: Multi-role support is intentionally kept single-role-per-account for v1 simplicity. A person who wants to act as both Donor and Volunteer creates separate accounts in v1; future ADR may expand `role` to `roles[]` if needed.*

---

## 3. High-Level Use Case Diagram

```mermaid
flowchart LR
    Guest([Guest / Public])
    Donor([Donor])
    Volunteer([Volunteer])
    NGO([NGO Admin])
    Mod([Moderator])

    subgraph SOCIALSYNC ["SOCIALSYNC Platform"]
        UC1["Browse Campaigns & Transparency Dashboard"]
        UC2["Browse Active Shortages & Needs"]
        UC3["Register / Login / Manage Profile & Consent"]
        UC4["Make Sandbox / Anonymous Donation"]
        UC5["Contribute to NGO Requirement"]
        UC6["Manage Volunteer Profile & Skills"]
        UC7["Browse & Register for Shifts"]
        UC8["Create & Manage Campaigns"]
        UC9["Publish Updates, Expenses & Impact Reports"]
        UC10["Manage Opportunities, Shifts & Attendance"]
        UC11["Publish Requirements & Verify Fulfillments"]
        UC12["List, Request & Transfer Surplus Resources"]
        UC13["Run Rule-Based Volunteer Matching"]
        UC14["Verify NGOs & Moderate Campaigns"]
        UC15["Manage Account Status & Audit Logs"]
    end

    Guest --> UC1
    Guest --> UC2
    Guest --> UC3

    Donor --> UC1
    Donor --> UC2
    Donor --> UC3
    Donor --> UC4
    Donor --> UC5

    Volunteer --> UC1
    Volunteer --> UC2
    Volunteer --> UC3
    Volunteer --> UC6
    Volunteer --> UC7
    Volunteer --> UC13

    NGO --> UC3
    NGO --> UC8
    NGO --> UC9
    NGO --> UC10
    NGO --> UC11
    NGO --> UC12
    NGO --> UC13

    Mod --> UC1
    Mod --> UC14
    Mod --> UC15
```

---

## 4. Ownership Verification Rules

Every route marked `🔒 Own` must execute an explicit ownership check in the **service layer** (or resource authorization middleware):

- **Campaign-scoped resources** (`campaigns`, `campaign_updates`, `campaign_expenses`, `impact_reports`): verify `campaign.ngoProfileId.equals(req.user.ngoProfileId)`.
- **Volunteer opportunity/shift resources** (`volunteer_opportunities`, `volunteer_shifts`, `attendance`): verify `opportunity.ngoProfileId.equals(req.user.ngoProfileId)`.
- **Requirement & fulfillment resources** (`ngo_requirements`, `requirement_fulfillments`): verify `requirement.ngoProfileId.equals(req.user.ngoProfileId)`.
- **Resource redistribution**:
  - Edit/withdraw listing & accept/reject request: `listing.ownerNgoProfileId.equals(req.user.ngoProfileId)`.
  - Request creation: requester must be a verified `ngo_admin` and `requesterNgoProfileId !== listing.ownerNgoProfileId`.
  - Transfer updates: allowed for `sourceNgoProfileId` (`scheduled` -> `in_transit` -> `delivered`) and `destinationNgoProfileId` (`delivered` -> `confirmed`).
- **Donor/Volunteer private records**: verify `record.donorId.equals(req.user.id)` or `record.volunteerId.equals(req.user.id)`.
