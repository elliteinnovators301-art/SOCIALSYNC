# SOCIALSYNC – Coding Standards & Conventions

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. General TypeScript Standards

- Enable `"strict": true` in both `frontend/tsconfig.json` and `backend/tsconfig.json`.
- **Avoid `any`.** Use `unknown` with runtime narrowing (e.g., Zod schemas) or explicit interfaces/types.
- Export shared domain enums/constants from dedicated `constants/` files instead of repeating magic strings.
- Prefer `async/await` over raw `.then()` chains.
- Keep functions focused and cohesive; extract business logic from controllers into `services/`.

---

## 2. Naming Conventions

| Artifact | Convention | Example |
|---|---|---|
| Files (Backend modules) | `kebab-case.<layer>.ts` | `campaign.controller.ts`, `donation.service.ts`, `volunteer-shift.model.ts` |
| Files (Frontend components) | `PascalCase.tsx` | `CampaignCard.tsx`, `ShortageIndicator.tsx` |
| Files (Hooks, utils, services) | `camelCase.ts` or `kebab-case.ts` | `useAuth.ts`, `apiClient.ts`, `formatCurrency.ts` |
| Variables & functions | `camelCase` | `calculateShortage()`, `goalAmountMinor` |
| Types, Interfaces, Classes, Components | `PascalCase` | `ICampaign`, `CreateDonationDto`, `DonationForm` |
| Constants & Enum Keys | `UPPER_SNAKE_CASE` | `CAMPAIGN_STATUS`, `DEFAULT_PAGE_LIMIT` |
| API Routes | `kebab-case`, plural nouns | `/api/v1/volunteer-opportunities`, `/api/v1/campaigns` |
| MongoDB Collection Names | `snake_case`, plural | `ngo_profiles`, `volunteer_shifts`, `audit_logs` |
| MongoDB Field Names | `camelCase` | `totalRaisedMinor`, `ngoProfileId`, `createdAt` |

---

## 3. Backend Layering Rules

1. **Routes (`src/routes/`)**: Mount HTTP method + path + middleware chain (`authenticate`, `authorize`, `validate`, `controller`). Zero business logic.
2. **Validators (`src/validators/`)**: Zod schemas for `body`, `params`, and `query`. Derive TypeScript request DTO types with `z.infer<typeof schema>`.
3. **Controllers (`src/controllers/`)**: Parse validated input, call service method, return response via standardized `sendSuccess()` / `sendPaginated()` helper. Pass errors to `next(err)` (or use `asyncHandler`).
4. **Services (`src/services/`)**: Enforce all business rules, ownership checks, transactions, idempotency, shortage calculations, matching scores, and audit logging. Throw typed `ApiError` subclasses.
5. **Models (`src/models/`)**: Define Mongoose schema, indexes, validation constraints, explicit `collection` name, and timestamps. Avoid heavy cross-collection side effects inside Mongoose hooks.

---

## 4. Frontend Layering Rules

1. **App Router Pages (`src/app/`)**: Thin route components handling metadata, layout, and composition of feature components.
2. **Components (`src/components/`)**:
   - `common/` & `layout/` contain reusable domain-agnostic UI primitives.
   - Feature directories (`campaigns/`, `donations/`, `volunteers/`, etc.) contain domain-specific UI.
3. **Services (`src/services/`)**: All HTTP calls go through `src/lib/apiClient.ts` (never scatter raw `fetch`/`axios` calls in UI components).
4. **UI States**: Every data-driven component must explicitly render **loading**, **empty**, and **error** states.
5. **Security**: Never store JWTs in `localStorage` or `sessionStorage`. Never rely on client-side role checks as security enforcement.
6. **Money Formatting**: Always render monetary fields via a shared `formatMoney(amountMinor, currency)` utility using `Intl.NumberFormat`.

---

## 5. Error Handling & Logging

- Use typed `ApiError` codes (e.g., `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `IDEMPOTENCY_CONFLICT`, `CAPACITY_EXCEEDED`).
- Never swallow errors silently with empty `catch {}` blocks.
- Use structured logger (`pino` or `winston`) instead of raw `console.log` in backend code.
- Redact `password`, `passwordHash`, `authorization`, `cookie`, `token`, `resetToken` before logging.
