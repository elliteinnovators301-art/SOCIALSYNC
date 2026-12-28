# ADR-003: JWT in HttpOnly Cookies with Hashed Refresh Rotation & CSRF

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decision Makers:** Member 1 (Team Lead)

## Context
Storing JWTs in `localStorage` exposes sessions to XSS exfiltration. Purely stateless refresh JWTs cannot be revoked immediately upon logout, password reset, or account suspension.

## Decision
1. Issue short-lived JWT access tokens (`15m`) in `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookies (`socialsync_access`).
2. Issue opaque 256-bit refresh tokens (`7d`) in `HttpOnly` cookies (`socialsync_refresh`), storing only their **SHA-256 hash** in `users.refreshSessions[]` with rotation and reuse detection.
3. Enforce **double-submit CSRF token** (`socialsync_csrf` cookie + `X-CSRF-Token` header) plus `Origin` validation on state-changing routes.
4. Check `accountStatus` and `tokenVersion` inside `authenticate` middleware so suspended users are blocked immediately.

## Consequences
- **Positive:** Strong XSS and CSRF protection, immediate logout/revocation, safe browser integration.
- **Negative:** Requires proper CORS `credentials: true` config and CSRF header handling in `apiClient.ts` & Postman scripts.
