import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  ConsentRecord,
  NGOMembership,
  User,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Module 6 Stage 3 — Campaign Consent Retrieval, RBAC & Append-Only Integrity (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_m6s3_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 2000,
      JWT_ACCESS_SECRET: "m6s3-it-jwt-secret-at-least-32-chars-long!!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "m6s3-it-csrf-secret-at-least-32-chars-long!!!!!!!",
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
        fullName: `M6S3 ${tag}`,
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

    async function createVerifiedNgoAndCampaign(
      ownerAuth: string,
      modAuth: string,
      tag: string
    ) {
      const ngoRes = await request(app)
        .post("/api/v1/ngos")
        .set("Authorization", ownerAuth)
        .send({
          organizationName: `Consent NGO ${tag}`,
          registrationNumber: `M6S3-${tag}-${crypto.randomBytes(2).toString("hex")}`,
          description: `Verified NGO ${tag} for Stage 3 consent integration testing.`,
          focusAreas: ["HEALTHCARE"],
          address: {
            line1: "1 Main St",
            city: "Pune",
            state: "MH",
            country: "India",
          },
          contactEmail: `${tag.toLowerCase()}@example.org`,
        });
      expect(ngoRes.status).toBe(201);
      const ngoId = ngoRes.body.data.ngo.id as string;

      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
            .set("Authorization", modAuth)
            .send({ decision: "VERIFIED", notes: "Verified for M6S3 testing." })
        ).status
      ).toBe(200);

      const campRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/campaigns`)
        .set("Authorization", ownerAuth)
        .send({
          title: `Campaign ${tag} Consent`,
          summary: "Summary for campaign consent integration testing.",
          description:
            "Detailed description for campaign consent retrieval and security verification.",
          category: "HEALTHCARE",
          goalAmountMinor: 50000,
          currency: "INR",
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: new Date(Date.now() + 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      expect(campRes.status).toBe(201);
      return { ngoId, campaignId: campRes.body.data.campaign.id as string };
    }

    beforeAll(async () => {
      if (
        dbName === "socialsync_db" ||
        !dbName.startsWith("socialsync_m6s3_it_")
      ) {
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
          dbName.startsWith("socialsync_m6s3_it_")
        ) {
          await mongoose.connection.dropDatabase();
        }
      } finally {
        await mongoose.disconnect();
      }
    });

    it("enforces strict RBAC, cross-NGO isolation, safe DTOs, filters, and append-only history on GET /consents/campaign/:campaignId", async () => {
      const mod = await createTestUser("MODERATOR", "Mod");
      const admin = await createTestUser("PLATFORM_ADMIN", "Admin");
      const ownerA = await createTestUser("NGO_ADMIN", "OwnerA");
      const cmA = await createTestUser("DONOR", "CampMgrA");
      const fmA = await createTestUser("DONOR", "FinMgrA");
      const coordA = await createTestUser("DONOR", "CoordA");
      const suspCmA = await createTestUser("DONOR", "SuspCmA");
      const ownerB = await createTestUser("NGO_ADMIN", "OwnerB");
      const donor = await createTestUser("DONOR", "Donor");
      const volunteer = await createTestUser("VOLUNTEER", "Volunteer");

      const ngoA = await createVerifiedNgoAndCampaign(ownerA.auth, mod.auth, "A");
      const ngoB = await createVerifiedNgoAndCampaign(ownerB.auth, mod.auth, "B");

      await NGOMembership.create([
        {
          ngoProfileId: new mongoose.Types.ObjectId(ngoA.ngoId),
          userId: cmA.user._id,
          role: "CAMPAIGN_MANAGER",
          status: "ACTIVE",
        },
        {
          ngoProfileId: new mongoose.Types.ObjectId(ngoA.ngoId),
          userId: fmA.user._id,
          role: "FINANCE_MANAGER",
          status: "ACTIVE",
        },
        {
          ngoProfileId: new mongoose.Types.ObjectId(ngoA.ngoId),
          userId: coordA.user._id,
          role: "COORDINATOR",
          status: "ACTIVE",
        },
        {
          ngoProfileId: new mongoose.Types.ObjectId(ngoA.ngoId),
          userId: suspCmA.user._id,
          role: "CAMPAIGN_MANAGER",
          status: "SUSPENDED",
        },
      ]);

      // Record user-level consent (must NOT appear in campaign endpoint)
      await request(app)
        .post("/api/v1/consents")
        .set("Authorization", donor.auth)
        .send({ consentType: "COMMUNICATIONS", status: "GRANTED" });

      // Record beneficiary consent history on NGO A campaign (GRANTED -> WITHDRAWN -> GRANTED)
      const g1 = await request(app)
        .post(`/api/v1/ngos/${ngoA.ngoId}/consents/beneficiary`)
        .set("Authorization", cmA.auth)
        .send({
          subjectUserId: donor.user._id.toString(),
          consentType: "BENEFICIARY_STORY_PUBLICATION",
          status: "GRANTED",
          campaignId: ngoA.campaignId,
          notes: "Initial signed consent",
        });
      expect(g1.status).toBe(201);

      await new Promise((r) => setTimeout(r, 15));
      const w1 = await request(app)
        .post(`/api/v1/ngos/${ngoA.ngoId}/consents/beneficiary`)
        .set("Authorization", ownerA.auth)
        .send({
          subjectUserId: donor.user._id.toString(),
          consentType: "BENEFICIARY_STORY_PUBLICATION",
          status: "WITHDRAWN",
          campaignId: ngoA.campaignId,
        });
      expect(w1.status).toBe(201);

      await new Promise((r) => setTimeout(r, 15));
      const g2 = await request(app)
        .post(`/api/v1/ngos/${ngoA.ngoId}/consents/beneficiary`)
        .set("Authorization", ownerA.auth)
        .send({
          subjectUserId: donor.user._id.toString(),
          consentType: "BENEFICIARY_MEDIA_PUBLICATION",
          status: "GRANTED",
          campaignId: ngoA.campaignId,
        });
      expect(g2.status).toBe(201);

      // Record consent on NGO B campaign (must NOT leak into NGO A campaign)
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoB.ngoId}/consents/beneficiary`)
            .set("Authorization", ownerB.auth)
            .send({
              subjectUserId: volunteer.user._id.toString(),
              consentType: "BENEFICIARY_STORY_PUBLICATION",
              status: "GRANTED",
              campaignId: ngoB.campaignId,
            })
        ).status
      ).toBe(201);

      // Unauthenticated -> 401
      expect(
        (await request(app).get(`/api/v1/consents/campaign/${ngoA.campaignId}`))
          .status
      ).toBe(401);

      // Invalid campaign ID / nonexistent / invalid filters
      expect(
        (
          await request(app)
            .get("/api/v1/consents/campaign/not-an-object-id")
            .set("Authorization", ownerA.auth)
        ).status
      ).toBe(400);
      expect(
        (
          await request(app)
            .get(`/api/v1/consents/campaign/${new mongoose.Types.ObjectId()}`)
            .set("Authorization", ownerA.auth)
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .get(`/api/v1/consents/campaign/${ngoA.campaignId}?status=INVALID`)
            .set("Authorization", ownerA.auth)
        ).status
      ).toBe(400);

      // Unauthorized roles & cross-NGO -> 403
      for (const denied of [ownerB, donor, volunteer, fmA, coordA, suspCmA]) {
        const res = await request(app)
          .get(`/api/v1/consents/campaign/${ngoA.campaignId}`)
          .set("Authorization", denied.auth);
        expect(res.status).toBe(403);
      }

      // Authorized roles -> 200 (concurrent requests)
      const [rOwner, rCm, rMod, rAdmin] = await Promise.all([
        request(app)
          .get(`/api/v1/consents/campaign/${ngoA.campaignId}`)
          .set("Authorization", ownerA.auth),
        request(app)
          .get(`/api/v1/consents/campaign/${ngoA.campaignId}`)
          .set("Authorization", cmA.auth),
        request(app)
          .get(`/api/v1/consents/campaign/${ngoA.campaignId}`)
          .set("Authorization", mod.auth),
        request(app)
          .get(`/api/v1/consents/campaign/${ngoA.campaignId}`)
          .set("Authorization", admin.auth),
      ]);
      for (const res of [rOwner, rCm, rMod, rAdmin]) {
        expect(res.status).toBe(200);
        expect(res.body.data.items).toHaveLength(3);
      }

      // Safe DTO shape check (zero internal fields or PII)
      const sample = rOwner.body.data.items[0];
      expect(sample.id).toBeDefined();
      expect(sample._id).toBeUndefined();
      expect(sample.__v).toBeUndefined();
      expect(sample.updatedAt).toBeUndefined();
      expect(sample.email).toBeUndefined();
      expect(sample.phone).toBeUndefined();
      expect(JSON.stringify(rOwner.body.data.items)).not.toContain(
        donor.user.email
      );

      // Filtering by consentType & status
      const filtered = await request(app)
        .get(
          `/api/v1/consents/campaign/${ngoA.campaignId}?consentType=BENEFICIARY_STORY_PUBLICATION&status=WITHDRAWN`
        )
        .set("Authorization", ownerA.auth);
      expect(filtered.status).toBe(200);
      expect(filtered.body.data.items).toHaveLength(1);
      expect(filtered.body.data.items[0].status).toBe("WITHDRAWN");
      expect(filtered.body.data.items[0].withdrawnAt).toBeDefined();

      // Append-only immutability safeguard remains intact
      await expect(
        ConsentRecord.updateOne(
          { _id: g1.body.data.consent._id },
          { $set: { status: "WITHDRAWN" } }
        )
      ).rejects.toThrow(/immutable/i);
      await expect(
        ConsentRecord.deleteOne({ _id: g1.body.data.consent._id })
      ).rejects.toThrow(/immutable/i);
    });
  }
);
