# SOCIALSYNC

**Intelligent NGO Resource, Campaign and Impact Management Platform**  
*Connecting Needs. Creating Impact.*

SOCIALSYNC is a collaborative five-member full-stack software engineering project connecting **NGOs, Donors, Volunteers, and Moderators** on a transparent platform featuring a dedicated **Need-to-Action Intelligence System** (need-based contribution matching, explainable rule-based volunteer matching, inter-NGO resource redistribution, dynamic shortage detection, and fulfillment verification).

> **Important Project Disclosures**
> - **Sandbox Donations Only:** All donations are simulated for testing and demonstration. No real money is transferred.
> - **Explainable Rule-Based Matching:** Volunteer and resource matching uses a deterministic, explainable scoring algorithm (0–100) — **not** a trained ML/AI model.

---

## Technology Stack

| Layer | Mandatory Stack |
|---|---|
| **Frontend** (`frontend/`) | Next.js (App Router), React, TypeScript, Tailwind CSS |
| **Backend** (`backend/`) | Node.js, Express.js, TypeScript, REST API (`/api/v1/`), Mongoose ODM, JWT |
| **Database** | MongoDB (local replica set or MongoDB Atlas) |
| **Tooling** | Git, GitHub, Postman, npm, VS Code, `.env`, Mermaid |

---

## Repository Structure

```text
SOCIALSYNC/
├── frontend/                   # Separate Next.js App Router application
├── backend/                    # Separate Express.js modular monolithic API
├── docs/
│   ├── requirements/           # FRs, NFRs, roles, permission matrix & use cases
│   ├── architecture/           # System, component, FE, BE, auth, security, testing, deployment, risks + adr/
│   ├── database/               # 21 MongoDB collections, ER diagram, indexing & consistency
│   ├── api/                    # Complete /api/v1/ REST specifications & conventions
│   ├── workflows/              # All 17 workflows + module diagrams
│   ├── diagrams/               # Canonical standalone .mmd Mermaid diagrams
│   └── team/                   # Team responsibilities, git workflow, coding & integration rules
├── tests/                      # Future unit, integration & E2E suites
├── .github/                    # PR template & repo governance
├── .gitignore
├── CONTRIBUTING.md
├── README.md
└── package.json
```

---

## Five-Member Team Ownership

| Member | Module Focus | Feature Branch |
|---|---|---|
| **Member 1 (Team Lead)** | Architecture, DB design, backend foundation, Auth/RBAC, Moderation, Consent, Audit, Notifications, Integration & Security | `feature/authentication` |
| **Member 2** | Campaign Management, Updates, Expenses, Impact Reporting & Public Transparency | `feature/campaigns` |
| **Member 3** | Sandbox Donation Management, Idempotency, Anonymous Giving & Campaign Total Integration | `feature/donations` |
| **Member 4** | Volunteer Profiles, Opportunities, Shifts, Atomic Capacity & Attendance | `feature/volunteers` |
| **Member 5** | Need-to-Action Intelligence (Modules A–E: Requirements, Contributions, Rule-Based Matching, Redistribution, Shortages, Fulfillment) | `feature/intelligence` |

---

## Windows Local Development Setup Instructions

### Prerequisites
- **Node.js:** v20 LTS or newer (verified environment: Node `v24.16.0`, npm `11.13.0`)
- **Git:** Installed and configured (`git --version`)
- **VS Code:** Recommended with ESLint, Prettier, Tailwind CSS IntelliSense, and Mermaid Preview extensions
- **MongoDB:** Either a free **MongoDB Atlas M0** cluster *(recommended — supports transactions out of the box)* or local MongoDB Community Server configured as a single-node replica set (`--replSet rs0`).
- **Postman:** For testing `/api/v1/` endpoints (with Cookie Jar enabled).

> **Windows PowerShell Note:** If running `npm` triggers a script execution policy error (`npm.ps1 cannot be loaded`), either use `npm.cmd` in PowerShell, switch terminal to Command Prompt, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

### 1. Clone the Repository
```powershell
git clone https://github.com/<your-org>/SOCIALSYNC.git
cd SOCIALSYNC
```

### 2. Configure Environment Variables
Copy the safe example templates and fill in your local values (never commit real `.env` files!):
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Generate a strong local `JWT_ACCESS_SECRET` in PowerShell/Node:
```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 3. Install Dependencies (Once Scaffolds Are Populated by Team)
> **Foundation Status Notice:** This repository currently establishes the **master architecture, documentation, diagrams, folder scaffolding, and environment templates**. Full npm dependencies and functional modules are implemented incrementally on each member's feature branch.

When dependencies are added:
```powershell
# Backend
cd backend
npm.cmd install

# Frontend (separate terminal)
cd ..\frontend
npm.cmd install
```

### 4. Initializing the Apps (For Team Lead Milestone 0)
- **Backend (`backend/`):** Install `express`, `mongoose`, `zod`, `bcrypt`, `jsonwebtoken`, `cookie-parser`, `cors`, `helmet`, `express-rate-limit`, `dotenv`, `pino`, plus TypeScript dev dependencies (`typescript`, `tsx`, `@types/*`).
- **Frontend (`frontend/`):** Initialize Next.js (App Router, TypeScript, Tailwind CSS) preserving `frontend/.env.example` and folder layout in `docs/architecture/frontend-architecture.md`.

### 5. Development Commands & Local URLs
Once Milestone 0 code is merged:
```powershell
# Terminal 1 – Backend API (http://localhost:5000)
cd backend
npm.cmd run dev

# Terminal 2 – Frontend App (http://localhost:3000)
cd frontend
npm.cmd run dev
```

| Service | Local URL |
|---|---|
| Frontend (Next.js) | `http://localhost:3000` |
| Backend API Base (Express) | `http://localhost:5000/api/v1` |
| Backend Health Check | `http://localhost:5000/api/v1/health` |

### 6. Testing APIs with Postman
1. Create a Postman Environment with `baseUrl = http://localhost:5000/api/v1`.
2. Ensure Postman's **Cookie Jar** is enabled for `localhost` so `HttpOnly` auth cookies (`socialsync_access`, `socialsync_refresh`) are persisted automatically.
3. For state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`), read the `socialsync_csrf` cookie in a Postman pre-request script and attach it as the `X-CSRF-Token` header.
4. For `POST /donations`, always include a unique `Idempotency-Key` header (e.g., `{{$guid}}`).

---

## Documentation Quick Links

- [Functional Requirements](./docs/requirements/functional-requirements.md)
- [Non-Functional Requirements](./docs/requirements/non-functional-requirements.md)
- [Roles, Permission Matrix & Use Cases](./docs/requirements/user-roles-and-use-cases.md)
- [System Architecture](./docs/architecture/system-architecture.md)
- [Database Collection Design (21 Collections)](./docs/database/collection-design.md)
- [ER Diagram & Relationships](./docs/database/relationship-design.md)
- [API Overview & Conventions](./docs/api/api-overview.md)
- [Application Workflows (All 17)](./docs/workflows/application-workflows.md)
- [Architecture Decision Records (ADRs)](./docs/architecture/adr/README.md)
- [Team Responsibilities](./docs/team/team-responsibilities.md)
- [Git Workflow](./docs/team/git-workflow.md)
- [Testing Strategy](./docs/architecture/testing-strategy.md)
- [Deployment Architecture](./docs/architecture/deployment-architecture.md)
- [Risks & Mitigations](./docs/architecture/risks-and-mitigations.md)
