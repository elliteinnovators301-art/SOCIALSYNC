import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  AuditLog,
  Contribution,
  NGOMembership,
  NGOProfile,
  NGORequirement,
  Notification,
  RequirementFulfillment,
  ResourceListing,
  ResourceRequest,
  ResourceTransfer,
  User,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 4 — NGO Fulfillment Submission & Module 5 Moderator Verification (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_stage4_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "stage4-it-jwt-secret-at-least-32-chars-long!!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "stage4-it-csrf-secret-at-least-32-chars-long!!!!!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
      EMAIL_PROVIDER: "disabled" as const,
    };

    const app = createApp({ env });

    async function makeUser(fullName: string, emailPrefix: string, role = "DONOR") {
      const user = await User.create({
        fullName,
        email: `${emailPrefix}.${crypto.randomBytes(3).toString("hex")}@example.org`,
        passwordHash: "$2b$04$abcdefghijklmnopqrstuv12345678901234567890123456789012",
        role,
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
      });
      const signed = signAccessToken(
        { userId: user._id.toHexString(), tokenVersion: user.tokenVersion },
        env
      );
      return { user, auth: `Bearer ${signed.token}` };
    }

    async function makeNgo(
      owner: { user: { _id: mongoose.Types.ObjectId } },
      regNo: string,
      name: string
    ) {
      const ngo = await NGOProfile.create({
        adminUserId: owner.user._id,
        organizationName: name,
        registrationNumber: regNo,
        description: `${name} description`,
        focusAreas: ["education"],
        address: { line1: "10 Main St", city: "Pune", state: "MH", country: "India" },
        contactEmail: `${regNo.toLowerCase()}@example.org`,
        verificationStatus: "VERIFIED",
        isDeleted: false,
      });
      await NGOMembership.create({
        userId: owner.user._id,
        ngoProfileId: ngo._id,
        role: "NGO_OWNER",
        status: "ACTIVE",
        membershipVersion: 1,
        joinedAt: new Date(Date.now() - 10_000),
      });
      return ngo;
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

    it("executes full NGO fulfillment -> MongoDB -> Moderator Verify/Reject -> NGO status loop with strict security invariants", async () => {
      const ownerA = await makeUser("Owner A", "ownera", "NGO_ADMIN");
      const campMgrA = await makeUser("Camp Mgr A", "campa");
      const ownerB = await makeUser("Owner B", "ownerb", "NGO_ADMIN");
      const donor = await makeUser("Donor Person", "donor");
      const modSubmitter = await makeUser("Mod Submitter", "modsub", "MODERATOR");
      const modReviewer = await makeUser("Mod Reviewer", "modrev", "MODERATOR");

      const ngoA = await makeNgo(ownerA, "STG4-A", "Seva Alpha");
      const ngoB = await makeNgo(ownerB, "STG4-B", "Seva Beta");
      const ngoAId = ngoA._id.toHexString();
      const ngoBId = ngoB._id.toHexString();

      await NGOMembership.create([
        {
          userId: campMgrA.user._id,
          ngoProfileId: ngoA._id,
          role: "CAMPAIGN_MANAGER",
          status: "ACTIVE",
          membershipVersion: 1,
        },
        {
          userId: modSubmitter.user._id,
          ngoProfileId: ngoA._id,
          role: "COORDINATOR",
          status: "ACTIVE",
          membershipVersion: 1,
        },
      ]);

      // 1. Requirement for NGO A (required 20, onHand 0, shortage 20)
      const reqA = await NGORequirement.create({
        ngoProfileId: ngoA._id,
        category: "FOOD_KITS",
        resourceName: "Emergency Ration Kits",
        unit: "kits",
        requiredQuantity: 20,
        onHandQuantity: 0,
        fulfilledQuantity: 0,
        shortageQuantity: 20,
        urgency: "HIGH",
        location: { city: "Pune", state: "MH", country: "India" },
        requiredByDate: new Date(Date.now() + 7 * 86_400_000),
        status: "OPEN",
      });
      const reqAId = reqA._id.toHexString();

      // Contribution #1 (DELIVERED, 10 kits) & Contribution #2 (for concurrent duplicate test, 5 kits)
      const contrib1 = await Contribution.create({
        requirementId: reqA._id,
        ngoProfileId: ngoA._id,
        contributorUserId: donor.user._id,
        contributionType: "IN_KIND",
        quantity: 10,
        unit: "kits",
        status: "DELIVERED",
      });
      const contribRace = await Contribution.create({
        requirementId: reqA._id,
        ngoProfileId: ngoA._id,
        contributorUserId: donor.user._id,
        contributionType: "IN_KIND",
        quantity: 5,
        unit: "kits",
        status: "VERIFIED",
      });

      // Confirmed incoming ResourceTransfer (NGO B -> NGO A, 5 kits)
      const listingB = await ResourceListing.create({
        ngoProfileId: ngoB._id,
        category: "FOOD_KITS",
        resourceName: "Surplus Ration Kits",
        totalQuantity: 10,
        allocatedQuantity: 5,
        availableQuantity: 5,
        unit: "kits",
        condition: "NEW",
        location: { city: "Mumbai", state: "MH", country: "India" },
        status: "PARTIALLY_ALLOCATED",
      });
      const resReq = await ResourceRequest.create({
        resourceListingId: listingB._id,
        ownerNgoProfileId: ngoB._id,
        requestingNgoProfileId: ngoA._id,
        linkedRequirementId: reqA._id,
        requestedQuantity: 5,
        approvalStatus: "APPROVED",
        fulfillmentStatus: "FULFILLED",
      });
      const transfer = await ResourceTransfer.create({
        resourceRequestId: resReq._id,
        sourceNgoProfileId: ngoB._id,
        receivingNgoProfileId: ngoA._id,
        resourceListingId: listingB._id,
        linkedRequirementId: reqA._id,
        quantityTransferred: 5,
        unit: "kits",
        status: "CONFIRMED",
      });

      // 2. Invalid submissions rejected
      const badClientStatus = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", ownerA.auth)
        .send({
          contributionId: contrib1._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "kits",
          verificationStatus: "VERIFIED",
        });
      expect(badClientStatus.status).toBe(400);

      const badUrl = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", ownerA.auth)
        .send({
          contributionId: contrib1._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "kits",
          evidenceUrls: ["javascript:alert(1)"],
        });
      expect(badUrl.status).toBe(400);

      const badUnit = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", ownerA.auth)
        .send({
          contributionId: contrib1._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "boxes",
        });
      expect(badUnit.status).toBe(400);

      // Unauthorized role (CAMPAIGN_MANAGER) cannot submit or list fulfillments
      const campSubmit = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", campMgrA.auth)
        .send({
          contributionId: contrib1._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "kits",
        });
      expect(campSubmit.status).toBe(403);

      const campList = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/fulfillments`)
        .set("Authorization", campMgrA.auth);
      expect(campList.status).toBe(403);

      // Cross-NGO denied with 404
      const crossList = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/fulfillments`)
        .set("Authorization", ownerB.auth);
      expect(crossList.status).toBe(404);

      // 3. Valid submission by modSubmitter (10 kits from contrib1)
      const create1 = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", modSubmitter.auth)
        .send({
          contributionId: contrib1._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "kits",
          evidenceUrls: ["https://example.org/evidence/handover-1.pdf"],
          notes: "Handed over at Pune camp",
        });
      expect(create1.status).toBe(201);
      expect(create1.body.data.fulfillment.verificationStatus).toBe("PENDING");
      const ful1Id = create1.body.data.fulfillment._id as string;

      // Duplicate submission rejected (409)
      const dup1 = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", ownerA.auth)
        .send({
          contributionId: contrib1._id.toHexString(),
          fulfilledQuantity: 10,
          unit: "kits",
        });
      expect(dup1.status).toBe(409);

      // 4. Valid transfer fulfillment by ownerA (5 kits)
      const create2 = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
        .set("Authorization", ownerA.auth)
        .send({
          resourceTransferId: transfer._id.toHexString(),
          fulfilledQuantity: 5,
          unit: "kits",
          notes: "Received from Seva Beta",
        });
      expect(create2.status).toBe(201);
      const ful2Id = create2.body.data.fulfillment._id as string;

      // 5. Concurrent duplicate submission race on contribRace -> exactly 1 wins (201), 1 conflicts (409)
      const [race1, race2] = await Promise.all([
        request(app)
          .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
          .set("Authorization", ownerA.auth)
          .send({
            contributionId: contribRace._id.toHexString(),
            fulfilledQuantity: 5,
            unit: "kits",
          }),
        request(app)
          .post(`/api/v1/ngos/${ngoAId}/requirements/${reqAId}/fulfillments`)
          .set("Authorization", ownerA.auth)
          .send({
            contributionId: contribRace._id.toHexString(),
            fulfilledQuantity: 5,
            unit: "kits",
          }),
      ]);
      expect([race1.status, race2.status].sort()).toEqual([201, 409]);

      // 6. NGO fulfillment listing: single batched query, enriched requirement, no internal user IDs
      const reqFindSpy = vi.spyOn(NGORequirement, "find");
      const ngoList = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/fulfillments?page=1&limit=10`)
        .set("Authorization", ownerA.auth);
      expect(ngoList.status).toBe(200);
      expect(reqFindSpy).toHaveBeenCalledTimes(1);
      reqFindSpy.mockRestore();
      expect(ngoList.body.data.items).toHaveLength(3);
      const item1 = ngoList.body.data.items.find((i: { id: string }) => i.id === ful1Id);
      expect(item1.requirement.resourceName).toBe("Emergency Ration Kits");
      expect(item1.recordedBy).toBeUndefined();
      expect(item1.verifiedBy).toBeUndefined();

      // 7. Separation of Duties:
      // - NGO owner cannot verify (403)
      const ownerVerify = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful1Id}/verify`)
        .set("Authorization", ownerA.auth)
        .send({ decision: "VERIFIED" });
      expect(ownerVerify.status).toBe(403);

      // - Moderator who submitted ful1 cannot see it in queue or verify it (403 SOD_VIOLATION)
      const modSubQueue = await request(app)
        .get("/api/v1/moderation/fulfillments?verificationStatus=PENDING")
        .set("Authorization", modSubmitter.auth);
      expect(modSubQueue.status).toBe(200);
      expect(
        modSubQueue.body.data.items.some((i: { id: string }) => i.id === ful1Id)
      ).toBe(false);

      const modSubVerify = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful1Id}/verify`)
        .set("Authorization", modSubmitter.auth)
        .send({ decision: "VERIFIED" });
      expect(modSubVerify.status).toBe(403);
      expect(modSubVerify.body.code).toBe("SOD_VIOLATION");

      // 8. Independent Moderator lists queue & VERIFIES ful1 -> atomically updates requirement
      const modRevQueue = await request(app)
        .get("/api/v1/moderation/fulfillments?verificationStatus=PENDING")
        .set("Authorization", modReviewer.auth);
      expect(modRevQueue.status).toBe(200);
      const qFul1 = modRevQueue.body.data.items.find(
        (i: { id: string }) => i.id === ful1Id
      );
      expect(qFul1).toBeDefined();
      expect(qFul1.ngo.organizationName).toBe("Seva Alpha");
      expect(qFul1.requirement.resourceName).toBe("Emergency Ration Kits");

      const verifyOk = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful1Id}/verify`)
        .set("Authorization", modReviewer.auth)
        .send({ decision: "VERIFIED", notes: "Receipt matched delivery" });
      expect(verifyOk.status).toBe(200);
      expect(verifyOk.body.data.fulfillment.verificationStatus).toBe("VERIFIED");
      expect(verifyOk.body.data.requirement.fulfilledQuantity).toBe(10);
      expect(verifyOk.body.data.requirement.shortageQuantity).toBe(10);
      expect(verifyOk.body.data.requirement.status).toBe("PARTIALLY_FULFILLED");

      // Re-verifying finalized fulfillment rejected (409)
      const reVerify = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful1Id}/verify`)
        .set("Authorization", modReviewer.auth)
        .send({ decision: "REJECTED" });
      expect(reVerify.status).toBe(409);

      // 9. Independent Moderator REJECTS ful2 -> fulfilledQuantity remains 10
      const rejectOk = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful2Id}/verify`)
        .set("Authorization", modReviewer.auth)
        .send({ decision: "REJECTED", notes: "Insufficient handover proof" });
      expect(rejectOk.status).toBe(200);
      expect(rejectOk.body.data.fulfillment.verificationStatus).toBe("REJECTED");
      const reqAfterReject = await NGORequirement.findById(reqA._id).lean();
      expect(reqAfterReject?.fulfilledQuantity).toBe(10);

      // 10. NGO sees updated statuses, filters, audit logs & notifications persisted
      const verifiedList = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/fulfillments?verificationStatus=VERIFIED`)
        .set("Authorization", ownerA.auth);
      expect(verifiedList.status).toBe(200);
      expect(verifiedList.body.data.items).toHaveLength(1);
      expect(verifiedList.body.data.items[0].id).toBe(ful1Id);
      expect(verifiedList.body.data.items[0].requirement.fulfilledQuantity).toBe(10);

      const rejectedList = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/fulfillments?verificationStatus=REJECTED`)
        .set("Authorization", ownerA.auth);
      expect(rejectedList.status).toBe(200);
      expect(rejectedList.body.data.items).toHaveLength(1);
      expect(rejectedList.body.data.items[0].notes).toBe("Received from Seva Beta");
      expect(rejectedList.body.data.items[0].verificationNotes).toBe("Insufficient handover proof");

      const audits = await AuditLog.find({
        action: { $in: ["FULFILLMENT_RECORDED", "FULFILLMENT_VERIFIED", "FULFILLMENT_REJECTED"] },
      }).lean();
      expect(audits.length).toBeGreaterThanOrEqual(5);

      const notifs = await Notification.find({
        recipientUserId: modSubmitter.user._id,
        type: "MODERATION",
      }).lean();
      expect(notifs).toHaveLength(1);
    });
  }
);
