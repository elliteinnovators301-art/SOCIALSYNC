# SOCIALSYNC – Database Initialization & Local Replica-Set Guide

> **Safety Rule:** Do **NOT** execute `initializeDatabase.ts` until you verify that the MongoDB service is `Running` and explicitly approve live initialization.

## 1. Local MongoDB Topology Status
- Installed version: **MongoDB Community Server 8.3** (`D:\Softwares\MongoDB\Server\8.3`).
- Config file: `D:\Softwares\MongoDB\Server\8.3\bin\mongod.cfg` (currently standalone — **no `replication:` block**).
- Selected topology for transactions: **Option B – Single-Node Replica Set (`rs0`)**.
- Connection string after `rs0` is initiated:
  ```env
  MONGODB_URI=mongodb://127.0.0.1:27017/socialsync_db?replicaSet=rs0
  ```

## 2. Safe One-Time `rs0` Setup Procedure (Run Manually When Approved)
1. Check whether `replication:` already exists in `mongod.cfg`.
2. Create a timestamped backup (`mongod.cfg.bak.<yyyyMMdd-HHmmss>`) without overwriting prior backups.
3. Append:
   ```yaml
   replication:
     replSetName: "rs0"
   ```
4. Handle both `Stopped` (`Start-Service MongoDB`) and `Running` (`Restart-Service MongoDB`) states.
5. Verify port `27017` is reachable before initiating `rs0`.
6. In MongoDB Compass → **Mongosh** tab (or installed `mongosh`), connect with `mongodb://127.0.0.1:27017/?directConnection=true` and run `rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })` **only if** `db.hello().setName !== 'rs0'`.
7. Confirm `db.hello().isWritablePrimary === true`.

## 3. Running `initializeDatabase.ts` (Idempotent)
File: `backend/src/scripts/initializeDatabase.ts`
- Connects using `MONGODB_URI` with `autoIndex: false`.
- Reports detected topology (`setName`, `serverVersion`, `isWritablePrimary`, `supportsTransactions`).
- Lists existing collections and creates **only missing collections** (never drops collections or overwrites documents).
- Calls `Model.createIndexes()` for all **21 models** and prints a full summary report.
- Safe to execute repeatedly.

Command (once approved and MongoDB is verified Running):
```powershell
cd backend
npx tsx src/scripts/initializeDatabase.ts
```
