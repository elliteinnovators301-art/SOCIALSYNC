import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  NGOMembership,
  Notification,
  User,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 1 — Volunteer lifecycle notifications (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_vol_notif_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "vol-notif-it-jwt-secret-at-least-32-chars-long!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "vol-notif-it-csrf-secret-at-least-32-chars-long!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
    };

    const app = createApp({ env });

    async function createTestUser(role: string, tag: string) {
      const user = await User.create({
        fullName: `Notif ${tag}`,
        email: `${tag.toLowerCase()}.${crypto.randomBytes(3).toString("hex")}@example.com`,
        passwordHash: "$2b$04$abcdefghijklmnopqrstuv12345678901234567890123456789012",
        role,
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        isDeleted: false,
      });
      const signed = signAccessToken(
        { userId: user._id.toHexString(), tokenVersion: user.tokenVersion },
        env
      );
      return { user, auth: `Bearer ${signed.token}` };
    }

    async function createVerifiedNgo(
      ownerAuth: string,
      modAuth: string,
      regNo: string,
      name: string
    ) {
      const ngoRes = await request(app)
        .post("/api/v1/ngos")
        .set("Authorization", ownerAuth)
        .send({
          organizationName: name,
          registrationNumber: regNo,
          description: `${name} providing verified community relief services.`,
          focusAreas: ["HEALTHCARE"],
          address: { line1: "1 Main St", city: "Pune", state: "MH", country: "India" },
          contactEmail: `${regNo.toLowerCase()}@example.org`,
        });
      expect(ngoRes.status).toBe(201);
      const ngoId = ngoRes.body.data.ngo.id as string;

      const verifyRes = await request(app)
        .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
        .set("Authorization", modAuth)
        .send({ decision: "VERIFIED", notes: "Verified for notification integration test." });
      expect(verifyRes.status).toBe(200);
      return ngoId;
    }

    async function createOppAndShift(
      ownerAuth: string,
      ngoId: string,
      opts: {
        title: string;
        shiftTitle: string;
        registrationMode: "INSTANT_CONFIRMATION" | "NGO_APPROVAL_REQUIRED";
        maxCapacity?: number;
      }
    ) {
      const oppRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/opportunities`)
        .set("Authorization", ownerAuth)
        .send({
          title: opts.title,
          description: "Coordinate supplies and support beneficiaries on site.",
          requiredSkills: ["logistics"],
          location: { city: "Pune", state: "MH", country: "India", isRemote: false },
          requiredVolunteers: 5,
          status: "OPEN",
          registrationMode: opts.registrationMode,
        });
      expect(oppRes.status).toBe(201);
      const oppId = oppRes.body.data.opportunity._id as string;

      const shiftRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/opportunities/${oppId}/shifts`)
        .set("Authorization", ownerAuth)
        .send({
          title: opts.shiftTitle,
          startTime: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          endTime: new Date(Date.now() + 2 * 86_400_000 + 3 * 3_600_000).toISOString(),
          location: "Shivajinagar Center",
          maxCapacity: opts.maxCapacity ?? 2,
        });
      expect(shiftRes.status).toBe(201);
      return { oppId, shiftId: shiftRes.body.data.shift._id as string };
    }

    beforeAll(async () => {
      await mongoose.connect(uri);
      await Promise.all(ALL_MODELS.map((m) => m.init()));
    });

    afterAll(async () => {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) {
        await mongoose.connection.dropDatabase();
      }
      await mongoose.disconnect();
    });

    it("persists accurate VOLUNTEER_SHIFT notifications, scopes NGO staff recipients, blocks duplicates/no-ops/failed tx, and updates unread counts", async () => {
      const mod = await createTestUser("MODERATOR", "Mod");
      const ownerA = await createTestUser("NGO_ADMIN", "OwnerA");
      const coordA = await createTestUser("NGO_ADMIN", "CoordA");
      const financeA = await createTestUser("NGO_ADMIN", "FinanceA");
      const suspendedAdminA = await createTestUser("NGO_ADMIN", "SuspendedA");
      const ownerB = await createTestUser("NGO_ADMIN", "OwnerB");
      const vol1 = await createTestUser("VOLUNTEER", "Vol1");
      const vol2 = await createTestUser("VOLUNTEER", "Vol2");

      const ngoA = await createVerifiedNgo(ownerA.auth, mod.auth, "NOTIF-A-01", "Asha Seva");
      const ngoB = await createVerifiedNgo(ownerB.auth, mod.auth, "NOTIF-B-01", "Bharat Aid");

      // Attach NGO A staff with different roles/statuses to prove exact recipient scoping.
      const ngoAObjId = new mongoose.Types.ObjectId(ngoA);
      await NGOMembership.create([
        {
          userId: coordA.user._id,
          ngoProfileId: ngoAObjId,
          role: "COORDINATOR",
          status: "ACTIVE",
          membershipVersion: 1,
          joinedAt: new Date(),
        },
        {
          userId: financeA.user._id,
          ngoProfileId: ngoAObjId,
          role: "FINANCE_MANAGER",
          status: "ACTIVE",
          membershipVersion: 1,
          joinedAt: new Date(),
        },
        {
          userId: suspendedAdminA.user._id,
          ngoProfileId: ngoAObjId,
          role: "NGO_ADMIN",
          status: "SUSPENDED",
          membershipVersion: 1,
          joinedAt: new Date(),
        },
      ]);

      // Clear any NGO verification moderation notifications before counting VOLUNTEER_SHIFT events.
      await Notification.deleteMany({});

      // 1. INSTANT_CONFIRMATION -> confirms & notifies vol1 only; duplicate emits nothing.
      const instant = await createOppAndShift(ownerA.auth, ngoA, {
        title: "Water Relief Drive",
        shiftTitle: "Morning Fill",
        registrationMode: "INSTANT_CONFIRMATION",
        maxCapacity: 1,
      });

      const r1 = await request(app)
        .post(`/api/v1/opportunities/${instant.oppId}/shifts/${instant.shiftId}/register`)
        .set("Authorization", vol1.auth);
      expect(r1.status).toBe(201);
      const reg1Id = r1.body.data.registration._id as string;

      // Duplicate registration -> 409, no extra notification
      const dupReg = await request(app)
        .post(`/api/v1/opportunities/${instant.oppId}/shifts/${instant.shiftId}/register`)
        .set("Authorization", vol1.auth);
      expect(dupReg.status).toBe(409);

      // Failed full-capacity tx -> 409, vol2 receives ZERO notifications
      const fullReg = await request(app)
        .post(`/api/v1/opportunities/${instant.oppId}/shifts/${instant.shiftId}/register`)
        .set("Authorization", vol2.auth);
      expect(fullReg.status).toBe(409);

      expect(await Notification.countDocuments({ recipientUserId: vol1.user._id, type: "VOLUNTEER_SHIFT" })).toBe(1);
      expect(await Notification.countDocuments({ recipientUserId: vol2.user._id, type: "VOLUNTEER_SHIFT" })).toBe(0);

      // 2. No-op status update (APPROVED -> APPROVED) emits ZERO notifications.
      const noop = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
        .set("Authorization", ownerA.auth)
        .send({ status: "APPROVED" });
      expect(noop.status).toBe(200);
      expect(await Notification.countDocuments({ recipientUserId: vol1.user._id })).toBe(1);

      // 3. Attendance recorded -> notifies vol1; duplicate attendance (409) emits nothing.
      const att = await request(app)
        .post(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}/attendance`)
        .set("Authorization", ownerA.auth)
        .send({ status: "PRESENT", hoursLogged: 3 });
      expect(att.status).toBe(201);
      const dupAtt = await request(app)
        .post(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}/attendance`)
        .set("Authorization", ownerA.auth)
        .send({ status: "PRESENT", hoursLogged: 3 });
      expect(dupAtt.status).toBe(409);
      expect(await Notification.countDocuments({ recipientUserId: vol1.user._id })).toBe(2);

      // 4. Mark COMPLETED -> notifies vol1; terminal transition attempt (409) emits nothing.
      const comp = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
        .set("Authorization", ownerA.auth)
        .send({ status: "COMPLETED" });
      expect(comp.status).toBe(200);
      const badTerm = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
        .set("Authorization", ownerA.auth)
        .send({ status: "APPROVED" });
      expect(badTerm.status).toBe(409);
      expect(await Notification.countDocuments({ recipientUserId: vol1.user._id })).toBe(3);

      // 5. NGO_APPROVAL_REQUIRED -> vol2 + active eligible NGO A staff (ownerA, coordA ONLY).
      const approval = await createOppAndShift(ownerA.auth, ngoA, {
        title: "Medical Triage",
        shiftTitle: "Afternoon Desk",
        registrationMode: "NGO_APPROVAL_REQUIRED",
        maxCapacity: 2,
      });

      const r2 = await request(app)
        .post(`/api/v1/opportunities/${approval.oppId}/shifts/${approval.shiftId}/register`)
        .set("Authorization", vol2.auth);
      expect(r2.status).toBe(201);
      const reg2Id = r2.body.data.registration._id as string;

      expect(await Notification.countDocuments({ recipientUserId: vol2.user._id })).toBe(1);
      expect(await Notification.countDocuments({ recipientUserId: ownerA.user._id })).toBe(1);
      expect(await Notification.countDocuments({ recipientUserId: coordA.user._id })).toBe(1);
      // Ineligible or cross-tenant accounts receive ZERO.
      expect(await Notification.countDocuments({ recipientUserId: financeA.user._id })).toBe(0);
      expect(await Notification.countDocuments({ recipientUserId: suspendedAdminA.user._id })).toBe(0);
      expect(await Notification.countDocuments({ recipientUserId: ownerB.user._id })).toBe(0);

      // 6. NGO approves vol2 -> notifies vol2.
      const approveRes = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg2Id}`)
        .set("Authorization", coordA.auth)
        .send({ status: "APPROVED" });
      expect(approveRes.status).toBe(200);
      expect(await Notification.countDocuments({ recipientUserId: vol2.user._id })).toBe(2);

      // 7. Concurrent withdrawals by vol2 -> only one commits, only ONE staff notification per eligible member.
      const [w1, w2] = await Promise.all([
        request(app)
          .post(`/api/v1/volunteers/me/registrations/${reg2Id}/withdraw`)
          .set("Authorization", vol2.auth)
          .send({ reason: "Sensitive personal reason" }),
        request(app)
          .post(`/api/v1/volunteers/me/registrations/${reg2Id}/withdraw`)
          .set("Authorization", vol2.auth)
          .send({ reason: "Sensitive personal reason" }),
      ]);
      expect([w1.status, w2.status].sort()).toEqual([200, 409]);

      expect(await Notification.countDocuments({ recipientUserId: ownerA.user._id })).toBe(2);
      expect(await Notification.countDocuments({ recipientUserId: coordA.user._id })).toBe(2);
      expect(await Notification.countDocuments({ recipientUserId: financeA.user._id })).toBe(0);
      expect(await Notification.countDocuments({ recipientUserId: suspendedAdminA.user._id })).toBe(0);
      expect(await Notification.countDocuments({ recipientUserId: ownerB.user._id })).toBe(0);

      // Verify zero PII / private cancel reason leaked in staff withdrawal message.
      const staffWithdrawNotif = await Notification.findOne({
        recipientUserId: ownerA.user._id,
        title: "Volunteer withdrew from shift",
      }).lean();
      expect(staffWithdrawNotif).not.toBeNull();
      expect(staffWithdrawNotif!.message).not.toContain("Sensitive personal reason");
      expect(staffWithdrawNotif!.message).not.toContain(vol2.user.email);

      // 8. Tenant isolation intact (NGO B cannot manage NGO A registrations).
      const crossTenant = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg2Id}`)
        .set("Authorization", ownerB.auth)
        .send({ status: "REJECTED" });
      expect(crossTenant.status).toBe(404);

      // 9. Unread count APIs accurately reflect emitted notifications.
      const vol1Unread = await request(app)
        .get("/api/v1/notifications/unread-count")
        .set("Authorization", vol1.auth);
      expect(vol1Unread.status).toBe(200);
      expect(vol1Unread.body.data.unreadCount).toBe(3);

      const ownerAUnread = await request(app)
        .get("/api/v1/notifications/unread-count")
        .set("Authorization", ownerA.auth);
      expect(ownerAUnread.status).toBe(200);
      expect(ownerAUnread.body.data.unreadCount).toBe(2);

      // Read-check for vol1 returns only vol1's own notifications
      const vol1List = await request(app)
        .get("/api/v1/notifications?page=1&limit=10")
        .set("Authorization", vol1.auth);
      expect(vol1List.status).toBe(200);
      expect(vol1List.body.data.items).toHaveLength(3);
      expect(
        vol1List.body.data.items.every(
          (n: { type: string; recipientUserId: string }) =>
            n.type === "VOLUNTEER_SHIFT" && n.recipientUserId === vol1.user._id.toHexString()
        )
      ).toBe(true);

      // Also verify NGO B has zero notifications.
      const ngoBUnread = await request(app)
        .get("/api/v1/notifications/unread-count")
        .set("Authorization", ownerB.auth);
      expect(ngoBUnread.status).toBe(200);
      expect(ngoBUnread.body.data.unreadCount).toBe(0);
    });
  }
);
