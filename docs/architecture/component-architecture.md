# SOCIALSYNC – Component Architecture

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & System Architect

---

## 1. Component Decomposition

SOCIALSYNC organizes both frontend and backend around **domain components** aligned with the five-member team structure so multiple developers can work simultaneously with minimal file collisions.

*(Canonical diagram source: [component-architecture.mmd](../diagrams/component-architecture.mmd))*

```mermaid
flowchart LR
    subgraph FE ["Frontend Components (Next.js)"]
        FE_Shell["Layout & Common UI (Navbar, Sidebar, DataTable, Modal)"]
        FE_Auth["Auth & Profile Forms"]
        FE_Campaign["Campaign Cards, Details & Editor"]
        FE_Donation["Sandbox Donation Form & History"]
        FE_Volunteer["Volunteer Profile, Opportunities & Shift UI"]
        FE_Reports["Expense Ledger, Updates & Impact Reports"]
        FE_N2A["Need-to-Action, ShortageIndicator & Resource Cards"]
        FE_Mod["Moderator Queues & Audit Viewer"]
    end

    subgraph BE ["Backend Modular Services (Express.js)"]
        BE_Auth["Auth / User / RBAC Module (M1)"]
        BE_Gov["Moderation / Consent / Audit / Notifications (M1)"]
        BE_Campaign["Campaign & Lifecycle Module (M2)"]
        BE_Report["Updates / Expenses / Impact Reporting Module (M2)"]
        BE_Donation["Sandbox Donation & Idempotency Module (M3)"]
        BE_Volunteer["Volunteer / Opportunity / Shift / Attendance (M4)"]
        BE_N2A["Need-to-Action Intelligence Module (M5)"]
    end

    FE_Auth --> BE_Auth
    FE_Mod --> BE_Gov
    FE_Campaign --> BE_Campaign
    FE_Reports --> BE_Report
    FE_Donation --> BE_Donation
    FE_Volunteer --> BE_Volunteer
    FE_N2A --> BE_N2A

    BE_Campaign --> BE_Gov
    BE_Report --> BE_Campaign & BE_Gov
    BE_Donation --> BE_Campaign & BE_Gov
    BE_Volunteer --> BE_Campaign & BE_Gov
    BE_N2A --> BE_Campaign & BE_Volunteer & BE_Donation & BE_Gov
```

---

## 2. Need-to-Action Intelligence Internal Component Breakdown (Module 5)

| Sub-Module | Responsibility | Reads From | Writes To |
|---|---|---|---|
| **A. Need-Based Contribution Matching** | Requirement CRUD & donor pledge/contribution intake | `ngo_profiles`, `campaigns`, `users` | `ngo_requirements`, `contributions` |
| **B. Skill-Based Volunteer Matching** | Explainable rule-based scoring engine (0–100) | `ngo_requirements`, `volunteer_opportunities`, `volunteer_profiles` | Read-only ranked results *(zero ML claims)* |
| **C. Resource Redistribution** | Surplus listing, inter-NGO requests, atomic reservation, transfer tracking | `ngo_profiles`, `ngo_requirements` | `resource_listings`, `resource_requests`, `resource_transfers` |
| **D. Dynamic Shortage Detection** | Computes `requiredQuantity - fulfilledQuantity`, severity classification, active feed | `ngo_requirements` | Updates derived `remainingQuantity`, `shortageQuantity`, `shortageSeverity` |
| **E. Requirement Fulfillment Verification** | Records verified fulfillment deltas, prevents over-fulfillment, keeps immutable history | `contributions`, `resource_transfers`, `ngo_requirements` | `requirement_fulfillments`, updates `ngo_requirements` |

---

## 3. Shared Cross-Cutting Components

| Component | Location | Responsibility |
|---|---|---|
| **API Client** | `frontend/src/lib/apiClient.ts` | Base URL, `credentials: 'include'`, CSRF header injection, standardized error parsing, timeout handling. |
| **Auth Context / Hook** | `frontend/src/hooks/useAuth.ts` | Hydrates session from `GET /api/v1/auth/me`, handles login/logout state updates, exposes role helpers. |
| **Response Helper** | `backend/src/utils/apiResponse.ts` | Enforces uniform JSON envelope (`success`, `message`, `data`, `pagination?`, `meta.requestId`). |
| **ApiError Class** | `backend/src/utils/apiError.ts` | Typed operational errors with HTTP status and machine-readable `code`. |
| **Async Wrapper** | `backend/src/utils/asyncHandler.ts` | Catches rejected promises in async controllers and forwards to centralized error middleware. |
| **Money Utility** | `backend/src/utils/money.ts` & `frontend/src/utils/currency.ts` | Safe integer minor-unit arithmetic and locale formatting. |
| **Consent Gate** | `backend/src/services/consent.service.ts` | Verifies active consent prior to exposing donor identity, volunteer directory info, or beneficiary media. |
| **Audit Logger** | `backend/src/services/audit.service.ts` | Appends immutable structured audit events inside or outside MongoDB sessions. |
