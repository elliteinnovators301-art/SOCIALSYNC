# SOCIALSYNC – System Architecture

**Pattern:** Three-Layer Modular Monolith  
**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & System Architect

---

## 1. Architectural Overview

SOCIALSYNC uses a **modular monolithic architecture** split cleanly into two deployable applications (`frontend/` and `backend/`) backed by one primary database (**MongoDB**). This balances clear domain boundaries for five developers with operational simplicity (no distributed tracing, service mesh, or cross-service network latency in v1).

---

## 2. Three Major Architectural Layers

### Layer 1 – Presentation Layer (`frontend/`)
- **Stack:** Next.js (App Router), React, TypeScript, Tailwind CSS.
- **Responsibilities:** Landing pages, auth screens, role-specific dashboards (`(ngo)`, `(donor)`, `(volunteer)`, `(moderator)`), campaign/donation/volunteer/reporting interfaces, Need-to-Action dashboard, surplus resource marketplace, client-side UX validation, and loading/empty/error states.
- **Security Boundary:** Presentation only. Route guards improve UX; Express enforces all authorization.

### Layer 2 – Application Layer (`backend/`)
- **Stack:** Node.js, Express.js, TypeScript, Mongoose ODM.
- **Responsibilities:** REST routing (`/api/v1/`), authentication (`HttpOnly` JWT cookies), CSRF & origin checks, RBAC & ownership authorization, Zod input validation, domain business logic (campaigns, sandbox donations, volunteer scheduling, reporting, Need-to-Action engines, moderation, consent, notifications, audit logging), centralized error handling, and security headers.
- **Internal Structure:** Strict module-scoped layered pipeline:
  `Route -> Auth/RBAC/Validation Middleware -> Controller -> Service -> Mongoose Model -> MongoDB`

### Layer 3 – Data Layer (`MongoDB`)
- **Stack:** MongoDB (Atlas replica set in production; local replica set/Atlas dev cluster recommended for multi-document transactions).
- **Responsibilities:** Persistent storage of 21 normalized-reference collections covering users, NGO/volunteer profiles, campaigns, donations, volunteering, updates/expenses/reports, requirements, contributions, resources/requests/transfers, fulfillments, notifications, consent records, and immutable audit logs.

---

## 3. High-Level System Architecture Diagram

*(Canonical diagram source: [system-architecture.mmd](../diagrams/system-architecture.mmd))*

```mermaid
flowchart TB
    Users["Users: NGO Admin, Donor, Volunteer, Moderator, Guest"]

    subgraph Layer1 ["Layer 1: Presentation Layer (Next.js App Router)"]
        PublicUI["Public Routes (Landing, Campaigns, Transparency, Needs)"]
        AuthUI["Auth Routes (Login, Register, Password Reset)"]
        RoleDashboards["Role Dashboards (NGO, Donor, Volunteer, Moderator)"]
        ApiClient["Shared API Client (Credentials + CSRF Header)"]
    end

    subgraph Layer2 ["Layer 2: Application Layer (Express.js Modular Monolith)"]
        SecMW["Security Middleware (Helmet, CORS, Rate Limit, CSRF, Sanitizer)"]
        AuthMW["Auth & RBAC Middleware (JWT Cookie Verify + Ownership)"]
        ValMW["Validation Middleware (Zod Schemas)"]
        Modules["Domain Modules: Auth/Users | Campaigns/Reports | Donations | Volunteers | Need-to-Action | Moderation/Consent/Audit"]
        Services["Shared Services: AuditLogger, Notifications, Consent, ShortageCalc, RuleMatcher"]
        ErrMW["Centralized Error Handler & Structured Logger"]
    end

    subgraph Layer3 ["Layer 3: Data Layer (MongoDB + Mongoose ODM)"]
        CoreDB[("Core Collections: users, ngo_profiles, volunteer_profiles, campaigns, donations")]
        OpsDB[("Ops Collections: volunteer_opportunities, shifts, registrations, attendance, updates, expenses, impact_reports")]
        N2ADB[("Need-to-Action Collections: ngo_requirements, contributions, resource_listings, requests, transfers, fulfillments")]
        GovDB[("Governance Collections: notifications, consent_records, audit_logs")]
    end

    FileStore["File Storage Abstraction (Local dev / Cloud object store prod)"]

    Users --> PublicUI & AuthUI & RoleDashboards
    PublicUI & AuthUI & RoleDashboards --> ApiClient
    ApiClient -->|"HTTPS JSON /api/v1/* + HttpOnly Cookies"| SecMW
    SecMW --> AuthMW --> ValMW --> Modules
    Modules --> Services
    Modules --> ErrMW
    Modules --> CoreDB & OpsDB & N2ADB & GovDB
    Services --> GovDB
    Modules -->|"Validated Uploads & Signed Access"| FileStore
```

---

## 4. Layer Communication Rules

1. **Browser → Next.js:** Serves React UI assets/pages via Next.js App Router (Server Components for public shell/SEO where helpful; Client Components for authenticated interactive dashboards).
2. **Frontend → Backend:** All mutations and data fetches go exclusively through `frontend/src/lib/apiClient.ts` to `NEXT_PUBLIC_API_BASE_URL` (`/api/v1/*`) using `credentials: 'include'` and `X-CSRF-Token` for state-changing requests.
3. **Backend → MongoDB:** Only Mongoose models and service methods inside `backend/src/` interact with MongoDB. Frontend never accesses the database directly.
4. **Module → Module (inside backend):** Modules communicate via exported **service interfaces**, not by coupling controllers or writing into foreign collections ad hoc.

---

## 5. Future Scalability Path

Because every domain module is cleanly isolated behind service boundaries:
- Read-heavy public endpoints (`campaigns`, `shortages`, `transparency`) can later add a Redis caching layer without changing API contracts.
- Compute-heavy or async workloads (`notifications`, email dispatch, bulk matching notifications) can later move to a background job queue (e.g., BullMQ) while keeping the core Express API intact.
- Uploaded media moves behind a pluggable `StorageProvider` interface (local disk in dev, S3-compatible object storage in production).
