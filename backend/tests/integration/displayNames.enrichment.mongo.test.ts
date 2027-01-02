import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  Campaign,
  Donation,
  User,
  VolunteerOpportunity,
  VolunteerShift,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "DEF-03 — Batched display-name DTO enrichment (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_def03_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "def03-it-jwt-secret-at-least-32-chars-long!!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "def03-it-csrf-secret-at-least-32-chars-long!!!!!!!",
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
          description: `${name} providing verified community services.`,
          focusAreas: ["HEALTHCARE"],
          address: { line1: "1 Main St", city: "Pune", state: "MH", country: "India" },
          contactEmail: `${regNo.toLowerCase()}@example.org`,
        });
      expect(ngoRes.status).toBe(201);
      const ngoId = ngoRes.body.data.ngo.id as string;

      const verifyRes = await request(app)
        .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
        .set("Authorization", modAuth)
        .send({ decision: "VERIFIED", notes: "Verified for DEF-03 test." });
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

    it("enriches volunteer registrations, attendance, tenant registrations, and tenant donations without leaking PII or violating tenant isolation", async () => {
      const mod = await createTestUser("MODERATOR", "Priya Moderator");
      const ownerA = await createTestUser("NGO_ADMIN", "Asha Owner");
      const ownerB = await createTestUser("NGO_ADMIN", "Bharat Owner");
      const vol1 = await createTestUser("VOLUNTEER", "Ananya Deshmukh");
      const vol2 = await createTestUser("VOLUNTEER", "Deleted Volunteer");
      const donor = await createTestUser("DONOR", "Rohan Donor");

      const ngoA = await createVerifiedNgo(ownerA.auth, mod.auth, "DEF03-A-01", "Asha Relief");
      const ngoB = await createVerifiedNgo(ownerB.auth, mod.auth, "DEF03-B-01", "Bharat Care");

      // Create active campaign on NGO A and soft-deleted campaign on NGO A
      const campRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/campaigns`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Clean Water Mission",
          summary: "Clean drinking water filters for rural schools.",
          description: "Install and maintain community filtration units across 12 villages.",
          category: "HEALTHCARE",
          currency: "INR",
          goalAmountMinor: 5000000,
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: new Date(Date.now() - 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      expect(campRes.status).toBe(201);
      const campaignId = campRes.body.data.campaign.id as string;

      const deletedCamp = await Campaign.create({
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        createdByUserId: ownerA.user._id,
        title: "Old Deleted Campaign",
        slug: `old-deleted-camp-${crypto.randomBytes(3).toString("hex")}`,
        summary: "Archived campaign summary for testing fallback.",
        description: "Archived campaign description for soft-delete test.",
        category: "EDUCATION",
        currency: "INR",
        goalAmountMinor: 100000,
        location: { city: "Pune", state: "MH", country: "India" },
        startDate: new Date(Date.now() - 10 * 86_400_000),
        endDate: new Date(Date.now() + 10 * 86_400_000),
        status: "DRAFT",
        isDeleted: true,
      });

      // Insert donations for NGO A (one active campaign, one deleted campaign)
      await Donation.create([
        {
          donorUserId: donor.user._id,
          campaignId: new mongoose.Types.ObjectId(campaignId),
          ngoProfileId: new mongoose.Types.ObjectId(ngoA),
          amountMinor: 250000,
          currency: "INR",
          donationType: "CAMPAIGN_SUPPORT",
          isSandbox: true,
          sandboxTransactionRef: `SBX-DEF03-1-${Date.now()}`,
          idempotencyKey: `idem-def03-1-${Date.now()}`,
          donationDate: new Date(),
          status: "SUCCEEDED",
          isAnonymous: false,
        },
        {
          donorUserId: donor.user._id,
          campaignId: deletedCamp._id,
          ngoProfileId: new mongoose.Types.ObjectId(ngoA),
          amountMinor: 100000,
          currency: "INR",
          donationType: "CAMPAIGN_SUPPORT",
          isSandbox: true,
          sandboxTransactionRef: `SBX-DEF03-2-${Date.now()}`,
          idempotencyKey: `idem-def03-2-${Date.now()}`,
          donationDate: new Date(),
          status: "SUCCEEDED",
          isAnonymous: false,
        },
      ]);

      // Opportunity & shift for NGO A
      const oppRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/opportunities`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Nutrition Pack Assembly",
          description: "Assemble family food kits for weekly outreach drives.",
          requiredSkills: ["logistics"],
          location: { city: "Pune", state: "MH", country: "India", isRemote: false },
          requiredVolunteers: 10,
          status: "OPEN",
          registrationMode: "INSTANT_CONFIRMATION",
        });
      expect(oppRes.status).toBe(201);
      const oppId = oppRes.body.data.opportunity._id as string;

      const shiftRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/opportunities/${oppId}/shifts`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Saturday Morning Packing",
          startTime: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          endTime: new Date(Date.now() + 2 * 86_400_000 + 4 * 3_600_000).toISOString(),
          location: "Shivajinagar Depot",
          maxCapacity: 5,
        });
      expect(shiftRes.status).toBe(201);
      const shiftId = shiftRes.body.data.shift._id as string;

      // Register both volunteers
      const reg1 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol1.auth);
      expect(reg1.status).toBe(201);
      const reg1Id = reg1.body.data.registration._id as string;

      const reg2 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol2.auth);
      expect(reg2.status).toBe(201);

      // Soft-delete vol2 after registration to verify fallback behavior
      await User.updateOne({ _id: vol2.user._id }, { $set: { isDeleted: true } });

      // Record attendance for vol1
      const attRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}/attendance`)
        .set("Authorization", ownerA.auth)
        .send({ status: "PRESENT", hoursLogged: 4, notes: "Prompt and helpful." });
      expect(attRes.status).toBe(201);

      // 1. Volunteer my registrations enriched with opportunityTitle + shiftTitle
      const myRegsRes = await request(app)
        .get("/api/v1/volunteers/me/registrations?page=1&limit=5")
        .set("Authorization", vol1.auth);
      expect(myRegsRes.status).toBe(200);
      expect(myRegsRes.body.data.pagination.total).toBe(1);
      expect(myRegsRes.body.data.items[0].opportunityTitle).toBe("Nutrition Pack Assembly");
      expect(myRegsRes.body.data.items[0].shiftTitle).toBe("Saturday Morning Packing");

      // 2. Volunteer my attendance enriched with shiftTitle + opportunityTitle
      const myAttRes = await request(app)
        .get("/api/v1/volunteers/me/attendance?page=1&limit=5")
        .set("Authorization", vol1.auth);
      expect(myAttRes.status).toBe(200);
      expect(myAttRes.body.data.items[0].shiftTitle).toBe("Saturday Morning Packing");
      expect(myAttRes.body.data.items[0].opportunityTitle).toBe("Nutrition Pack Assembly");

      // 3. NGO A tenant registrations enriched with volunteerName ONLY (no PII) + opportunityTitle + shiftTitle
      const tenantRegsRes = await request(app)
        .get(`/api/v1/ngos/${ngoA}/registrations?page=1&limit=10&status=APPROVED`)
        .set("Authorization", ownerA.auth);
      expect(tenantRegsRes.status).toBe(200);
      expect(tenantRegsRes.body.data.pagination.total).toBe(2);

      const itemVol1 = tenantRegsRes.body.data.items.find(
        (r: { volunteerUserId: string }) => r.volunteerUserId === vol1.user._id.toHexString()
      );
      const itemVol2 = tenantRegsRes.body.data.items.find(
        (r: { volunteerUserId: string }) => r.volunteerUserId === vol2.user._id.toHexString()
      );

      expect(itemVol1.volunteerName).toBe("Ananya Deshmukh");
      expect(itemVol1.opportunityTitle).toBe("Nutrition Pack Assembly");
      expect(itemVol1.shiftTitle).toBe("Saturday Morning Packing");
      // Must NOT expose sensitive user fields
      expect(itemVol1.email).toBeUndefined();
      expect(itemVol1.passwordHash).toBeUndefined();
      expect(itemVol1.phone).toBeUndefined();
      // Soft-deleted user omits volunteerName so UI shows clean fallback
      expect(itemVol2.volunteerName).toBeUndefined();
      expect(itemVol2.shiftTitle).toBe("Saturday Morning Packing");

      // 4. Tenant isolation: NGO B cannot read NGO A registrations (404 anti-enumeration)
      const crossTenantRes = await request(app)
        .get(`/api/v1/ngos/${ngoA}/registrations`)
        .set("Authorization", ownerB.auth);
      expect(crossTenantRes.status).toBe(404);

      // NGO B sees zero registrations of its own
      const ngoBRegsRes = await request(app)
        .get(`/api/v1/ngos/${ngoB}/registrations`)
        .set("Authorization", ownerB.auth);
      expect(ngoBRegsRes.status).toBe(200);
      expect(ngoBRegsRes.body.data.items).toHaveLength(0);

      // 5. NGO A tenant donations enriched with campaign { id, title } and fallback for deleted campaign
      const donationsRes = await request(app)
        .get(`/api/v1/ngos/${ngoA}/donations?page=1&limit=10`)
        .set("Authorization", ownerA.auth);
      expect(donationsRes.status).toBe(200);
      expect(donationsRes.body.data.pagination.total).toBe(2);
      const activeDon = donationsRes.body.data.items.find(
        (d: { campaignId: string }) => d.campaignId === campaignId
      );
      const deletedDon = donationsRes.body.data.items.find(
        (d: { campaignId: string }) => d.campaignId === deletedCamp._id.toHexString()
      );
      expect(activeDon.campaign).toEqual({
        id: campaignId,
        title: "Clean Water Mission",
      });
      expect(deletedDon.campaign).toBeUndefined();

      // 6. Missing shift/opportunity graceful omission on listMyRegistrations
      await VolunteerShift.deleteOne({ _id: shiftId });
      await VolunteerOpportunity.deleteOne({ _id: oppId });
      const missingRes = await request(app)
        .get("/api/v1/volunteers/me/registrations?page=1&limit=5")
        .set("Authorization", vol1.auth);
      expect(missingRes.status).toBe(200);
      expect(missingRes.body.data.items[0].opportunityTitle).toBeUndefined();
      expect(missingRes.body.data.items[0].shiftTitle).toBeUndefined();
    });
  }
);
