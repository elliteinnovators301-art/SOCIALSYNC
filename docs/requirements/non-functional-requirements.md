# SOCIALSYNC – Non-Functional Requirements

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & System Architect

---

## 1. Security Requirements

| ID | Category | Requirement | Target / Verification |
|---|---|---|---|
| NFR-SEC-001 | Password Storage | Hash all passwords with `bcrypt` (cost factor `>= 12`). Never store or log plaintext passwords. | Verified by unit tests & code review. |
| NFR-SEC-002 | Authentication | Short-lived JWT access token (`15m`) + rotated refresh token (`7d`) stored as SHA-256 hash server-side in `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookies. | Header/cookie audit via Postman & browser DevTools. |
| NFR-SEC-003 | CSRF Protection | Double-submit token (`socialsync_csrf` cookie + `X-CSRF-Token` header) plus strict `Origin` check on all state-changing routes. | Verified via negative integration tests. |
| NFR-SEC-004 | Authorization | Least-privilege RBAC and ownership validation on **every** protected Express route. Never trust client-supplied roles or owner IDs. | Cross-role & cross-tenant integration tests. |
| NFR-SEC-005 | Input Validation | Validate body, params, and query via `zod` (or `joi`) middleware before controllers execute. Reject unknown fields or strip cleanly. | Negative validation test suite. |
| NFR-SEC-006 | NoSQL Injection Prevention | Reject/sanitize MongoDB operator keys (`$`, `.`) via request sanitization and strict typed schema validation. | Automated test payloads with `$ne`, `$gt`. |
| NFR-SEC-007 | Rate Limiting | Global rate limit on `/api/v1/` (e.g., 100 req/min/IP) and stricter limits on auth routes (e.g., 10 req/15 min/IP) and donation/registration endpoints. | Middleware configuration check. |
| NFR-SEC-008 | Secure Headers & CORS | Use `helmet` headers and allow-listed CORS origins with `credentials: true` matching frontend origin only. | HTTP response header verification. |
| NFR-SEC-009 | File Upload Security | Validate MIME type via magic bytes, restrict allowed extensions (`.jpg`, `.jpeg`, `.png`, `.webp`, `.pdf`), enforce size caps (5 MB images, 10 MB PDFs), rename files server-side with UUID, block path traversal, enforce access checks for private receipts. | Upload validation test cases. |
| NFR-SEC-010 | Privacy & Secrets | Zero hardcoded secrets; `.env` gitignored; redact PII/tokens/passwords from logs and error responses. | Static review & secret scanning. |
| NFR-SEC-011 | Auditability | Immutable `audit_logs` for auth failures, moderation decisions, status changes, financial records/reversals, resource transfers, and fulfillments. | Integration tests asserting log creation. |

---

## 2. Data Integrity & Consistency

| ID | Category | Requirement |
|---|---|---|
| NFR-DAT-001 | Monetary Precision | Store all monetary values as **integer minor currency units** (`paise`, `cents`) paired with explicit ISO 4217 `currency` code. Never use IEEE 754 floating-point values. |
| NFR-DAT-002 | Idempotency | Donation simulation requires/supports idempotency keys enforced by unique index on `(donorId, idempotencyKey)`. |
| NFR-DAT-003 | Concurrency Control | Prevent volunteer shift overbooking, resource over-allocation, and requirement over-fulfillment via atomic conditional updates (`findOneAndUpdate` with guard filters) and MongoDB multi-document transactions (replica set / Atlas). |
| NFR-DAT-004 | Referential Integrity | Since MongoDB does not enforce SQL foreign keys, service-layer checks validate existence & ownership of referenced `ObjectId`s prior to write, and soft-delete/archival prevents orphaned history. |
| NFR-DAT-005 | Audit History | Financial transactions, moderation decisions, fulfillment events, and consent changes are append-only or compensating-reversal records—never silently overwritten. |

---

## 3. Performance & Scalability

| ID | Category | Target |
|---|---|---|
| NFR-PRF-001 | API Latency | Standard read endpoints p95 `< 300 ms` under normal local/staging load; complex aggregations/matching p95 `< 800 ms`. |
| NFR-PRF-002 | Pagination | All collection listing endpoints must paginate (`default limit: 20`, `max limit: 100`) to avoid unbounded queries. |
| NFR-PRF-003 | Database Indexing | Compound and unique indexes defined for every hot query filter, sort key, and uniqueness rule (see `docs/database/indexing-and-consistency.md`). |
| NFR-PRF-004 | Modular Monolith Readiness | Strict layered boundaries (`routes -> middleware -> controllers -> services -> models`) allow extracting hot modules (e.g., matching or notifications) in the future without rewriting domain logic. |

---

## 4. Reliability, Availability & Recoverability

| ID | Category | Requirement |
|---|---|---|
| NFR-REL-001 | Health Check | `GET /api/v1/health` reports service uptime and MongoDB connection readiness for hosting probes. |
| NFR-REL-002 | Graceful Shutdown | Express handles `SIGTERM`/`SIGINT` cleanly, closing HTTP server and Mongoose connection pool. |
| NFR-REL-003 | Centralized Error Handling | Consistent JSON error envelope with `requestId`; internal stack traces hidden when `NODE_ENV=production`. |
| NFR-REL-004 | Backup Strategy | Production MongoDB Atlas automated daily snapshots + point-in-time recovery (where tier supports). |

---

## 5. Maintainability, Usability & Portability

| ID | Category | Requirement |
|---|---|---|
| NFR-MNT-001 | TypeScript Strict Mode | Frontend and backend use TypeScript with `strict: true`; avoid `any` in public interfaces and DTOs. |
| NFR-MNT-002 | Separation of Concerns | Next.js (`frontend/`) and Express (`backend/`) remain independent apps communicating solely via documented `/api/v1/` REST contracts. |
| NFR-MNT-003 | Code & API Consistency | Shared naming conventions, ESLint/Prettier formatting, uniform API response format, and PR code review rules. |
| NFR-USA-001 | Responsive Design | All dashboards and public pages must work cleanly on mobile (`>= 360px`), tablet (`>= 768px`), and desktop (`>= 1280px`). |
| NFR-USA-002 | Accessibility | Semantic HTML, proper form labels, keyboard navigation, sufficient contrast, clear loading/empty/error states (WCAG 2.1 AA baseline goal). |
| NFR-USA-003 | Windows Developer Ergonomics | Local setup documentation tested for Windows (PowerShell + Node.js + npm + VS Code + MongoDB/Atlas). |
| NFR-COM-001 | Transparency & Honesty | Explicitly label donation flows as **Sandbox Simulation** and matching engine as **Explainable Rule-Based Matching**. |
