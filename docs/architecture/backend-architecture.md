# SOCIALSYNC – Backend Architecture (Express.js + TypeScript)

**Stack:** Node.js, Express.js, TypeScript, Mongoose ODM  
**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & Backend Foundation Developer

---

## 1. Directory Structure & Responsibilities

```text
backend/
├── src/
│   ├── config/         # env.ts (validated env loader), database.ts (Mongoose connect/disconnect), cors.ts, logger.ts
│   ├── constants/      # enums.ts (roles, statuses, categories), errorCodes.ts, httpStatus.ts, pagination.ts
│   ├── controllers/    # Thin HTTP handlers per module (*.controller.ts) — no heavy business logic
│   ├── middleware/     # authenticate.ts, authorize.ts, requireVerifiedNgo.ts, validate.ts, csrf.ts, rateLimit.ts, sanitize.ts, upload.ts, requestId.ts, errorHandler.ts, notFound.ts
│   ├── models/         # Mongoose schemas & indexes (*.model.ts) — explicit collection names
│   ├── routes/         # index.ts (mounts /api/v1/*) + per-module routers (*.routes.ts)
│   ├── services/       # Core business logic, DB transactions, atomic updates, matching, shortage calc, audit, notifications (*.service.ts)
│   ├── validators/     # Zod schemas for request body/params/query (*.validator.ts)
│   ├── utils/          # apiResponse.ts, apiError.ts, asyncHandler.ts, money.ts, pagination.ts, crypto.ts, slug.ts
│   ├── types/          # express.d.ts (augments req.user, req.requestId), common DTO types
│   ├── app.ts          # Builds Express app (middleware pipeline + routes + error handlers) — testable without listening
│   └── server.ts       # Boots env, connects MongoDB, starts HTTP server, registers graceful shutdown (SIGTERM/SIGINT)
├── .env.example
├── tsconfig.json
└── package.json
```

---

## 2. Backend Request Processing Pipeline

```mermaid
sequenceDiagram
    participant C as Client (Next.js / Postman)
    participant MW as Global Middleware Stack
    participant R as Module Router (/api/v1/*)
    participant A as Auth & RBAC Middleware
    participant V as Zod Validator Middleware
    participant CTRL as Controller
    participant SVC as Service Layer
    participant DB as Mongoose / MongoDB
    participant ERR as Centralized Error Handler

    C->>MW: HTTP Request
    Note over MW: requestId → helmet → cors → json(limit) → cookieParser → sanitize → rateLimit → csrfCheck (mutations)
    MW->>R: Route Match
    R->>A: authenticate → authorize(roles) → requireVerifiedNgo?
    A-->>ERR: 401/403 ApiError (if denied)
    A->>V: validate({ body, params, query })
    V-->>ERR: 400 VALIDATION_ERROR (if invalid)
    V->>CTRL: Execute Controller
    CTRL->>SVC: Call Service Method(validatedDto, actor)
    SVC->>DB: Business Rules + Atomic Ops / Transaction
    DB-->>SVC: Documents / Conflict
    SVC-->>CTRL: Sanitized Response DTO
    CTRL-->>C: sendSuccess() / sendPaginated() JSON Envelope
    ERR-->>C: Standardized Error JSON Envelope
```

---

## 3. Separation of Responsibilities

- **Controllers:** Extract `req.user`, validated `req.body`/`req.params`/`req.query`, invoke one or more service methods, format HTTP response via `sendSuccess()` / `sendPaginated()`. **Never** write complex Mongoose queries or business rules directly inside controllers.
- **Services:** Own all domain invariants:
  - State machine transition validation (campaigns, requests, transfers, requirements).
  - Ownership checks (`ngoProfileId`, `donorId`, `volunteerId`).
  - Money integer checks and reconciliation.
  - Idempotency checks (`donations`).
  - Atomic conditional updates (`volunteer_shifts`, `resource_listings`, `ngo_requirements`).
  - Multi-document MongoDB sessions/transactions where supported.
  - Writing `audit_logs` and dispatching `notifications`.
- **Models:** Pure schema definitions, field validators, explicit `collection` names, `timestamps: true`, and indexes. Keep models free of hidden async side effects.

---

## 4. Centralized Error Handling

All expected failures throw `ApiError`:
- `BadRequestError` (`400`, `BAD_REQUEST`)
- `ValidationError` (`400`, `VALIDATION_ERROR`, with field `details[]`)
- `UnauthorizedError` (`401`, `UNAUTHENTICATED` / `INVALID_TOKEN` / `TOKEN_EXPIRED`)
- `ForbiddenError` (`403`, `FORBIDDEN` / `ACCOUNT_SUSPENDED` / `NGO_NOT_VERIFIED`)
- `NotFoundError` (`404`, `NOT_FOUND`)
- `ConflictError` (`409`, `CONFLICT` / `DUPLICATE_KEY` / `INVALID_STATUS_TRANSITION` / `CAPACITY_EXCEEDED` / `OVER_FULFILLMENT` / `IDEMPOTENCY_CONFLICT`)
- `TooManyRequestsError` (`429`, `RATE_LIMIT_EXCEEDED`)

`errorHandler.ts` also maps:
- Mongoose `CastError` → `400 INVALID_ID`
- Mongoose `ValidationError` → `400 VALIDATION_ERROR`
- MongoDB duplicate key (`code: 11000`) → `409 DUPLICATE_KEY`
- Unknown errors → `500 INTERNAL_SERVER_ERROR` (hides stack trace in production, logs full context internally with `requestId`).

---

## 5. Logging & Observability

- Every request receives a correlation `requestId` (`X-Request-Id` echoed in response headers and JSON `meta.requestId`).
- Structured JSON logs via `pino` (or `winston`): `timestamp`, `level`, `requestId`, `method`, `path`, `statusCode`, `durationMs`, `userId?`, `role?`.
- Sensitive keys (`password`, `passwordHash`, `cookie`, `authorization`, `csrf`, `resetToken`, `refreshToken`) are redacted automatically.
- Health endpoint `GET /api/v1/health` exposes server status, uptime, and Mongoose `readyState` without leaking credentials or internal topology.
