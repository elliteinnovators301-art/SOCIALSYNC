# SOCIALSYNC – Frontend Architecture (Next.js App Router)

**Stack:** Next.js, React, TypeScript, Tailwind CSS  
**Document Version:** 1.0.0  
**Owner:** Member 1 (shared foundation) + All Members (domain views)

---

## 1. Directory Structure & Responsibilities

```text
frontend/
├── public/                     # Static assets (logo, fallback illustrations, icons)
├── src/
│   ├── app/                    # Next.js App Router (route groups do NOT affect URL)
│   │   ├── (public)/           # Public SEO-friendly pages (/, /campaigns, /campaigns/[id], /transparency, /needs)
│   │   ├── (auth)/             # Auth screens (/login, /register, /forgot-password, /reset-password)
│   │   ├── (ngo)/ngo/          # NGO Admin portal (/ngo/dashboard, /campaigns, /volunteers, /reports, /requirements, /resources)
│   │   ├── (donor)/donor/      # Donor portal (/donor/dashboard, /donations, /requirements)
│   │   ├── (volunteer)/volunteer/ # Volunteer portal (/volunteer/dashboard, /profile, /opportunities, /history)
│   │   ├── (moderator)/moderator/ # Moderator portal (/moderator/dashboard, /campaigns, /ngos, /reports, /audit-logs)
│   │   ├── layout.tsx          # Root layout (fonts, AuthProvider, ToastProvider, Theme)
│   │   └── globals.css         # Tailwind directives & CSS design tokens
│   ├── components/
│   │   ├── common/             # ProgressBar, DataTable, Modal, LoadingState, ErrorMessage, Badge, Pagination, EmptyState
│   │   ├── layout/             # Navbar, Footer, Sidebar, DashboardLayout, NotificationPanel
│   │   ├── campaigns/          # CampaignCard, CampaignDetails, CampaignForm, CampaignStatusBadge
│   │   ├── donations/          # DonationForm, SandboxNoticeBanner, DonationHistoryTable, ReceiptModal
│   │   ├── volunteers/         # VolunteerCard, OpportunityCard, ShiftList, AttendanceTable, SkillTagInput
│   │   ├── reports/            # ExpenseForm, ExpenseTable, UpdateFeed, ImpactReportView, FinancialSummaryCards
│   │   ├── requirements/       # RequirementCard, RequirementForm, ShortageIndicator, MatchScoreBreakdown, FulfillmentPanel
│   │   └── resources/          # ResourceCard, ResourceListingForm, ResourceRequestModal, TransferStatusTracker
│   ├── hooks/                  # useAuth, usePagination, useDebounce, useNotifications, useApiQuery
│   ├── services/               # Typed domain API wrappers (authApi, campaignApi, donationApi, volunteerApi, ...)
│   ├── lib/                    # apiClient.ts, csrf.ts, env.ts, validators/ (shared client form schemas)
│   ├── types/                  # Domain interfaces matching backend API DTOs (never duplicate Mongoose internals)
│   ├── utils/                  # formatCurrency, formatDate, statusLabels, cn (class merge helper)
│   └── constants/              # enums.ts, routes.ts, navigation.ts (role sidebar configs)
├── .env.example
├── next.config.ts
├── tsconfig.json
└── package.json
```

---

## 2. Reusable Core Component Inventory

| Component | Category | Key Props / Purpose |
|---|---|---|
| `Navbar` | layout | Public/authenticated header, role navigation links, `NotificationPanel` trigger, profile menu. |
| `Footer` | layout | Branding, links, sandbox disclaimer, privacy/consent links. |
| `Sidebar` | layout | Role-aware dashboard navigation menu (responsive drawer on mobile). |
| `DashboardLayout` | layout | Composes `Sidebar` + top bar + main content slot + role UX guard. |
| `NotificationPanel` | layout | Dropdown/drawer fetching user notifications with mark-as-read action. |
| `CampaignCard` | campaigns | Image, category, NGO verified badge, `ProgressBar`, goal/raised formatted currency, deadline. |
| `CampaignDetails` | campaigns | Full campaign view, updates tab, transparency tab, donation CTA, linked requirements. |
| `DonationForm` | donations | Amount input (converts display units -> integer minor units safely), currency, anonymous toggle, sandbox outcome selector (`success`/`failure`), idempotency key per submission attempt. |
| `VolunteerCard` | volunteers | Volunteer summary (consent-aware), skills tags, availability, optional match `scoreBreakdown`. |
| `RequirementCard` | requirements | Quantity progress, `ShortageIndicator`, priority badge, deadline, contribute action. |
| `ResourceCard` | resources | Surplus quantity available, condition, expiry, owning NGO, request button. |
| `ShortageIndicator` | requirements | Visual pill + severity label (`critical`, `high`, `medium`, `low`, `fulfilled`). |
| `ProgressBar` | common | Accessible (`role="progressbar"`) funding/fulfillment bar capped at 100%. |
| `DataTable` | common | Generic typed table with server-side pagination, sorting, empty/loading slots. |
| `Modal` | common | Accessible dialog with focus trap, Escape close, confirm/cancel actions. |
| `LoadingState` | common | Skeleton cards, table shimmer, inline spinner. |
| `ErrorMessage` | common | Normalized error alert displaying friendly message + optional `requestId`. |

---

## 3. API Communication Architecture

- Centralized `apiClient` (`src/lib/apiClient.ts`) wraps `fetch`:
  - Base URL from `NEXT_PUBLIC_API_BASE_URL` (e.g., `http://localhost:5000/api/v1`).
  - Always sends `credentials: 'include'` so `HttpOnly` auth cookies are attached.
  - Reads readable `socialsync_csrf` cookie and attaches `X-CSRF-Token` header on `POST`, `PUT`, `PATCH`, `DELETE`.
  - Parses standardized JSON envelope (`success`, `message`, `data`, `error`, `pagination`, `meta`).
  - On `401 UNAUTHENTICATED`, attempts a **single** deduplicated `POST /api/v1/auth/refresh` call before retrying once; if refresh fails, clears client auth state and redirects to `/login`.
  - Maps network failures, timeouts (`AbortController`, e.g., 15s), and server errors to typed `ApiClientError`.

---

## 4. State Management, Forms & Validation

- **Server State:** Custom hooks (`useApiQuery`) or TanStack Query (optional approved addition) for caching, refetching, pagination, and request deduplication.
- **Auth State:** React Context (`AuthProvider` + `useAuth`) initialized from `GET /api/v1/auth/me`. Never stores JWTs in `localStorage`.
- **Form Validation:** `react-hook-form` + `zod` (recommended) displaying inline field errors matching backend `error.details[]` (`{ field, message }`).
- **Role-Based Page Access:** Route-group layouts check `useAuth()` and redirect unauthorized visitors to `/login` or `/unauthorized` **for UX only**. All sensitive data is protected by Express backend authorization.

---

## 5. UI States & Responsive Design

- Every async screen handles **4 explicit states:** `Loading`, `Success`, `Empty`, `Error`.
- Mobile-first Tailwind CSS breakpoints (`sm:640`, `md:768`, `lg:1024`, `xl:1280`).
- Tables scroll horizontally inside responsive containers or switch to card layouts on narrow viewports.
- **Mandatory UI Labels:** Sandbox donation screens display a persistent *"Sandbox Simulation – No real money is transferred"* banner; matching results display *"Explainable Rule-Based Match Score"*.
