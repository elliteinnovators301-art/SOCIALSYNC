# SOCIALSYNC – Deployment & Environment Architecture

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. Local Development vs. Production Architecture

### 1.1 Local Development (Windows)
```text
Browser (http://localhost:3000)
   ├── Next.js Dev Server (frontend/, port 3000)
   └── Express API Server (backend/, port 5000, /api/v1)
           ├── MongoDB Local (127.0.0.1:27017) OR MongoDB Atlas Dev Cluster
           └── Local uploads directory (backend/uploads/, gitignored)
```
*Recommendation:* Use a free-tier **MongoDB Atlas M0 replica-set cluster** even for team dev integration so multi-document MongoDB transactions work identically to production.

### 1.2 Production Architecture (Mandatory Stack Preserved)
```text
Users (HTTPS)
   ├── Frontend: Next.js Hosting (e.g., Vercel or Node host)
   │      └── NEXT_PUBLIC_API_BASE_URL=https://api.<domain>/api/v1
   └── Backend: Node.js / Express Hosting (e.g., Render, Railway, or VPS)
          ├── HTTPS enforced at TLS terminator/reverse proxy (`trust proxy: 1`)
          ├── MongoDB Atlas (Production Cluster, TLS, IP allow-list / VPC peering)
          ├── Managed Object Storage (e.g., S3-compatible bucket for uploads)
          └── Structured Log Sink + Uptime Monitor polling GET /api/v1/health
```

---

## 2. Environment Variable Checklist

Never commit real secrets. Reference templates live at:
- `frontend/.env.example`
- `backend/.env.example`

### Production Security Requirements
- `NODE_ENV=production`
- Strong cryptographically random `JWT_ACCESS_SECRET` (minimum 32–64 bytes hex/base64).
- `COOKIE_SECURE=true` and `COOKIE_SAMESITE=none` *(only if frontend & API live on different root domains over HTTPS; prefer same-site subdomain e.g. `app.socialsync.org` + `api.socialsync.org` with `COOKIE_DOMAIN=.socialsync.org` and `SameSite=Lax`!)*.
- `CORS_ALLOWED_ORIGINS` set to **exact** production frontend origin (no `*` wildcard when `credentials: true`).
- Dedicated least-privilege MongoDB Atlas database user (`readWrite` on the `socialsync` database only).

---

## 3. Health Check Endpoint

`GET /api/v1/health` (unauthenticated, excluded from strict rate limiting):
```json
{
  "success": true,
  "message": "Service is healthy",
  "data": {
    "status": "ok",
    "service": "socialsync-backend",
    "uptimeSeconds": 4821,
    "database": "connected",
    "timestamp": "2026-12-27T06:00:00.000Z"
  },
  "meta": { "requestId": "req_..." }
}
```
Returns HTTP `503` if MongoDB connection state is disconnected.

---

## 4. Logging, Monitoring & Backups

- **Logging:** JSON structured logs to `stdout`/`stderr` (collected automatically by hosting platform); zero secrets logged.
- **Database Backups:** Enable MongoDB Atlas automated daily snapshots; verify restore procedure at least once before final demo/release.
- **Rollback Plan:** Hosting platforms keep previous deployment builds; schema changes must be **backward-compatible** (add optional fields before removing deprecated ones).

---

## 5. Pre-Deployment Validation Checklist

- [ ] `npm run typecheck` and `npm run build` succeed cleanly in both `frontend/` and `backend/`.
- [ ] All environment variables configured in hosting dashboards; zero test/dev credentials copied.
- [ ] MongoDB indexes created/verified (`autoIndex` controlled deliberately in prod).
- [ ] CORS origins verified from production frontend origin.
- [ ] Cookies confirmed `HttpOnly`, `Secure`, expected `SameSite` & `Domain`.
- [ ] `GET /api/v1/health` returns `200` with `database: "connected"`.
- [ ] Initial Moderator account bootstrapped securely (credentials removed from temporary env if appropriate).
- [ ] Smoke tests passed for auth, campaign browse, sandbox donation, volunteer shift, and shortage feed.
