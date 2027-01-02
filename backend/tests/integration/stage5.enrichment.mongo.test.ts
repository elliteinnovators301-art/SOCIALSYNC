import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  NGOProfile,
  NGORequirement,
  User,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 5 — Display-name enrichment & terminal status transitions (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_stage5_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "stage5-it-jwt-secret-at-least-32-chars-long!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "stage5-it-csrf-secret-at-least-32-chars-long!!!!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
    };

    const app = createApp({ env });

    async function createTestUser(role: string, fullName: string) {
      const tag = crypto.randomBytes(3).toString("hex");
      const user = await User.create({
        fullName,
        email: `${role.toLowerCase()}.${tag}@example.com`,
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
        .send({ decision: "VERIFIED", notes: "Verified for Stage 5 integration test." });
      expect(verifyRes.status).toBe(200);
      return ngoId;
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

    it("enriches memberships, resource requests, and resource transfers with display names and respects soft-deletes & tenant isolation", async () => {
      const mod = await createTestUser("MODERATOR", "Mod Reviewer");
      const ownerA = await createTestUser("NGO_ADMIN", "Owner A");
      const ownerB = await createTestUser("NGO_ADMIN", "Owner B");
      const ownerC = await createTestUser("NGO_ADMIN", "Owner C");

      const ngoA = await createVerifiedNgo(ownerA.auth, mod.auth, "S5-A-01", "Asha Relief Org");
      const ngoB = await createVerifiedNgo(ownerB.auth, mod.auth, "S5-B-01", "Bharat Aid Trust");
      const ngoC = await createVerifiedNgo(ownerC.auth, mod.auth, "S5-C-01", "Coastal Care");

      // Owner A creates a second NGO so /me/memberships returns multiple enriched org names
      const ngoA2 = await createVerifiedNgo(ownerA.auth, mod.auth, "S5-A-02", "Asha Education Wing");

      const memRes = await request(app)
        .get("/api/v1/me/memberships")
        .set("Authorization", ownerA.auth);
      expect(memRes.status).toBe(200);
      const memNames = (memRes.body.data.memberships as Array<{ organizationName?: string }>).map(
        (m) => m.organizationName
      );
      expect(memNames).toContain("Asha Relief Org");
      expect(memNames).toContain("Asha Education Wing");

      // NGO A lists surplus solar lanterns
      const listingRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/resource-listings`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "ESSENTIAL_SUPPLIES",
          resourceName: "Solar Lanterns",
          totalQuantity: 25,
          unit: "units",
          condition: "NEW",
          location: { city: "Pune", state: "MH", country: "India" },
        });
      expect(listingRes.status).toBe(201);
      const listingId = listingRes.body.data.listing._id as string;

      // NGO B creates a linked requirement
      const reqBRes = await request(app)
        .post(`/api/v1/ngos/${ngoB}/requirements`)
        .set("Authorization", ownerB.auth)
        .send({
          category: "ESSENTIAL_SUPPLIES",
          resourceName: "School Evening Lighting",
          unit: "units",
          requiredQuantity: 20,
          onHandQuantity: 0,
          urgency: "HIGH",
          location: { city: "Delhi", state: "DL", country: "India" },
          requiredByDate: new Date(Date.now() + 20 * 86_400_000).toISOString(),
        });
      expect(reqBRes.status).toBe(201);
      const reqBId = reqBRes.body.data.requirement._id as string;

      // NGO B requests 10 Solar Lanterns from NGO A
      const rrRes = await request(app)
        .post(`/api/v1/ngos/${ngoB}/resource-requests`)
        .set("Authorization", ownerB.auth)
        .send({
          resourceListingId: listingId,
          linkedRequirementId: reqBId,
          requestedQuantity: 10,
          justification: "Night study centers",
        });
      expect(rrRes.status).toBe(201);
      const rrId = rrRes.body.data.request._id as string;

      // NGO A approves -> creates transfer
      const decideRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/resource-requests/${rrId}/decide`)
        .set("Authorization", ownerA.auth)
        .send({ decision: "APPROVED" });
      expect(decideRes.status).toBe(200);

      // Enriched requests on NGO A
      const reqListA = await request(app)
        .get(`/api/v1/ngos/${ngoA}/resource-requests?page=1&limit=10`)
        .set("Authorization", ownerA.auth);
      expect(reqListA.status).toBe(200);
      expect(reqListA.body.data.items[0]).toMatchObject({
        resourceName: "Solar Lanterns",
        unit: "units",
        ownerNgoName: "Asha Relief Org",
        requestingNgoName: "Bharat Aid Trust",
        linkedRequirementName: "School Evening Lighting",
      });

      // Enriched transfers on NGO B
      const trListB = await request(app)
        .get(`/api/v1/ngos/${ngoB}/resource-transfers?page=1&limit=10`)
        .set("Authorization", ownerB.auth);
      expect(trListB.status).toBe(200);
      expect(trListB.body.data.items[0]).toMatchObject({
        resourceName: "Solar Lanterns",
        sourceNgoName: "Asha Relief Org",
        receivingNgoName: "Bharat Aid Trust",
        linkedRequirementName: "School Evening Lighting",
      });

      // Tenant isolation: NGO C sees zero requests/transfers & cannot access NGO A's
      const reqListC = await request(app)
        .get(`/api/v1/ngos/${ngoC}/resource-requests`)
        .set("Authorization", ownerC.auth);
      expect(reqListC.status).toBe(200);
      expect(reqListC.body.data.items).toHaveLength(0);

      const crossRes = await request(app)
        .get(`/api/v1/ngos/${ngoA}/resource-requests`)
        .set("Authorization", ownerC.auth);
      expect(crossRes.status).toBe(404);

      // Soft-delete NGO A2 -> organizationName omitted cleanly in /me/memberships
      await NGOProfile.updateOne({ _id: ngoA2 }, { $set: { isDeleted: true } });
      const memResAfter = await request(app)
        .get("/api/v1/me/memberships")
        .set("Authorization", ownerA.auth);
      expect(memResAfter.status).toBe(200);
      const a2Mem = (
        memResAfter.body.data.memberships as Array<{
          ngoProfileId: string;
          organizationName?: string;
        }>
      ).find((m) => m.ngoProfileId === ngoA2);
      expect(a2Mem?.organizationName).toBeUndefined();
    });

    it("enforces terminal requirement transitions (OPEN -> CANCELLED; blocks FULFILLED/CANCELLED/EXPIRED exits) and campaign cancellation", async () => {
      const mod = await createTestUser("MODERATOR", "Mod Reviewer 2");
      const owner = await createTestUser("NGO_ADMIN", "Owner T");
      const ngoId = await createVerifiedNgo(owner.auth, mod.auth, "S5-T-01", "Transition Org");

      const makeReq = async (name: string) => {
        const res = await request(app)
          .post(`/api/v1/ngos/${ngoId}/requirements`)
          .set("Authorization", owner.auth)
          .send({
            category: "FOOD_KITS",
            resourceName: name,
            unit: "kits",
            requiredQuantity: 10,
            onHandQuantity: 0,
            urgency: "MEDIUM",
            location: { city: "Pune", state: "MH", country: "India" },
            requiredByDate: new Date(Date.now() + 15 * 86_400_000).toISOString(),
          });
        expect(res.status).toBe(201);
        return res.body.data.requirement._id as string;
      };

      const reqCancelId = await makeReq("Cancelable Kits");
      const reqRaceId = await makeReq("Race Kits");
      const reqFulfilledId = await makeReq("Already Fulfilled Kits");
      await NGORequirement.updateOne(
        { _id: reqFulfilledId },
        { $set: { fulfilledQuantity: 10, shortageQuantity: 0, status: "FULFILLED" } }
      );

      // OPEN -> CANCELLED succeeds
      const cancelRes = await request(app)
        .patch(`/api/v1/ngos/${ngoId}/requirements/${reqCancelId}`)
        .set("Authorization", owner.auth)
        .send({ status: "CANCELLED" });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.requirement.status).toBe("CANCELLED");

      // CANCELLED -> EXPIRED rejected with 409
      const exitCancelRes = await request(app)
        .patch(`/api/v1/ngos/${ngoId}/requirements/${reqCancelId}`)
        .set("Authorization", owner.auth)
        .send({ status: "EXPIRED" });
      expect(exitCancelRes.status).toBe(409);

      // FULFILLED -> CANCELLED rejected with 409
      const exitFulfilledRes = await request(app)
        .patch(`/api/v1/ngos/${ngoId}/requirements/${reqFulfilledId}`)
        .set("Authorization", owner.auth)
        .send({ status: "CANCELLED" });
      expect(exitFulfilledRes.status).toBe(409);

      // Concurrent CANCELLED vs EXPIRED: at most one wins, the loser gets 409
      const [r1, r2] = await Promise.all([
        request(app)
          .patch(`/api/v1/ngos/${ngoId}/requirements/${reqRaceId}`)
          .set("Authorization", owner.auth)
          .send({ status: "CANCELLED" }),
        request(app)
          .patch(`/api/v1/ngos/${ngoId}/requirements/${reqRaceId}`)
          .set("Authorization", owner.auth)
          .send({ status: "EXPIRED" }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 409]);

      // Campaign DRAFT -> CANCELLED works via close endpoint, re-closing rejected
      const campRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns`)
        .set("Authorization", owner.auth)
        .send({
          title: "Stage 5 Cancelable Campaign",
          summary: "Short summary for stage 5 cancel test.",
          description: "Full description for verifying campaign cancellation and image support.",
          category: "HEALTHCARE",
          images: [{ url: "https://example.org/cover.jpg", altText: "Cover photo", isCover: true }],
          currency: "INR",
          goalAmountMinor: 500000,
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: new Date(Date.now() + 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        });
      expect(campRes.status).toBe(201);
      expect(campRes.body.data.campaign.images).toHaveLength(1);
      const campId = campRes.body.data.campaign.id as string;

      const closeRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns/${campId}/close`)
        .set("Authorization", owner.auth)
        .send({ status: "CANCELLED" });
      expect(closeRes.status).toBe(200);
      expect(closeRes.body.data.campaign.status).toBe("CANCELLED");

      const recloseRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns/${campId}/close`)
        .set("Authorization", owner.auth)
        .send({ status: "CANCELLED" });
      expect(recloseRes.status).toBe(409);
    });
  }
);
