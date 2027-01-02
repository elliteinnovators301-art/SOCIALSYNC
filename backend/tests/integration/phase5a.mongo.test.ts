import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { ALL_MODELS } from "../../src/models";
import { AuditLog } from "../../src/models/AuditLog";
import { Campaign } from "../../src/models/Campaign";
import { CampaignExpense } from "../../src/models/CampaignExpense";
import { Contribution } from "../../src/models/Contribution";
import { NGOProfile } from "../../src/models/NGOProfile";
import { Notification } from "../../src/models/Notification";
import { User } from "../../src/models/User";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Module 5A — Moderation notifications, concurrency & receipt access (live MongoDB rs0)",
  () => {
    const dbName = `socialsync_phase5a_test_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "phase5a-int-jwt-access-secret-at-least-32-chars!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-client",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "phase5a-int-csrf-secret-at-least-32-characters!!",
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
        fullName: `Test ${tag}`,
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
      return { user, token: signed.token, auth: `Bearer ${signed.token}` };
    }

    async function createNgo(auth: string, name: string, regNo: string) {
      return request(app)
        .post("/api/v1/ngos")
        .set("Authorization", auth)
        .send({
          organizationName: name,
          registrationNumber: regNo,
          description: `${name} providing verified community relief programs.`,
          focusAreas: ["HEALTHCARE"],
          address: {
            line1: "42 Park Avenue",
            city: "Pune",
            state: "Maharashtra",
            country: "India",
          },
          contactEmail: `${regNo.toLowerCase()}@example.org`,
        });
    }

    beforeAll(async () => {
      await mongoose.connect(uri, { autoCreate: false, autoIndex: false });
      for (const Model of ALL_MODELS) {
        await Model.createCollection();
        await Model.createIndexes();
      }
    }, 30_000);

    afterAll(async () => {
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.db?.dropDatabase();
        await mongoose.disconnect();
      }
    }, 30_000);

    it("persists moderation notifications, enforces receipt RBAC/SoD/audit, handles VOIDED receipts, deduplicates concurrent NGO decisions, and isolates notification failures", async () => {
      const owner = await createTestUser("NGO_ADMIN", "owner");
      const moderator = await createTestUser("MODERATOR", "mod");
      const admin = await createTestUser("PLATFORM_ADMIN", "admin");
      const donor = await createTestUser("DONOR", "donor");
      const volunteer = await createTestUser("VOLUNTEER", "vol");
      const nonMemberNgoAdmin = await createTestUser("NGO_ADMIN", "otherNgo");

      // 1. Create NGO & run 5 concurrent identical VERIFIED decisions
      const ngoRes = await createNgo(owner.auth, "Unity Trust", "REG-5A-001");
      expect(ngoRes.status).toBe(201);
      const ngoId = ngoRes.body.data.ngo.id as string;

      const concurrentResults = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          request(app)
            .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
            .set("Authorization", moderator.auth)
            .send({
              decision: "VERIFIED",
              notes: `Concurrent verification attempt ${idx + 1}`,
            })
        )
      );

      const winners = concurrentResults.filter((r) => r.status === 200);
      const conflicts = concurrentResults.filter((r) => r.status === 409);
      expect(winners).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      expect(winners[0].body.data.verification.verificationStatus).toBe("VERIFIED");

      const ngoNotifs = await Notification.find({
        relatedEntityType: "NGOProfile",
        relatedEntityId: new mongoose.Types.ObjectId(ngoId),
      }).lean();
      expect(ngoNotifs).toHaveLength(1);
      expect(ngoNotifs[0].recipientUserId.toString()).toBe(
        owner.user._id.toHexString()
      );
      expect(ngoNotifs[0].type).toBe("MODERATION");

      const ngoAudits = await AuditLog.find({
        entityType: "NGOProfile",
        entityId: new mongoose.Types.ObjectId(ngoId),
        action: "NGO_VERIFICATION_VERIFIED",
      }).lean();
      expect(ngoAudits).toHaveLength(1);
      expect(ngoAudits[0].metadata?.previousStatus).toBe("PENDING");
      expect(ngoAudits[0].metadata?.newStatus).toBe("VERIFIED");

      // 2. Campaign moderation notification & failure isolation
      const campRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns`)
        .set("Authorization", owner.auth)
        .send({
          title: "Clean Water Filtration",
          summary: "Installing drinking water filters in rural schools.",
          description:
            "This campaign funds clean water filtration units across rural schools with audited receipts.",
          category: "HEALTHCARE",
          currency: "INR",
          goalAmountMinor: 500_000,
          location: { city: "Pune", state: "Maharashtra", country: "India" },
          startDate: new Date().toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      expect(campRes.status).toBe(201);
      const campaignId = campRes.body.data.campaign.id as string;

      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoId}/campaigns/${campaignId}/submit`)
            .set("Authorization", owner.auth)
        ).status
      ).toBe(200);

      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/campaigns/${campaignId}/decide`)
            .set("Authorization", moderator.auth)
            .send({ decision: "APPROVED", notes: "Meets platform criteria." })
        ).status
      ).toBe(200);

      const campNotifs = await Notification.find({
        relatedEntityType: "Campaign",
        relatedEntityId: new mongoose.Types.ObjectId(campaignId),
      }).lean();
      expect(campNotifs).toHaveLength(1);
      expect(campNotifs[0].recipientUserId.toString()).toBe(
        owner.user._id.toHexString()
      );
      expect(campNotifs[0].type).toBe("CAMPAIGN_STATUS");

      // Duplicate decision returns 409 and emits no extra notification
      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/campaigns/${campaignId}/decide`)
            .set("Authorization", moderator.auth)
            .send({ decision: "APPROVED", notes: "Duplicate attempt." })
        ).status
      ).toBe(409);
      expect(
        await Notification.countDocuments({
          relatedEntityType: "Campaign",
          relatedEntityId: new mongoose.Types.ObjectId(campaignId),
        })
      ).toBe(1);

      // Notification write failure isolation on live MongoDB
      const camp2Res = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns`)
        .set("Authorization", owner.auth)
        .send({
          title: "Solar Lighting Drive",
          summary: "Solar lamps for evening study centers in villages.",
          description:
            "Providing durable solar lighting kits so students can study safely after sunset.",
          category: "EDUCATION",
          currency: "INR",
          goalAmountMinor: 250_000,
          location: { city: "Pune", state: "Maharashtra", country: "India" },
          startDate: new Date().toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      const camp2Id = camp2Res.body.data.campaign.id as string;
      await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns/${camp2Id}/submit`)
        .set("Authorization", owner.auth);

      const notifSpy = vi
        .spyOn(Notification, "create")
        .mockRejectedValueOnce(new Error("Simulated Mongo notif outage"));
      const isoModRes = await request(app)
        .post(`/api/v1/moderation/campaigns/${camp2Id}/decide`)
        .set("Authorization", moderator.auth)
        .send({ decision: "APPROVED", notes: "Approved despite notif error." });
      notifSpy.mockRestore();

      expect(isoModRes.status).toBe(200);
      const camp2Doc = await Campaign.findById(camp2Id).lean();
      expect(camp2Doc?.status).toBe("APPROVED");

      // 3. Expense receipt access: RBAC, audit, SoD, VOIDED consistency & verify notification
      const expRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns/${campaignId}/expenses`)
        .set("Authorization", owner.auth)
        .send({
          category: "SUPPLIES",
          amountMinor: 15_000,
          currency: "INR",
          description: "Carbon filter cartridges",
          expenseDate: new Date().toISOString(),
          receiptUrl: "/uploads/receipts/phase5a-exp.pdf",
        });
      expect(expRes.status).toBe(201);
      const expenseId = expRes.body.data.expense._id as string;

      // Unauthenticated (401) & unauthorized roles (403)
      expect(
        (await request(app).get(`/api/v1/moderation/expenses/${expenseId}/receipt`))
          .status
      ).toBe(401);
      for (const unauthorized of [donor, volunteer, nonMemberNgoAdmin]) {
        expect(
          (
            await request(app)
              .get(`/api/v1/moderation/expenses/${expenseId}/receipt`)
              .set("Authorization", unauthorized.auth)
          ).status
        ).toBe(403);
      }

      // Authorized MODERATOR and PLATFORM_ADMIN
      for (const privileged of [moderator, admin]) {
        const recRes = await request(app)
          .get(`/api/v1/moderation/expenses/${expenseId}/receipt`)
          .set("Authorization", privileged.auth);
        expect(recRes.status).toBe(200);
        expect(recRes.body.data).toEqual({
          expenseId,
          receiptUrl: "/uploads/receipts/phase5a-exp.pdf",
        });
      }

      const receiptAudits = await AuditLog.find({
        action: "EXPENSE_RECEIPT_ACCESSED",
        entityType: "CampaignExpense",
        entityId: new mongoose.Types.ObjectId(expenseId),
      }).lean();
      expect(receiptAudits).toHaveLength(2);
      for (const entry of receiptAudits) {
        expect(entry.metadata?.accessScope).toBe("PLATFORM_MODERATION");
        expect(JSON.stringify(entry.metadata)).not.toContain("phase5a-exp.pdf");
      }

      // Expense list still masks receiptUrl & submittedBy
      const expListRes = await request(app)
        .get("/api/v1/moderation/expenses")
        .set("Authorization", moderator.auth);
      expect(expListRes.status).toBe(200);
      expect(expListRes.body.data.items[0]).not.toHaveProperty("receiptUrl");
      expect(expListRes.body.data.items[0]).not.toHaveProperty("submittedBy");

      // Verify expense succeeds & persists MODERATION notification; replay returns 409
      const verExpRes = await request(app)
        .post(`/api/v1/moderation/expenses/${expenseId}/verify`)
        .set("Authorization", moderator.auth)
        .send({ decision: "VERIFIED" });
      expect(verExpRes.status).toBe(200);

      const expNotifs = await Notification.find({
        relatedEntityType: "CampaignExpense",
        relatedEntityId: new mongoose.Types.ObjectId(expenseId),
      }).lean();
      expect(expNotifs).toHaveLength(1);
      expect(expNotifs[0].recipientUserId.toString()).toBe(
        owner.user._id.toHexString()
      );
      expect(expNotifs[0].type).toBe("MODERATION");

      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/expenses/${expenseId}/verify`)
            .set("Authorization", moderator.auth)
            .send({ decision: "VERIFIED" })
        ).status
      ).toBe(409);
      expect(
        await Notification.countDocuments({
          relatedEntityType: "CampaignExpense",
          relatedEntityId: new mongoose.Types.ObjectId(expenseId),
        })
      ).toBe(1);

      // SoD: moderator cannot access receipt of expense they submitted themselves
      const selfExpense = await CampaignExpense.create({
        campaignId: new mongoose.Types.ObjectId(campaignId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoId),
        category: "OPERATIONS",
        amountMinor: 5_000,
        currency: "INR",
        description: "Self submitted test expense",
        expenseDate: new Date(),
        receiptUrl: "/uploads/receipts/self-exp.pdf",
        submittedBy: moderator.user._id,
        verificationStatus: "PENDING",
        status: "ACTIVE",
      });

      const selfRecRes = await request(app)
        .get(`/api/v1/moderation/expenses/${selfExpense._id.toHexString()}/receipt`)
        .set("Authorization", moderator.auth);
      expect(selfRecRes.status).toBe(403);
      expect(selfRecRes.body.code).toBe("SOD_VIOLATION");
      expect(
        await AuditLog.countDocuments({
          action: "EXPENSE_RECEIPT_ACCESSED",
          entityId: selfExpense._id,
        })
      ).toBe(0);

      // VOIDED expense receipt remains readable with audit (consistent with tenant endpoint)
      const voidExpRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/expenses/${expenseId}/void`)
        .set("Authorization", owner.auth)
        .send({ voidReason: "Duplicate invoice corrected" });
      expect(voidExpRes.status).toBe(200);

      const tenantVoidRec = await request(app)
        .get(`/api/v1/ngos/${ngoId}/expenses/${expenseId}/receipt`)
        .set("Authorization", owner.auth);
      expect(tenantVoidRec.status).toBe(200);

      const modVoidRec = await request(app)
        .get(`/api/v1/moderation/expenses/${expenseId}/receipt`)
        .set("Authorization", moderator.auth);
      expect(modVoidRec.status).toBe(200);
      expect(modVoidRec.body.data.receiptUrl).toBe(
        "/uploads/receipts/phase5a-exp.pdf"
      );

      // 4. Requirement fulfillment verification notification
      const reqRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/requirements`)
        .set("Authorization", owner.auth)
        .send({
          resourceName: "Filter Cartridges",
          category: "HYGIENE_KITS",
          description: "Replacement cartridges for school filters.",
          requiredQuantity: 20,
          onHandQuantity: 0,
          unit: "units",
          urgency: "HIGH",
          location: { city: "Pune", state: "Maharashtra", country: "India" },
          requiredByDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        });
      expect(reqRes.status).toBe(201);
      const reqId = reqRes.body.data.requirement._id as string;

      const contribution = await Contribution.create({
        ngoProfileId: new mongoose.Types.ObjectId(ngoId),
        requirementId: new mongoose.Types.ObjectId(reqId),
        contributorUserId: donor.user._id,
        contributionType: "IN_KIND",
        quantity: 10,
        unit: "units",
        status: "DELIVERED",
      });

      const fulRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/requirements/${reqId}/fulfillments`)
        .set("Authorization", owner.auth)
        .send({
          contributionId: contribution._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "units",
        });
      expect(fulRes.status).toBe(201);
      const fulfillmentId = fulRes.body.data.fulfillment._id as string;

      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/fulfillments/${fulfillmentId}/verify`)
            .set("Authorization", moderator.auth)
            .send({ decision: "VERIFIED", notes: "Confirmed delivery." })
        ).status
      ).toBe(200);

      const fulNotifs = await Notification.find({
        relatedEntityType: "RequirementFulfillment",
        relatedEntityId: new mongoose.Types.ObjectId(fulfillmentId),
      }).lean();
      expect(fulNotifs).toHaveLength(1);
      expect(fulNotifs[0].recipientUserId.toString()).toBe(
        owner.user._id.toHexString()
      );
      expect(fulNotifs[0].type).toBe("MODERATION");

      // 5. Impact report verification notification
      const impRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/impact-reports`)
        .set("Authorization", owner.auth)
        .send({
          campaignId,
          title: "Phase 5A Impact Report",
          beneficiariesReached: 120,
          outcomesAchieved: "Delivered clean water filtration kits.",
          reportingPeriodStart: new Date(
            Date.now() - 7 * 86_400_000
          ).toISOString(),
          reportingPeriodEnd: new Date().toISOString(),
        });
      expect(impRes.status).toBe(201);
      const reportId = impRes.body.data.report._id as string;

      await request(app)
        .post(`/api/v1/ngos/${ngoId}/impact-reports/${reportId}/submit`)
        .set("Authorization", owner.auth);

      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/impact-reports/${reportId}/verify`)
            .set("Authorization", moderator.auth)
            .send({ decision: "VERIFIED" })
        ).status
      ).toBe(200);

      const impNotifs = await Notification.find({
        relatedEntityType: "ImpactReport",
        relatedEntityId: new mongoose.Types.ObjectId(reportId),
      }).lean();
      expect(impNotifs).toHaveLength(1);
      expect(impNotifs[0].recipientUserId.toString()).toBe(
        owner.user._id.toHexString()
      );
      expect(impNotifs[0].type).toBe("MODERATION");

      // Sanity: ensure NGO profile doc stayed clean and isolated inside temp DB
      const checkNgo = await NGOProfile.findById(ngoId).lean();
      expect(checkNgo?.verificationStatus).toBe("VERIFIED");
    });
  }
);
