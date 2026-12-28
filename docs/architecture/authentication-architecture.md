# SOCIALSYNC – Authentication & Authorization Architecture

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead & Security Architect

---

## 1. Design Principles

1. **Zero plaintext passwords** — always hashed using `bcrypt` (cost factor `12`).
2. **Never trust client-supplied roles or owner IDs** — role and ownership are derived solely from the verified server-side session & database record.
3. **Short-lived access tokens + revocable refresh sessions** stored in `HttpOnly` cookies (never `localStorage`).
4. **CSRF defense** paired with cookies on all state-changing routes.
5. **Account status verified dynamically** (or kept tight via short TTL + DB lookup) so suspended users lose access immediately.

---

## 2. Token & Cookie Strategy

| Cookie Name | Contents | Flags | Max-Age / TTL | Path |
|---|---|---|---|---|
| `socialsync_access` | Signed JWT (`sub`, `role`, `ver`, `iat`, `exp`, `iss`, `aud`) | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) | `15m` | `/api/v1` |
| `socialsync_refresh` | Random 256-bit opaque token (SHA-256 hash stored in DB) | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) | `7d` | `/api/v1/auth` |
| `socialsync_csrf` | Random 128-bit CSRF token (double-submit) | `HttpOnly: false`, `SameSite=Lax`, `Secure` (prod) | Session / `7d` | `/` |

*Why opaque hashed refresh tokens instead of stateless refresh JWTs?* Storing SHA-256 hashes inside `users.refreshSessions[]` (capped, e.g., max 5 active devices) allows **immediate server-side logout, rotation with reuse detection, and full revocation on password reset or suspension**.

*(Note for Postman/local testing: Postman automatically manages cookies via its Cookie Jar. Do not disable `HttpOnly` or `Secure` checks globally — use `NODE_ENV=development` to allow HTTP cookies on `localhost`.)*

---

## 3. Authentication Workflows

*(Canonical diagram source: [authentication-workflow.mmd](../diagrams/authentication-workflow.mmd))*

### 3.1 Registration (`POST /api/v1/auth/register`)
1. Validate payload (`email`, `password` strength, `fullName`, `role` in `['donor', 'volunteer', 'ngo_admin']`). Reject `'moderator'`.
2. Normalize email (`trim().toLowerCase()`). Check uniqueness.
3. Hash password with `bcrypt.hash(password, 12)`.
4. Create `User` document (`accountStatus: 'active'`).
   - If `role === 'ngo_admin'`, also create linked `NGOProfile` (`verificationStatus: 'pending'`) inside a transaction.
   - If `role === 'volunteer'`, optionally initialize empty `VolunteerProfile` or guide user to onboarding.
5. Record initial mandatory `ConsentRecord` (`data_processing_terms`).
6. Issue access + refresh + CSRF cookies, log `auth.register` audit event, return sanitized user DTO.

### 3.2 Login (`POST /api/v1/auth/login`)
1. Rate-limit by IP + email hash.
2. Fetch `User` (explicitly `.select('+passwordHash')`).
3. Verify password using `bcrypt.compare` (constant-time). Return generic `401 INVALID_CREDENTIALS` on unknown email or wrong password to prevent user enumeration.
4. Check `accountStatus`: reject `suspended` or `deactivated` (`403`).
5. Create new refresh session hash (prune expired sessions; cap max concurrent sessions), update `lastLoginAt`.
6. Issue `socialsync_access`, `socialsync_refresh`, `socialsync_csrf` cookies; log `auth.login` audit event.

### 3.3 Token Refresh (`POST /api/v1/auth/refresh`)
1. Read `socialsync_refresh` cookie, hash with SHA-256.
2. Locate matching session on `User`.
3. **Reuse detection:** If cookie is structurally valid/known-rotated or missing from active sessions, revoke all sessions for that user, increment `tokenVersion`, log security alert in `audit_logs`, return `401`.
4. Otherwise rotate: replace old session hash with a brand-new refresh token hash, issue fresh access + refresh cookies.

### 3.4 Logout (`POST /api/v1/auth/logout`)
1. Remove matching refresh session hash from `users.refreshSessions[]`.
2. Clear `socialsync_access`, `socialsync_refresh`, and `socialsync_csrf` cookies.
3. Log `auth.logout`.

### 3.5 Password Reset Flow
1. `POST /api/v1/auth/forgot-password`: Always returns `200` generic confirmation message regardless of whether email exists. If user exists, generates 32-byte random reset token, stores **SHA-256 hash + 20-minute expiry** on user (`passwordResetTokenHash`, `passwordResetExpiresAt`), and sends reset link via email provider abstraction *(dev mode logs safe stub notice, never production token)*.
2. `POST /api/v1/auth/reset-password`: Validates token hash + expiry, updates `passwordHash`, clears reset token fields, increments `tokenVersion`, **revokes all refresh sessions**, writes `auth.password_reset` audit log.

---

## 4. Authorization Middleware Stack

```typescript
// Conceptual middleware signatures (implemented in backend/src/middleware/)
authenticate                 // Verifies JWT cookie, loads user status & tokenVersion, attaches req.user
optionalAuthenticate         // Same as above, but allows anonymous requests (for public endpoints with personalized view)
authorize(...allowedRoles)   // Checks req.user.role is in allowedRoles; returns 403 FORBIDDEN otherwise
requireVerifiedNgo           // Ensures role === 'ngo_admin' AND linked NGOProfile.verificationStatus === 'verified'
```

- **Resource Ownership:** Checked inside service methods using `req.user.id` or `req.user.ngoProfileId`. Never accept `ngoProfileId` or `donorId` directly from request bodies to determine actor identity.
- **Account Status Guard:** `authenticate` rejects `suspended` / `deactivated` users even if their `15m` access JWT has not expired yet, because it validates `tokenVersion` & `accountStatus` (fast indexed lookup on `users._id`).

---

## 5. Moderator Account Provisioning

- Public signup strictly rejects `role: 'moderator'`.
- First moderator account is seeded via a one-time CLI bootstrap script reading credentials from environment variables (`BOOTSTRAP_MOD_EMAIL`, `BOOTSTRAP_MOD_PASSWORD`), never hardcoded in source control.
- Subsequent moderators can only be provisioned by an existing moderator through an audited governance command/endpoint.
