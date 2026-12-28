# SOCIALSYNC – Technical Risks & Mitigation Register

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

| # | Problem (Risk) | Why It Occurs | Potential Impact | Proposed Solution | Owner |
|---|---|---|---|---|---|
| **R-01** | Conflicting database schemas | Five developers editing Mongoose models independently without shared conventions | Broken queries, duplicate fields, integration failures | Freeze canonical schemas in `docs/database/collection-design.md`; require M1 + owner PR approval for any schema change | Member 1 (All) |
| **R-02** | Duplicate or conflicting API implementations | Two modules expose overlapping routes (e.g., `/campaigns/:id/donate` vs `/donations`) | Frontend confusion, divergent validation/auth rules | Canonical REST catalog in `docs/api/`; single router mount file `backend/src/routes/index.ts` reviewed by M1 | Member 1 (All) |
| **R-03** | Donation total inconsistencies | Failed donations updating totals, floating-point rounding drift, or duplicate clicks | Wrong funding figures; broken transparency credibility | Integer minor currency units + `Idempotency-Key` unique index + MongoDB transaction updating totals only on `succeeded` | Member 3 + M2 |
| **R-04** | Volunteer shift overbooking | Two volunteers register simultaneously when 1 slot remains (read-then-write race) | Exceeds physical shift capacity; duplicate attendance records | Atomic `findOneAndUpdate({ _id, confirmedCount: { $lt: capacity } }, { $inc: { confirmedCount: 1 } })` + unique partial index on active registration | Member 4 |
| **R-05** | Resource over-allocation | Two NGOs request the last surplus blankets and owner accepts both concurrently | Promised stock exceeds actual inventory | Atomic conditional reserve `{ availableQuantity: { $gte: requestedQty } }` + transaction creating transfer record | Member 5 |
| **R-06** | Incorrect shortage calculations | Negative shortages, stale cached values, or completed requirements listed as active | Misleading urgency dashboard; wasted donor effort | Single `shortageCalculator` service; DB invariant `0 <= fulfilledQuantity <= requiredQuantity`; active feed filters `shortageQuantity > 0` | Member 5 |
| **R-07** | Unauthorized access / IDOR | Missing RBAC check or trusting client-supplied `role` / `ngoProfileId` | Data breach, unauthorized approvals, tampered financial records | Express `authenticate` + `authorize` + service-layer ownership checks; negative cross-role tests mandatory | Member 1 (All) |
| **R-08** | Integration merge conflicts | Long-lived feature branches diverging from `develop` | Painful late-stage merges and regressions | Short-lived topic branches, weekly milestone merges, PR reviews, small shared hotspot files | Member 1 (All) |
| **R-09** | Concurrent database updates / standalone MongoDB | Local standalone `mongod` does not support multi-document transactions | Transactions fail in local dev while passing in Atlas | Use Atlas M0 dev replica set or local single-node replica set (`--replSet rs0`); document fallback caveats | Member 1 |
| **R-10** | File upload vulnerabilities | Accepting arbitrary MIME/extensions or serving private receipts publicly | Stored XSS (SVG/HTML), malware upload, bank detail leakage | Magic-byte check, strict allow-list, size caps, UUID filenames, private access control for receipts/verification docs | Member 1 + M2 |
| **R-11** | Missing or inconsistent validation | Relying solely on frontend forms without server-side Zod checks | Malformed DB records, NoSQL injection (`$ne`), crashes | Mandatory `validate()` Zod middleware on every Express route + Mongo operator sanitization | All |
| **R-12** | Frontend/backend contract drift | Backend renames a DTO field without updating frontend `types/` or API docs | Runtime `undefined` crashes in UI | Update `docs/api/` and `frontend/src/types/` in the same PR; verify with shared Postman collection | All |
| **R-13** | Cookie / CSRF misconfiguration across ports/domains | `localhost:3000` calling `localhost:5000` with `credentials: 'include'` | Auth cookies dropped or blocked by browsers | Document exact CORS allow-list, `SameSite`, `Secure` dev vs prod config, and double-submit CSRF flow | Member 1 |
| **R-14** | Overclaiming AI/ML or real payments | Marketing language implying trained AI or live payment gateway | Academic/audit integrity failure | Enforce explicit labels: **Sandbox Donation Simulation** and **Explainable Rule-Based Matching** | All |
