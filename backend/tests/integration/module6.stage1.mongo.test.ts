import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  ConsentRecord,
  NGOMembership,
  Notification,
  User,
} from "../../src/models";
import { defaultNotificationService } from "../../src/services/notification.service";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Module 6 Stage 1 — Notifications, Deduplication & Consent Enforcement (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_m6s1_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 2000,
      JWT_ACCESS_SECRET: "m6s1-it-jwt-secret-at-least-32-chars-long!!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "m6s1-it-csrf-secret-at-least-32-chars-long!!!!!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 2000,
      EMAIL_PROVIDER: "disabled" as const,
    };

    const app = createApp({ env });

    async function createTestUser(role: string, tag: string) {
      const user = await User.create({
        fullName: `M6S1 ${tag}`,
        email: `${tag.toLowerCase()}.${crypto.randomBytes(3).toString("hex")}@example.com`,
        passwordHash:
          "$2b$04$abcdefghijklmnopqrstuv12345678901234567890123456789012",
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
          address: {
            line1: "1 Main St",
            city: "Pune",
            state: "MH",
            country: "India",
          },
          contactEmail: `${regNo.toLowerCase()}@example.org`,
        });
      expect(ngoRes.status).toBe(201);
      const ngoId = ngoRes.body.data.ngo.id as string;

      const verifyRes = await request(app)
        .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
        .set("Authorization", modAuth)
        .send({ decision: "VERIFIED", notes: "Verified for M6S1 testing." });
      expect(verifyRes.status).toBe(200);
      return ngoId;
    }

    async function addMembership(
      ngoId: string,
      userId: mongoose.Types.ObjectId,
      role: string,
      status = "ACTIVE"
    ) {
      await NGOMembership.create({
        ngoProfileId: new mongoose.Types.ObjectId(ngoId),
        userId,
        role,
        status,
      });
    }

    beforeAll(async () => {
      if (dbName === "socialsync_db" || !dbName.startsWith("socialsync_m6s1_it_")) {
        throw new Error(`Refusing unsafe test DB name: ${dbName}`);
      }
      await mongoose.connect(uri);
      await Promise.all(ALL_MODELS.map((m) => m.init()));
    });

    afterAll(async () => {
      try {
        if (
          mongoose.connection.readyState === 1 &&
          mongoose.connection.db?.databaseName === dbName &&
          dbName.startsWith("socialsync_m6s1_it_")
        ) {
          await mongoose.connection.dropDatabase();
        }
      } finally {
        await mongoose.disconnect();
      }
    });

    it("enforces live MongoDB indexes including sparse unique dedupeKey and prevents duplicates concurrently", async () => {
      const user = await createTestUser("DONOR", "IdxUser");
      const rawIndexes = await Notification.collection.indexes();
      const names = rawIndexes.map((i) => i.name);
      expect(names).toContain("idx_notifications_recipient_read_created");
      expect(names).toContain("idx_notifications_recipient_created");
      expect(names).toContain("uniq_notifications_dedupeKey");

      // Two notifications WITHOUT dedupeKey succeed (sparse unique index)
      const [n1, n2] = await Promise.all([
        defaultNotificationService.emitNotificationSafe({
          recipientUserId: user.user._id.toString(),
          type: "SYSTEM",
          title: "Sparse 1",
          message: "No dedupe key 1.",
        }),
        defaultNotificationService.emitNotificationSafe({
          recipientUserId: user.user._id.toString(),
          type: "SYSTEM",
          title: "Sparse 2",
          message: "No dedupe key 2.",
        }),
      ]);
      expect(n1).not.toBeNull();
      expect(n2).not.toBeNull();

      // Concurrent emitNotificationSafe with same dedupeKey inserts strictly 1
      const key = `test:concurrent:${crypto.randomBytes(4).toString("hex")}`;
      const results = await Promise.all([
        defaultNotificationService.emitNotificationSafe({
          recipientUserId: user.user._id.toString(),
          type: "RESOURCE_REQUEST",
          title: "Race test",
          message: "Only one should persist.",
          dedupeKey: key,
        }),
        defaultNotificationService.emitNotificationSafe({
          recipientUserId: user.user._id.toString(),
          type: "RESOURCE_REQUEST",
          title: "Race test",
          message: "Only one should persist.",
          dedupeKey: key,
        }),
        defaultNotificationService.emitNotificationSafe({
          recipientUserId: user.user._id.toString(),
          type: "RESOURCE_REQUEST",
          title: "Race test",
          message: "Only one should persist.",
          dedupeKey: key,
        }),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await Notification.countDocuments({ dedupeKey: key })).toBe(1);

      // Bulk retry with 1 existing + 1 new dedupeKey inserts only the new one
      const newKey = `test:bulk_new:${crypto.randomBytes(4).toString("hex")}`;
      const insertedCount =
        await defaultNotificationService.emitBulkNotificationsSafe([
          {
            recipientUserId: user.user._id.toString(),
            type: "RESOURCE_REQUEST",
            title: "Existing dup",
            message: "Already stored.",
            dedupeKey: key,
          },
          {
            recipientUserId: user.user._id.toString(),
            type: "RESOURCE_REQUEST",
            title: "New item",
            message: "Should be inserted.",
            dedupeKey: newKey,
          },
        ]);
      expect(insertedCount).toBe(1);
      expect(await Notification.countDocuments({ dedupeKey: newKey })).toBe(1);
    });

    it("hardens GET /notifications, PATCH /:id/read (readAt preservation + SafeDTO), and POST /read-all", async () => {
      const userA = await createTestUser("DONOR", "InboxA");
      const userB = await createTestUser("DONOR", "InboxB");

      const nA1 = await Notification.create({
        recipientUserId: userA.user._id,
        type: "DONATION",
        title: "Donation 1",
        message: "Receipt ready.",
        dedupeKey: `inbox:${crypto.randomBytes(4).toString("hex")}`,
      });
      await Notification.create({
        recipientUserId: userA.user._id,
        type: "RESOURCE_REQUEST",
        title: "Request 1",
        message: "Partner requested water.",
      });
      await Notification.create({
        recipientUserId: userB.user._id,
        type: "DONATION",
        title: "Other user",
        message: "Private.",
      });

      // Unauthenticated 401
      expect((await request(app).get("/api/v1/notifications")).status).toBe(401);
      expect(
        (await request(app).get("/api/v1/notifications/unread-count")).status
      ).toBe(401);
      expect(
        (await request(app).post("/api/v1/notifications/read-all")).status
      ).toBe(401);

      // Unknown query param rejected by .strict()
      expect(
        (
          await request(app)
            .get("/api/v1/notifications?bogus=1")
            .set("Authorization", userA.auth)
        ).status
      ).toBe(400);

      // Invalid type rejected
      expect(
        (
          await request(app)
            .get("/api/v1/notifications?type=NOPE")
            .set("Authorization", userA.auth)
        ).status
      ).toBe(400);

      // Filter by type + SafeNotificationDto shape check
      const byType = await request(app)
        .get("/api/v1/notifications?type=DONATION&isRead=false&limit=10")
        .set("Authorization", userA.auth);
      expect(byType.status).toBe(200);
      expect(byType.body.data.items).toHaveLength(1);
      const item = byType.body.data.items[0];
      expect(item.id).toBe(nA1._id.toString());
      expect(item._id).toBeUndefined();
      expect(item.__v).toBeUndefined();
      expect(item.updatedAt).toBeUndefined();
      expect(item.dedupeKey).toBeUndefined();

      // Non-empty mutation body rejected
      expect(
        (
          await request(app)
            .patch(`/api/v1/notifications/${nA1._id}/read`)
            .set("Authorization", userA.auth)
            .send({ isRead: false })
        ).status
      ).toBe(400);
      expect(
        (
          await request(app)
            .post("/api/v1/notifications/read-all")
            .set("Authorization", userA.auth)
            .send({ recipientUserId: userB.user._id.toString() })
        ).status
      ).toBe(400);

      // Invalid ObjectId / nonexistent / cross-user isolation
      expect(
        (
          await request(app)
            .patch("/api/v1/notifications/not-an-id/read")
            .set("Authorization", userA.auth)
        ).status
      ).toBe(400);
      expect(
        (
          await request(app)
            .patch(`/api/v1/notifications/${new mongoose.Types.ObjectId()}/read`)
            .set("Authorization", userA.auth)
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/notifications/${nA1._id}/read`)
            .set("Authorization", userB.auth)
        ).status
      ).toBe(404);

      // Concurrent + repeated mark-read MUST preserve the original readAt
      const [r1, r2] = await Promise.all([
        request(app)
          .patch(`/api/v1/notifications/${nA1._id}/read`)
          .set("Authorization", userA.auth),
        request(app)
          .patch(`/api/v1/notifications/${nA1._id}/read`)
          .set("Authorization", userA.auth),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r1.body.data.notification._id).toBeUndefined();
      expect(r1.body.data.notification.dedupeKey).toBeUndefined();
      const firstReadAt = r1.body.data.notification.readAt;
      expect(r2.body.data.notification.readAt).toBe(firstReadAt);

      await new Promise((r) => setTimeout(r, 25));
      const r3 = await request(app)
        .patch(`/api/v1/notifications/${nA1._id}/read`)
        .set("Authorization", userA.auth);
      expect(r3.status).toBe(200);
      expect(r3.body.data.notification.readAt).toBe(firstReadAt);

      // Concurrent read-all only updates caller's remaining unread (1)
      const [ra1, ra2] = await Promise.all([
        request(app)
          .post("/api/v1/notifications/read-all")
          .set("Authorization", userA.auth),
        request(app)
          .post("/api/v1/notifications/read-all")
          .set("Authorization", userA.auth),
      ]);
      expect(ra1.status).toBe(200);
      expect(ra2.status).toBe(200);
      expect(ra1.body.data.updatedCount + ra2.body.data.updatedCount).toBe(1);

      // User B's unread count untouched
      const countB = await request(app)
        .get("/api/v1/notifications/unread-count")
        .set("Authorization", userB.auth);
      expect(countB.status).toBe(200);
      expect(countB.body.data.unreadCount).toBe(1);
    });

    it("emits RESOURCE_REQUEST, RESOURCE_TRANSFER, and HIGH/CRITICAL REQUIREMENT_SHORTAGE notifications safely", async () => {
      const mod = await createTestUser("MODERATOR", "ResMod");
      const ownerA = await createTestUser("NGO_ADMIN", "OwnerA");
      const coordA = await createTestUser("DONOR", "CoordA");
      const finA = await createTestUser("DONOR", "FinA");
      const suspA = await createTestUser("DONOR", "SuspA");
      const ownerB = await createTestUser("NGO_ADMIN", "OwnerB");
      const coordB = await createTestUser("DONOR", "CoordB");

      const ngoAId = await createVerifiedNgo(
        ownerA.auth,
        mod.auth,
        `M6S1A-${crypto.randomBytes(2).toString("hex")}`,
        "Relief Alpha"
      );
      const ngoBId = await createVerifiedNgo(
        ownerB.auth,
        mod.auth,
        `M6S1B-${crypto.randomBytes(2).toString("hex")}`,
        "Relief Beta"
      );

      await addMembership(ngoAId, coordA.user._id, "COORDINATOR", "ACTIVE");
      await addMembership(ngoAId, finA.user._id, "FINANCE_MANAGER", "ACTIVE");
      await addMembership(ngoAId, suspA.user._id, "COORDINATOR", "SUSPENDED");
      await addMembership(ngoBId, coordB.user._id, "COORDINATOR", "ACTIVE");

      // --- REQUIREMENT_SHORTAGE policy ---
      const lowReq = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "FOOD_KITS",
          resourceName: "Rice Bags",
          unit: "bags",
          requiredQuantity: 20,
          onHandQuantity: 5,
          urgency: "LOW",
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        });
      expect(lowReq.status).toBe(201);
      expect(
        await Notification.countDocuments({ type: "REQUIREMENT_SHORTAGE" })
      ).toBe(0);

      // Escalate LOW -> CRITICAL => notifies active RESOURCE_STAFF (ownerA + coordA), NOT finA/suspA/ngoB
      const escRes = await request(app)
        .patch(
          `/api/v1/ngos/${ngoAId}/requirements/${lowReq.body.data.requirement._id}`
        )
        .set("Authorization", ownerA.auth)
        .send({ urgency: "CRITICAL" });
      expect(escRes.status).toBe(200);
      const escNotes = await Notification.find({
        type: "REQUIREMENT_SHORTAGE",
        relatedEntityId: lowReq.body.data.requirement._id,
      }).lean();
      expect(escNotes).toHaveLength(2);
      const escRecipients = escNotes.map((n) => n.recipientUserId.toString()).sort();
      expect(escRecipients).toEqual(
        [ownerA.user._id.toString(), coordA.user._id.toString()].sort()
      );

      // Unrelated description edit + downgrade CRITICAL -> HIGH => 0 new alerts
      expect(
        (
          await request(app)
            .patch(
              `/api/v1/ngos/${ngoAId}/requirements/${lowReq.body.data.requirement._id}`
            )
            .set("Authorization", ownerA.auth)
            .send({ description: "Updated safe description.", urgency: "HIGH" })
        ).status
      ).toBe(200);
      expect(
        await Notification.countDocuments({
          type: "REQUIREMENT_SHORTAGE",
          relatedEntityId: lowReq.body.data.requirement._id,
        })
      ).toBe(2);

      // HIGH created directly with shortage => emits 2 alerts immediately
      const highReq = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "ESSENTIAL_SUPPLIES",
          resourceName: "Water Cans",
          unit: "cans",
          requiredQuantity: 50,
          onHandQuantity: 10,
          urgency: "HIGH",
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        });
      expect(highReq.status).toBe(201);
      expect(
        await Notification.countDocuments({
          type: "REQUIREMENT_SHORTAGE",
          relatedEntityId: highReq.body.data.requirement._id,
        })
      ).toBe(2);

      // --- RESOURCE_REQUEST & RESOURCE_TRANSFER ---
      const listingRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/resource-listings`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "ESSENTIAL_SUPPLIES",
          resourceName: "Drinking Water Packs",
          totalQuantity: 100,
          unit: "packs",
          condition: "NEW",
          location: { city: "Pune", state: "MH", country: "India" },
        });
      expect(listingRes.status).toBe(201);
      const listingId = listingRes.body.data.listing._id as string;

      // 1) NGO B creates request #1 and cancels it => NGO A (ownerA + coordA) notified on create & cancel, no justification leak
      const req1 = await request(app)
        .post(`/api/v1/ngos/${ngoBId}/resource-requests`)
        .set("Authorization", ownerB.auth)
        .send({
          resourceListingId: listingId,
          requestedQuantity: 10,
          justification: "SENSITIVE-JUSTIFICATION-DO-NOT-LEAK",
        });
      expect(req1.status).toBe(201);
      const req1Id = req1.body.data.request._id as string;

      const req1CreatedNotes = await Notification.find({
        type: "RESOURCE_REQUEST",
        relatedEntityId: req1Id,
      }).lean();
      expect(req1CreatedNotes).toHaveLength(2);
      expect(JSON.stringify(req1CreatedNotes)).not.toContain(
        "SENSITIVE-JUSTIFICATION-DO-NOT-LEAK"
      );

      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoBId}/resource-requests/${req1Id}/cancel`)
            .set("Authorization", ownerB.auth)
        ).status
      ).toBe(200);
      expect(
        await Notification.countDocuments({
          type: "RESOURCE_REQUEST",
          relatedEntityId: req1Id,
        })
      ).toBe(4); // 2 created + 2 cancelled

      // 2) NGO B creates request #2, NGO A approves => NGO B (ownerB + coordB) notified
      const req2 = await request(app)
        .post(`/api/v1/ngos/${ngoBId}/resource-requests`)
        .set("Authorization", ownerB.auth)
        .send({ resourceListingId: listingId, requestedQuantity: 20 });
      expect(req2.status).toBe(201);
      const req2Id = req2.body.data.request._id as string;

      const decideRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/resource-requests/${req2Id}/decide`)
        .set("Authorization", ownerA.auth)
        .send({
          decision: "APPROVED",
          decisionNotes: "INTERNAL-NOTE-SECRET",
        });
      expect(decideRes.status).toBe(200);
      const transferId = decideRes.body.data.transfer._id as string;

      const decidedNotes = await Notification.find({
        type: "RESOURCE_REQUEST",
        relatedEntityId: req2Id,
        recipientUserId: { $in: [ownerB.user._id, coordB.user._id] },
      }).lean();
      expect(decidedNotes).toHaveLength(2);
      expect(JSON.stringify(decidedNotes)).not.toContain("INTERNAL-NOTE-SECRET");

      // Replay invalid decide (409) emits 0 new notifications
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/resource-requests/${req2Id}/decide`)
            .set("Authorization", ownerA.auth)
            .send({ decision: "REJECTED" })
        ).status
      ).toBe(409);
      expect(
        await Notification.countDocuments({
          type: "RESOURCE_REQUEST",
          relatedEntityId: req2Id,
          recipientUserId: { $in: [ownerB.user._id, coordB.user._id] },
        })
      ).toBe(2);

      // Invalid transfer transition (SCHEDULED -> DELIVERED) emits 0 notifications
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/resource-transfers/${transferId}/status`)
            .set("Authorization", ownerA.auth)
            .send({ status: "DELIVERED" })
        ).status
      ).toBe(409);
      expect(
        await Notification.countDocuments({
          type: "RESOURCE_TRANSFER",
          relatedEntityId: transferId,
        })
      ).toBe(0);

      // IN_TRANSIT => NGO B notified, no trackingNotes leak
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/resource-transfers/${transferId}/status`)
            .set("Authorization", ownerA.auth)
            .send({ status: "IN_TRANSIT", trackingNotes: "DRIVER-PHONE-99999" })
        ).status
      ).toBe(200);
      // DELIVERED => NGO B notified
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/resource-transfers/${transferId}/status`)
            .set("Authorization", ownerA.auth)
            .send({ status: "DELIVERED" })
        ).status
      ).toBe(200);

      const transitNotes = await Notification.find({
        type: "RESOURCE_TRANSFER",
        relatedEntityId: transferId,
        recipientUserId: { $in: [ownerB.user._id, coordB.user._id] },
      }).lean();
      expect(transitNotes).toHaveLength(4); // 2 IN_TRANSIT + 2 DELIVERED
      expect(JSON.stringify(transitNotes)).not.toContain("DRIVER-PHONE-99999");

      // CONFIRMED by NGO B => NGO A (ownerA + coordA) notified
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoBId}/resource-transfers/${transferId}/confirm`)
            .set("Authorization", ownerB.auth)
            .send({ trackingNotes: "RECEIVED-BY-SECRET" })
        ).status
      ).toBe(200);
      const confirmedNotes = await Notification.find({
        type: "RESOURCE_TRANSFER",
        relatedEntityId: transferId,
        recipientUserId: { $in: [ownerA.user._id, coordA.user._id] },
      }).lean();
      expect(confirmedNotes).toHaveLength(2);
      expect(JSON.stringify(confirmedNotes)).not.toContain("RECEIVED-BY-SECRET");
    });

    it("enforces registration DATA_PROCESSING_TERMS consent persistence and campaign consentRecordIds validation", async () => {
      // 1) Registration without acceptTerms rejected with 400
      const noConsent = await request(app).post("/api/v1/auth/register").send({
        fullName: "No Terms",
        email: `noterms.${crypto.randomBytes(3).toString("hex")}@example.org`,
        password: "StrongPassword123",
      });
      expect(noConsent.status).toBe(400);

      // 2) Registration with acceptTerms: true atomically persists ConsentRecord
      const regEmail = `terms.${crypto.randomBytes(3).toString("hex")}@example.org`;
      const regOk = await request(app).post("/api/v1/auth/register").send({
        fullName: "With Terms",
        email: regEmail,
        password: "StrongPassword123",
        acceptTerms: true,
      });
      expect(regOk.status).toBe(201);
      const userId = regOk.body.data.user.id as string;
      const consentRows = await ConsentRecord.find({
        userId: new mongoose.Types.ObjectId(userId),
      }).lean();
      expect(consentRows).toHaveLength(1);
      expect(consentRows[0].consentType).toBe("DATA_PROCESSING_TERMS");
      expect(consentRows[0].status).toBe("GRANTED");
      expect(consentRows[0].policyVersion).toBe("1.0");

      // 3) Campaign consent enforcement in createImpactReport, submitImpactReport, and createCampaignUpdate
      const mod = await createTestUser("MODERATOR", "ConMod");
      const owner = await createTestUser("NGO_ADMIN", "ConOwner");
      const beneficiary = await createTestUser("DONOR", "ConBen");
      const ngoId = await createVerifiedNgo(
        owner.auth,
        mod.auth,
        `M6S1C-${crypto.randomBytes(2).toString("hex")}`,
        "Consent NGO"
      );

      const camp1Res = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns`)
        .set("Authorization", owner.auth)
        .send({
          title: "Campaign One Relief",
          summary: "Relief campaign summary text.",
          description: "Full description for consent validation testing campaign one.",
          category: "HEALTHCARE",
          goalAmountMinor: 50000,
          currency: "INR",
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: new Date(Date.now() + 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      expect(camp1Res.status).toBe(201);
      const camp1Id = camp1Res.body.data.campaign.id as string;

      const camp2Res = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns`)
        .set("Authorization", owner.auth)
        .send({
          title: "Campaign Two Relief",
          summary: "Second relief campaign summary.",
          description: "Full description for consent validation testing campaign two.",
          category: "EDUCATION",
          goalAmountMinor: 40000,
          currency: "INR",
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: new Date(Date.now() + 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      expect(camp2Res.status).toBe(201);
      const camp2Id = camp2Res.body.data.campaign.id as string;

      // Valid beneficiary consent for campaign 1
      const validConsentRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/consents/beneficiary`)
        .set("Authorization", owner.auth)
        .send({
          subjectUserId: beneficiary.user._id.toString(),
          consentType: "BENEFICIARY_STORY_PUBLICATION",
          status: "GRANTED",
          campaignId: camp1Id,
        });
      expect(validConsentRes.status).toBe(201);
      const validConsentId = validConsentRes.body.data.consent._id as string;

      // Wrong consent type (DATA_PROCESSING_TERMS)
      const wrongTypeId = consentRows[0]._id.toString();

      // Reject nonexistent, wrong-type, and wrong-campaign consentRecordIds on createImpactReport
      const baseReport = {
        campaignId: camp1Id,
        title: "Q1 Impact Summary",
        beneficiariesReached: 10,
        outcomesAchieved: "Delivered verified medical aid kits to local clinics.",
        reportingPeriodStart: new Date(Date.now() - 10 * 86_400_000).toISOString(),
        reportingPeriodEnd: new Date().toISOString(),
      };
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoId}/impact-reports`)
            .set("Authorization", owner.auth)
            .send({
              ...baseReport,
              consentRecordIds: [new mongoose.Types.ObjectId().toString()],
            })
        ).body.code
      ).toBe("CONSENT_REQUIRED");

      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoId}/impact-reports`)
            .set("Authorization", owner.auth)
            .send({ ...baseReport, consentRecordIds: [wrongTypeId] })
        ).body.code
      ).toBe("CONSENT_REQUIRED");

      const camp2ConsentRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/consents/beneficiary`)
        .set("Authorization", owner.auth)
        .send({
          subjectUserId: beneficiary.user._id.toString(),
          consentType: "BENEFICIARY_STORY_PUBLICATION",
          status: "GRANTED",
          campaignId: camp2Id,
        });
      const camp2ConsentId = camp2ConsentRes.body.data.consent._id as string;

      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoId}/impact-reports`)
            .set("Authorization", owner.auth)
            .send({ ...baseReport, consentRecordIds: [camp2ConsentId] })
        ).body.code
      ).toBe("CONSENT_REQUIRED");

      // createCampaignUpdate enforces same validation
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoId}/campaigns/${camp1Id}/updates`)
            .set("Authorization", owner.auth)
            .send({
              title: "Update 1",
              description: "Trying to attach wrong campaign consent.",
              consentRecordIds: [camp2ConsentId],
            })
        ).body.code
      ).toBe("CONSENT_REQUIRED");

      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoId}/campaigns/${camp1Id}/updates`)
            .set("Authorization", owner.auth)
            .send({
              title: "Update Valid",
              description: "Attaching valid active campaign consent.",
              consentRecordIds: [validConsentId],
            })
        ).status
      ).toBe(201);

      // Create DRAFT impact report with valid consent
      const draftRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/impact-reports`)
        .set("Authorization", owner.auth)
        .send({ ...baseReport, consentRecordIds: [validConsentId] });
      expect(draftRes.status).toBe(201);
      const reportId = draftRes.body.data.report._id as string;

      // Withdraw beneficiary consent (append-only new record!)
      await new Promise((r) => setTimeout(r, 15));
      const withdrawRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/consents/beneficiary`)
        .set("Authorization", owner.auth)
        .send({
          subjectUserId: beneficiary.user._id.toString(),
          consentType: "BENEFICIARY_STORY_PUBLICATION",
          status: "WITHDRAWN",
          campaignId: camp1Id,
        });
      expect(withdrawRes.status).toBe(201);

      // submitImpactReport MUST now reject because consent was superseded by WITHDRAWN
      const submitRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/impact-reports/${reportId}/submit`)
        .set("Authorization", owner.auth);
      expect(submitRes.status).toBe(400);
      expect(submitRes.body.code).toBe("CONSENT_REQUIRED");

      // New createCampaignUpdate referencing the superseded GRANTED record also fails
      const updateAfterWithdraw = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns/${camp1Id}/updates`)
        .set("Authorization", owner.auth)
        .send({
          title: "Update After Withdraw",
          description: "Should fail because newer WITHDRAWN record exists.",
          consentRecordIds: [validConsentId],
        });
      expect(updateAfterWithdraw.status).toBe(400);
      expect(updateAfterWithdraw.body.code).toBe("CONSENT_REQUIRED");

      // Append-only history preserved (both GRANTED and WITHDRAWN remain)
      expect(
        await ConsentRecord.countDocuments({
          userId: beneficiary.user._id,
          consentType: "BENEFICIARY_STORY_PUBLICATION",
          campaignId: new mongoose.Types.ObjectId(camp1Id),
        })
      ).toBe(2);
    });
  }
);
