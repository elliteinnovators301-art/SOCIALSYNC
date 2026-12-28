# SOCIALSYNC – Critical Database Incident Investigation Report (Phase 5.2)

**Incident:** Unexpected `dropDatabase` executed on `socialsync_db`  
**Incident Timestamp:** `2026-12-27T13:28:33.697+05:30` (completed `13:28:33.792+05:30`)  
**Connection ID:** `conn56` (`127.0.0.1:58756` → `127.0.0.1:27017`)  
**Investigation Mode:** **Strict Read-Only** — zero database modifications, zero index/collection changes, zero file edits outside this report.

---

## 1. Timeline of Events (`2026-12-27`, IST `+05:30`)

| Timestamp | Actor / Connection | Event |
|---|---|---|
| `13:25:03` | Antigravity Phase 5 (`initializeDatabase.ts`) | Created missing collections and all 59 secondary indexes across 21 collections (`0` docs). |
| `13:25:30.518` | Antigravity Phase 5 (`conn43`) | **Planned cleanup:** `CMD: drop` on temporary `socialsync_db.__socialsync_tx_verify_temp` after live tx commit/rollback test. |
| `13:25:45` | Antigravity Phase 5 | `typecheck`, `build`, and `24/24` unit tests completed. Antigravity went idle. |
| `13:28:17.407` – `13:28:27.927` | `conn44` – `conn55` (`MongoDB Compass`, `Node.js v24.24.0`, `driver nodejs 7.10.0`) | MongoDB Compass opened 12 pooled connections to `127.0.0.1:27017`. |
| **`13:28:33.696`** | **`conn56`** (`127.0.0.1:58756`, `MongoDB Compass`) | Connection accepted (`connectionCount: 14`). |
| **`13:28:33.697`** | **`conn56`** | `dropDatabase - starting` on `socialsync_db` (21 collections queued). |
| **`13:28:33.792`** | **`conn56`** | `dropDatabase - successfully dropped collections`, `numCollectionsDropped: 21`, oplog entry written. |
| `13:29:37` | User prompt (Phase 5.1) | Read-only schema audit requested. |
| `13:29:58.328` – `13:29:58.356` | Antigravity Phase 5.1 (`conn58`–`conn79`) | First read-only audit snippet imported `ALL_MODELS` and called `mongoose.connect(uri)` **without** `{ autoCreate: false, autoIndex: false }`. Mongoose's default background `autoCreate`/`autoIndex` recreated all 21 empty collections and built **8 of 59** secondary indexes before the script disconnected. |
| `13:30:37.845` | MongoDB `TimestampMonitor` | Finished deferred WiredTiger cleanup of `__socialsync_tx_verify_temp`. |
| `13:33:57` | Phase 5.2 investigation | Read-only forensic check verified exact state: `21` empty collections, `8` secondary indexes, `51` missing. |

---

## 2. Exact Log Evidence (`D:\Softwares\MongoDB\Server\8.3\log\mongod.log`)

### Connection & Client Metadata (`conn56`)
```json
{"t":{"$date":"2026-12-27T13:28:33.696+05:30"},"s":"I","c":"NETWORK","id":22943,"ctx":"listener","msg":"Connection accepted","attr":{"remote":"127.0.0.1:58756","isLoadBalanced":false,"isProxyUnixSock":false,"isPriority":false,"uuid":{"uuid":{"$uuid":"d7f43d35-dd94-4d16-8b33-4cf94ff15e04"}},"connectionId":56,"local":"127.0.0.1:27017","connectionCount":14}}
{"t":{"$date":"2026-12-27T13:28:33.697+05:30"},"s":"I","c":"NETWORK","id":51800,"ctx":"conn56","msg":"client metadata","attr":{"remote":"127.0.0.1:58756","client":"conn56","negotiatedCompressors":[],"doc":{"application":{"name":"MongoDB Compass"},"driver":{"name":"nodejs","version":"7.10.0"},"os":{"type":"Windows_NT","name":"win32","architecture":"x64","version":"10.0.26300"},"platform":"Node.js v24.24.0, LE"}}}
{"t":{"$date":"2026-12-27T13:28:33.697+05:30"},"s":"I","c":"ACCESS","id":10483900,"ctx":"conn56","msg":"Connection not authenticating","attr":{"client":"127.0.0.1:58756","doc":{"application":{"name":"MongoDB Compass"},"driver":{"name":"nodejs","version":"7.10.0"},"os":{"type":"Windows_NT","name":"win32","architecture":"x64","version":"10.0.26300"},"platform":"Node.js v24.24.0, LE"}}}
{"t":{"$date":"2026-12-27T13:28:33.697+05:30"},"s":"I","c":"NETWORK","id":6788700,"ctx":"conn56","msg":"Received first command on ingress connection since session start or auth handshake","attr":{"elapsedMillis":0}}
```

### `dropDatabase` Execution (`conn56`)
```json
{"t":{"$date":"2026-12-27T13:28:33.697+05:30"},"s":"I","c":"COMMAND","id":20337,"ctx":"conn56","msg":"dropDatabase - starting","attr":{"db":"socialsync_db"}}
{"t":{"$date":"2026-12-27T13:28:33.704+05:30"},"s":"I","c":"COMMAND","id":20340,"ctx":"conn56","msg":"dropDatabase waiting for replication and dropping collections","attr":{"db":"socialsync_db","dropDatabaseWriteConcern":{"w":"majority","wtimeout":600000},"numCollectionsToDrop":21}}
{"t":{"$date":"2026-12-27T13:28:33.792+05:30"},"s":"I","c":"COMMAND","id":20342,"ctx":"conn56","msg":"dropDatabase - successfully dropped collections","attr":{"db":"socialsync_db","numCollectionsDropped":21,"durationMillis":0}}
{"t":{"$date":"2026-12-27T13:28:33.792+05:30"},"s":"I","c":"REPL","id":7360105,"ctx":"conn56","msg":"Wrote oplog entry for dropDatabase","attr":{"namespace":"socialsync_db.$cmd","object":{"dropDatabase":1}}}
{"t":{"$date":"2026-12-27T13:28:33.792+05:30"},"s":"I","c":"COMMAND","id":20336,"ctx":"conn56","msg":"dropDatabase","attr":{"db":"socialsync_db","numCollectionsDropped":21}}
```

---

## 3. Connection / Client Attribution & Confidence Level

| Candidate Source | Assessment | Evidence |
|---|---|---|
| **MongoDB Compass** | **HIGH CONFIDENCE — Responsible Client** | `conn56` (and preceding pool `conn44`–`conn55` opened 6–16s earlier) self-reported `application.name: "MongoDB Compass"`, `driver: nodejs 7.10.0`, `platform: "Node.js v24.24.0, LE"` from loopback `127.0.0.1:58756`. |
| **Antigravity / Phase 5 or 5.1 Scripts** | **RULED OUT for `dropDatabase`** | (1) Antigravity executed zero commands between `13:25:45` and `13:29:37`. (2) Local Node.js runtime is **`v24.16.0`**, NOT `v24.24.0`. (3) Phase 5 only dropped `__socialsync_tx_verify_temp` on `conn43` at `13:25:30`. *(Note: Antigravity's `13:29:58` inspection script **did** inadvertently recreate the 21 empty collections + 8 secondary indexes due to omitting `autoCreate: false, autoIndex: false`.)* |
| **Backend Express Process** | **Ruled Out** | No Express server was started, and backend uses Node `v24.16.0` + Mongoose. |
| **Unidentified External / Spoofed Client** | **Low Probability Caveat** | MongoDB client metadata is self-reported by the connecting driver, and local auth is not enabled (`Connection not authenticating`). Thus absolute cryptographic attribution is impossible — attribution is **high confidence**, not mathematically absolute. |

---

## 4. Root Cause & Intent Assessment

- **Technical Cause of Drop:** `conn56` (client metadata: `MongoDB Compass`) sent `dropDatabase` to `socialsync_db` on unauthenticated `127.0.0.1:27017` at `13:28:33.697+05:30`.
- **Technical Cause of Partial Recreation (`21` collections, `8/59` indexes):** Our initial Phase 5.1 read-only script imported `ALL_MODELS` and called `mongoose.connect(uri)` without `{ autoCreate: false, autoIndex: false }`, allowing Mongoose background initialization to finish recreating all 21 collections and 8 secondary indexes before disconnecting.
- **Intent (Accidental vs. Intentional):** **UNKNOWN.** Server logs record *what* command arrived and from *which* client metadata, **not** whether a user clicked "Drop Database" in Compass UI or ran `db.dropDatabase()` in Compass's Mongosh tab intentionally or accidentally.

---

## 5. Impact Assessment

- **Data Loss:** **None.** All 21 collections contained `0` documents before `13:28:33` and contain `0` documents now.
- **Other Databases Affected:** **None.** Only `socialsync_db` was targeted (`admin`, `config`, `local` untouched; no other `dropDatabase` events logged on `2026-12-27`).
- **Index Integrity Loss:** **51 of 59** approved secondary indexes are currently **missing** (including all unique/partial unique indexes on `donations`, `volunteerRegistrations`, `contributions`, `resourceTransfers`, `requirementFulfillments`, and `attendance`).
- **Replica Set Impact:** `rs0` remains healthy (`PRIMARY`, `oplog.rs` intact).

---

## 6. Current Database Integrity Status (Read-Only Verified)

| Metric | Value |
|---|---|
| **Databases Present** | `admin`, `config`, `local`, `socialsync_db` |
| **Collections in `socialsync_db`** | **21 / 21** (all empty, `0` documents total) |
| **Secondary Indexes Present** | **8 / 59** (`29` total including `_id_`) |
| **Secondary Indexes Missing** | **51 / 59** |
| **Currently Present Secondary Indexes** | `users` (`uniq_users_email`, `idx_users_role_status`), `ngoProfiles` (`uniq_ngoProfiles_adminUserId`), `campaigns` (`uniq_campaigns_slug`), `campaignUpdates` (`idx_campaignUpdates_campaign_date`), `campaignExpenses` (`idx_campaignExpenses_campaign_status_date`), `impactReports` (`idx_impactReports_campaign_status_published`), `volunteerProfiles` (`uniq_volunteerProfiles_userId`) |

---

## 7. Prevention Measures

1. **Always pass `{ autoCreate: false, autoIndex: false }` in read-only scripts & `initializeDatabase.ts`:** Prevents Mongoose from silently mutating a database upon import/connect.
2. **Use explicit safety confirmation before running `dropDatabase` in Compass** (disconnect/switch to a read-only Compass connection profile for routine inspection).
3. **Enable MongoDB Authentication & Least-Privilege Roles (for shared/staging/prod):** Grant the backend runtime app user `readWrite` only — **never** `dbAdminAnyDatabase` or `dropDatabase` privileges!
4. **Never expose `127.0.0.1:27017` publicly** (`bindIp` must stay `127.0.0.1` locally).
5. **Regular backups:** Use `mongodump` / Atlas automated snapshots before any schema migration or real user onboarding.

---

## 8. Recommended Recovery Procedure (DO NOT EXECUTE UNTIL APPROVED)

1. Update `backend/src/scripts/initializeDatabase.ts` to pass `{ autoIndex: false, autoCreate: false }` (Phase 5.1 finding **H-01**).
2. *(Optional)* Apply approved Phase 5.1 schema hardening items (**H-02, H-03, M-01, M-02, M-03**).
3. Run `npx.cmd tsx src/scripts/initializeDatabase.ts` twice from `backend/` to idempotently create all **51 missing secondary indexes** (no collections dropped, zero docs inserted).
4. Run a read-only parity script with `{ autoCreate: false, autoIndex: false }` confirming: **`21` collections | `0` docs | `59` secondary indexes (`80` total incl. `_id_`) | `0` mismatches**.
