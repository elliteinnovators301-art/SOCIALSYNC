# SOCIALSYNC – Security Architecture

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & Security Architect

---

## 1. Threat Model & Defense-in-Depth Summary

| Layer | Security Control | Mitigation Target |
|---|---|---|
| **Transport** | HTTPS/TLS enforced in production + HSTS via `helmet` | Eavesdropping, MITM, cookie theft |
| **Browser / API Boundary** | Strict CORS allow-list (`credentials: true`), `SameSite=Lax`, double-submit CSRF token + `Origin` check | CSRF, unauthorized cross-origin calls |
| **Headers** | `helmet` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, CSP baseline, `Referrer-Policy`) | Clickjacking, MIME sniffing, XSS hardening |
| **Abuse Protection** | `express-rate-limit` (stricter on `/auth/*`, `/donations`, `/forgot-password`) | Brute force, credential stuffing, spam |
| **Authentication** | `bcrypt` (cost 12), short-lived `HttpOnly` JWT, hashed rotating refresh tokens, tokenVersion revocation | Password cracking, XSS token theft, session replay |
| **Authorization** | Server-side RBAC + ownership checks + `requireVerifiedNgo` + least-privilege DTO projection | IDOR, privilege escalation, cross-NGO tampering |
| **Input & Query Safety** | Zod strict validation, strip/reject Mongo operator keys (`$`, `.`), explicit `ObjectId` format checks, payload size cap (`1mb`) | NoSQL injection, mass assignment, DoS |
| **File Uploads** | Magic-byte MIME verification, allow-listed extensions (`.jpg`, `.jpeg`, `.png`, `.webp`, `.pdf`), size caps (5 MB img / 10 MB PDF), UUID filenames, no inline scriptable SVG/HTML, access-controlled downloads for receipts | Malware upload, path traversal, stored XSS, PII leak |
| **Privacy & Consent** | Explicit `ConsentRecord` checks, anonymous donation masking, non-PII beneficiary aggregation, field projection excluding secrets | Unauthorized PII disclosure |
| **Secrets & Config** | Environment variables validated at boot via Zod; `.env` gitignored; `.env.example` placeholders only | Credential leakage |
| **Observability** | Append-only `audit_logs`, structured redacted logs with `requestId`, hidden stack traces in prod | Undetected tampering, sensitive log leaks |

---

## 2. CSRF Protection Specification

Because authentication uses cookies (`socialsync_access`, `socialsync_refresh`), every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) except `/api/v1/auth/login`, `/api/v1/auth/register`, and `/api/v1/auth/forgot-password` must pass:
1. **Origin / Referer check:** Verify `Origin` header (when present) matches configured `ALLOWED_ORIGINS`.
2. **Double-submit token check:** Verify `req.headers['x-csrf-token']` matches `req.cookies['socialsync_csrf']` using constant-time comparison (`crypto.timingSafeEqual`).

---

## 3. Sensitive Data & Field Projection Rules

The following fields must **never** appear in API responses or logs:
- `users.passwordHash`
- `users.refreshSessions`
- `users.passwordResetTokenHash`
- `users.passwordResetExpiresAt`
- Private email/phone/address of donors on public or campaign feeds
- Identity of donors when `donations.isAnonymous === true` (masked as `{ displayName: 'Anonymous Donor' }` outside the donor's own history and authorized moderator audit views)
- Private contact details of volunteers unless `volunteer_profiles.isPublicDirectoryVisible === true` and active `ConsentRecord` exists
- Unconsented beneficiary names, photos, or identifying details
- Raw financial receipt URLs containing sensitive bank data (served only to owning NGO Admin & Moderator via signed/authenticated route)

---

## 4. File Upload Validation Rules

| Upload Category | Allowed MIME Types | Max Size | Access Policy |
|---|---|---|---|
| Campaign Cover / Gallery Images | `image/jpeg`, `image/png`, `image/webp` | 5 MB per file (max 5/campaign) | Public read (for approved/active/completed campaigns) |
| Progress Update / Impact Photos | `image/jpeg`, `image/png`, `image/webp` | 5 MB per file | Public read **only if** linked consent verified where people are identifiable |
| Expense Receipts | `application/pdf`, `image/jpeg`, `image/png` | 10 MB | Authenticated **owning NGO Admin & Moderator only** |
| Fulfillment Supporting Evidence | `application/pdf`, `image/jpeg`, `image/png`, `image/webp` | 10 MB | Owning NGO Admin, Moderator (public summary excludes PII) |
| NGO Registration Verification Docs | `application/pdf`, `image/jpeg`, `image/png` | 10 MB | Owning NGO Admin & Moderator **only** |

*Reject `.svg`, `.html`, `.js`, `.exe`, double extensions, and mismatched MIME magic bytes.*

---

## 5. Audit Logging Events

Minimum mandatory events recorded in `audit_logs`:
- `auth.register`, `auth.login`, `auth.login_failed`, `auth.logout`, `auth.password_reset`, `auth.refresh_reuse_detected`
- `user.status_changed`, `ngo.verification_updated`
- `campaign.created`, `campaign.submitted`, `campaign.approved`, `campaign.rejected`, `campaign.cancelled`
- `donation.succeeded`, `donation.failed`, `donation.reversed`
- `volunteer.shift_registered`, `volunteer.shift_cancelled`, `volunteer.attendance_recorded`
- `expense.created`, `expense.voided`, `report.published`
- `requirement.created`, `requirement.fulfilled`, `fulfillment.verified`, `fulfillment.disputed`
- `resource.request_accepted`, `resource.request_rejected`, `resource.transfer_status_changed`
- `consent.granted`, `consent.revoked`
- `moderation.report_resolved`

---

## 6. NoSQL Injection & Mass Assignment Prevention

- Reject any request body/query key starting with `$` or containing `.` via recursive middleware sanitizer.
- Validate MongoDB IDs using strict 24-hex regex (`/^[0-9a-fA-F]{24}$/`) before calling `Model.findById`.
- Use **explicit allow-listed DTO mapping** when creating or updating Mongoose documents (never spread `req.body` directly into `Model.create(req.body)` or `Model.findByIdAndUpdate(id, req.body)`).
