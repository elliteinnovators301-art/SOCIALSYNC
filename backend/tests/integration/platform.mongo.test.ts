import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { ALL_MODELS } from "../../src/models";
import { AuditLog } from "../../src/models/AuditLog";
import { Campaign } from "../../src/models/Campaign";
import { ConsentRecord } from "../../src/models/ConsentRecord";
import { NGORequirement } from "../../src/models/NGORequirement";
import { Notification } from "../../src/models/Notification";
import { ResourceListing } from "../../src/models/ResourceListing";
import { User } from "../../src/models/User";
import { VolunteerProfile } from "../../src/models/VolunteerProfile";
import { VolunteerShift } from "../../src/models/VolunteerShift";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "SOCIALSYNC end-to-end platform, multi-NGO isolation & concurrency (live MongoDB rs0)",
  () => {
    const dbName = `socialsync_e2e_test_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "e2e-jwt-access-secret-at-least-32-chars-long!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-client",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "e2e-csrf-secret-at-least-32-characters-long!!!!",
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

    it("enforces full end-to-end NGO, campaign, donation, volunteer, resource, finance, consent, notification, and audit invariants", async () => {
      const ownerA = await createTestUser("NGO_ADMIN", "ownerA");
      const ownerB = await createTestUser("NGO_ADMIN", "ownerB");
      const ownerC = await createTestUser("NGO_ADMIN", "ownerC");
      const mod = await createTestUser("MODERATOR", "mod1");
      const admin = await createTestUser("PLATFORM_ADMIN", "admin1");
      const donor = await createTestUser("DONOR", "donor1");
      const vol1 = await createTestUser("VOLUNTEER", "vol1");
      const vol2 = await createTestUser("VOLUNTEER", "vol2");

      // 1. Create NGO-A, NGO-B, NGO-C (atomic owner bootstrap)
      const createNgo = (auth: string, name: string, reg: string, city: string) =>
        request(app)
          .post("/api/v1/ngos")
          .set("Authorization", auth)
          .send({
            organizationName: name,
            registrationNumber: reg,
            description: `${name} serving communities sustainably.`,
            focusAreas: ["education", "food_relief"],
            address: { line1: "10 Charity Rd", city, state: "MH", country: "IN" },
            contactEmail: `${reg.toLowerCase()}@example.org`,
          });

      const resA = await createNgo(ownerA.auth, "Alpha Relief", "REG-A-001", "Pune");
      expect(resA.status).toBe(201);
      const ngoAId = resA.body.data.ngo.id as string;
      expect(resA.body.data.ownerMembership.role).toBe("NGO_OWNER");

      const resB = await createNgo(ownerB.auth, "Beta Aid", "REG-B-001", "Mumbai");
      expect(resB.status).toBe(201);
      const ngoBId = resB.body.data.ngo.id as string;

      const resC = await createNgo(ownerC.auth, "Gamma Care", "REG-C-001", "Delhi");
      expect(resC.status).toBe(201);
      const ngoCId = resC.body.data.ngo.id as string;

      // Cross-tenant anti-enumeration check: ownerB reading NGO-A gets 404
      const crossRead = await request(app)
        .get(`/api/v1/ngos/${ngoAId}`)
        .set("Authorization", ownerB.auth);
      expect(crossRead.status).toBe(404);

      // 2. PENDING NGO can create DRAFT campaign but cannot submit (C-02 Option A)
      const draftRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/campaigns`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Clean Water Drive",
          summary: "Clean drinking water access for rural schools.",
          description: "Providing safe water filtration units to 12 village schools.",
          category: "HEALTHCARE",
          currency: "INR",
          goalAmountMinor: 500_000,
          location: { city: "Pune", state: "MH", country: "IN" },
          startDate: new Date().toISOString(),
          endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        });
      expect(draftRes.status).toBe(201);
      const campaignId = draftRes.body.data.campaign.id as string;

      const unverifiedSubmit = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/campaigns/${campaignId}/submit`)
        .set("Authorization", ownerA.auth);
      expect(unverifiedSubmit.status).toBe(403);
      expect(unverifiedSubmit.body.code).toBe("NGO_NOT_VERIFIED");

      // Public list excludes DRAFT campaign
      const pubCampBefore = await request(app).get("/api/v1/campaigns");
      expect(pubCampBefore.body.data.items).toHaveLength(0);

      // Self-verify blocked (SoD)
      const ownerAsAdmin = await createTestUser("PLATFORM_ADMIN", "selfcheck");
      const selfNgo = await createNgo(ownerAsAdmin.auth, "Self NGO", "REG-S-001", "Goa");
      const selfVerify = await request(app)
        .post(`/api/v1/moderation/ngos/${selfNgo.body.data.ngo.id}/verify`)
        .set("Authorization", ownerAsAdmin.auth)
        .send({ decision: "VERIFIED", notes: "Trying to self verify" });
      expect(selfVerify.status).toBe(403);
      expect(selfVerify.body.code).toBe("SOD_VIOLATION");

      // Moderator verifies NGO-A, NGO-B, NGO-C
      for (const id of [ngoAId, ngoBId, ngoCId]) {
        const v = await request(app)
          .post(`/api/v1/moderation/ngos/${id}/verify`)
          .set("Authorization", mod.auth)
          .send({ decision: "VERIFIED", notes: "All documents verified." });
        expect(v.status).toBe(200);
      }

      // Now NGO-A submits -> Moderator approves -> NGO-A publishes ACTIVE
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/campaigns/${campaignId}/submit`)
            .set("Authorization", ownerA.auth)
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/campaigns/${campaignId}/decide`)
            .set("Authorization", mod.auth)
            .send({ decision: "APPROVED", notes: "Campaign looks valid." })
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/campaigns/${campaignId}/publish`)
            .set("Authorization", ownerA.auth)
        ).status
      ).toBe(200);

      const pubCampAfter = await request(app).get("/api/v1/campaigns");
      expect(pubCampAfter.body.data.items).toHaveLength(1);

      // 3. Concurrent idempotent sandbox donations + anonymous masking + concurrent reversal
      const idemKey = "sandbox-idem-key-0001";
      const [don1, don2] = await Promise.all([
        request(app)
          .post(`/api/v1/campaigns/${campaignId}/donations`)
          .set("Authorization", donor.auth)
          .set("Idempotency-Key", idemKey)
          .send({ amountMinor: 25_000, currency: "INR", isAnonymous: true }),
        request(app)
          .post(`/api/v1/campaigns/${campaignId}/donations`)
          .set("Authorization", donor.auth)
          .set("Idempotency-Key", idemKey)
          .send({ amountMinor: 25_000, currency: "INR", isAnonymous: true }),
      ]);
      expect([don1.status, don2.status].sort()).toEqual([200, 201]);
      const donationId = don1.body.data.donation.id as string;
      expect(don2.body.data.donation.id).toBe(donationId);

      // Mismatched replay rejected
      const mismatch = await request(app)
        .post(`/api/v1/campaigns/${campaignId}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", idemKey)
        .send({ amountMinor: 99_999, currency: "INR" });
      expect(mismatch.status).toBe(409);

      const campAfterDon = await Campaign.findById(campaignId).lean();
      expect(campAfterDon?.totalRaisedMinor).toBe(25_000);
      expect(campAfterDon?.successfulDonationCount).toBe(1);

      // Tenant sees masked donor identity
      const tenantDonations = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/donations`)
        .set("Authorization", ownerA.auth);
      expect(tenantDonations.status).toBe(200);
      expect(tenantDonations.body.data.items[0].isIdentityMasked).toBe(true);
      expect(tenantDonations.body.data.items[0].donorUserId).toBeUndefined();

      // PLATFORM_ADMIN unmask works & logs audit event
      const unmasked = await request(app)
        .get(`/api/v1/moderation/donations/${donationId}/unmask`)
        .set("Authorization", admin.auth);
      expect(unmasked.status).toBe(200);
      expect(unmasked.body.data.donation.donorEmail).toBe(donor.user.email);

      // Concurrent double reversal: exactly 1 succeeds, 1 conflicts
      const [rev1, rev2] = await Promise.all([
        request(app)
          .post(`/api/v1/moderation/donations/${donationId}/reverse`)
          .set("Authorization", mod.auth)
          .send({ reversalReason: "Donor requested sandbox reversal" }),
        request(app)
          .post(`/api/v1/moderation/donations/${donationId}/reverse`)
          .set("Authorization", mod.auth)
          .send({ reversalReason: "Duplicate reversal race test" }),
      ]);
      expect([rev1.status, rev2.status].sort()).toEqual([200, 409]);

      const campAfterRev = await Campaign.findById(campaignId).lean();
      expect(campAfterRev?.totalRaisedMinor).toBe(0);
      expect(campAfterRev?.successfulDonationCount).toBe(0);

      // 4. Volunteer shift capacity concurrency + attendance invariant
      await request(app)
        .put("/api/v1/volunteers/me/profile")
        .set("Authorization", vol1.auth)
        .send({
          skills: ["logistics"],
          preferredLocation: { city: "Pune", state: "MH", country: "IN" },
        });
      const oppRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/opportunities`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Field Water Distribution",
          description: "Help distribute water filters to rural schools.",
          requiredSkills: ["logistics"],
          location: { city: "Pune", state: "MH", country: "IN" },
          requiredVolunteers: 1,
        });
      expect(oppRes.status).toBe(201);
      const oppId = oppRes.body.data.opportunity._id as string;

      const shiftRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/opportunities/${oppId}/shifts`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Morning Shift",
          startTime: new Date(Date.now() + 86_400_000).toISOString(),
          endTime: new Date(Date.now() + 90_000_000).toISOString(),
          location: "Village Hall",
          maxCapacity: 1,
        });
      expect(shiftRes.status).toBe(201);
      const shiftId = shiftRes.body.data.shift._id as string;

      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
          .set("Authorization", vol1.auth),
        request(app)
          .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
          .set("Authorization", vol2.auth),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([201, 409]);
      const winningReg = r1.status === 201 ? r1 : r2;
      const winningVol = r1.status === 201 ? vol1 : vol2;
      const regId = winningReg.body.data.registration._id as string;

      // Record attendance -> MUST NOT alter confirmedCount!
      const attRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/registrations/${regId}/attendance`)
        .set("Authorization", ownerA.auth)
        .send({ status: "PRESENT", hoursLogged: 4 });
      expect(attRes.status).toBe(201);
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(1);

      if (winningVol.user._id.equals(vol1.user._id)) {
        const vp = await VolunteerProfile.findOne({ userId: vol1.user._id }).lean();
        expect(vp?.totalVerifiedHours).toBe(4);
      }

      // Withdraw releases slot
      const withdrawRes = await request(app)
        .post(`/api/v1/volunteers/me/registrations/${regId}/withdraw`)
        .set("Authorization", winningVol.auth);
      expect(withdrawRes.status).toBe(200);
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(0);

      // 5. Resource double-allocation concurrency + dual-tenant transfer + fulfillment
      const reqBRes = await request(app)
        .post(`/api/v1/ngos/${ngoBId}/requirements`)
        .set("Authorization", ownerB.auth)
        .send({
          category: "FOOD_KITS",
          resourceName: "Ration Kits",
          unit: "kits",
          requiredQuantity: 10,
          onHandQuantity: 2,
          location: { city: "Mumbai", state: "MH", country: "IN" },
          requiredByDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        });
      expect(reqBRes.status).toBe(201);
      const reqBId = reqBRes.body.data.requirement._id as string;

      const listRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/resource-listings`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "FOOD_KITS",
          resourceName: "Surplus Ration Kits",
          totalQuantity: 10,
          unit: "kits",
          location: { city: "Pune", state: "MH", country: "IN" },
        });
      expect(listRes.status).toBe(201);
      const listingId = listRes.body.data.listing._id as string;

      const rrB = await request(app)
        .post(`/api/v1/ngos/${ngoBId}/resource-requests`)
        .set("Authorization", ownerB.auth)
        .send({
          resourceListingId: listingId,
          linkedRequirementId: reqBId,
          requestedQuantity: 7,
        });
      const rrC = await request(app)
        .post(`/api/v1/ngos/${ngoCId}/resource-requests`)
        .set("Authorization", ownerC.auth)
        .send({
          resourceListingId: listingId,
          requestedQuantity: 7,
        });
      expect(rrB.status).toBe(201);
      expect(rrC.status).toBe(201);

      // Owner A approves both concurrently -> only 1 may succeed (7 + 7 > 10)!
      const [decB, decC] = await Promise.all([
        request(app)
          .post(`/api/v1/ngos/${ngoAId}/resource-requests/${rrB.body.data.request._id}/decide`)
          .set("Authorization", ownerA.auth)
          .send({ decision: "APPROVED" }),
        request(app)
          .post(`/api/v1/ngos/${ngoAId}/resource-requests/${rrC.body.data.request._id}/decide`)
          .set("Authorization", ownerA.auth)
          .send({ decision: "APPROVED" }),
      ]);
      expect([decB.status, decC.status].sort()).toEqual([200, 409]);

      const listingAfter = await ResourceListing.findById(listingId).lean();
      expect(listingAfter?.allocatedQuantity).toBe(7);
      expect(listingAfter?.availableQuantity).toBe(3);

      // Complete transfer & fulfillment if NGO-B won the race
      if (decB.status === 200) {
        const transferId = decB.body.data.transfer._id as string;
        await request(app)
          .post(`/api/v1/ngos/${ngoAId}/resource-transfers/${transferId}/status`)
          .set("Authorization", ownerA.auth)
          .send({ status: "IN_TRANSIT" });
        await request(app)
          .post(`/api/v1/ngos/${ngoAId}/resource-transfers/${transferId}/status`)
          .set("Authorization", ownerA.auth)
          .send({ status: "DELIVERED" });
        const conf = await request(app)
          .post(`/api/v1/ngos/${ngoBId}/resource-transfers/${transferId}/confirm`)
          .set("Authorization", ownerB.auth);
        expect(conf.status).toBe(200);

        const ful1 = await request(app)
          .post(`/api/v1/ngos/${ngoBId}/requirements/${reqBId}/fulfillments`)
          .set("Authorization", ownerB.auth)
          .send({
            resourceTransferId: transferId,
            fulfilledQuantity: 7,
            unit: "kits",
          });
        expect(ful1.status).toBe(201);
        const fulDup = await request(app)
          .post(`/api/v1/ngos/${ngoBId}/requirements/${reqBId}/fulfillments`)
          .set("Authorization", ownerB.auth)
          .send({
            resourceTransferId: transferId,
            fulfilledQuantity: 1,
            unit: "kits",
          });
        expect(fulDup.status).toBe(409);

        const ver = await request(app)
          .post(`/api/v1/moderation/fulfillments/${ful1.body.data.fulfillment._id}/verify`)
          .set("Authorization", mod.auth)
          .send({ decision: "VERIFIED" });
        expect(ver.status).toBe(200);
        const reqAfter = await NGORequirement.findById(reqBId).lean();
        expect(reqAfter?.fulfilledQuantity).toBe(7);
        expect(reqAfter?.shortageQuantity).toBe(1);
        expect(reqAfter?.status).toBe("PARTIALLY_FULFILLED");
      }

      // 6. Expenses & receipts + void + impact report + notifications + consent + audit logs
      const expRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/campaigns/${campaignId}/expenses`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "SUPPLIES",
          amountMinor: 12_000,
          currency: "INR",
          description: "Filter cartridges purchased",
          expenseDate: new Date().toISOString(),
          receiptUrl: "/uploads/receipts/filter-001.pdf",
        });
      expect(expRes.status).toBe(201);
      expect(expRes.body.data.expense.receiptUrl).toBeUndefined();
      const expId = expRes.body.data.expense._id as string;

      const listExp = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/expenses`)
        .set("Authorization", ownerA.auth);
      expect(listExp.body.data.items[0].receiptUrl).toBeUndefined();

      const receipt = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/expenses/${expId}/receipt`)
        .set("Authorization", ownerA.auth);
      expect(receipt.status).toBe(200);
      expect(receipt.body.data.receiptUrl).toBe("/uploads/receipts/filter-001.pdf");

      const voidRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/expenses/${expId}/void`)
        .set("Authorization", ownerA.auth)
        .send({ voidReason: "Duplicate invoice entered in error" });
      expect(voidRes.status).toBe(200);
      expect((await Campaign.findById(campaignId).lean())?.totalSpentMinor).toBe(0);

      // Impact report lifecycle
      const impRes = await request(app)
        .post(`/api/v1/ngos/${ngoAId}/impact-reports`)
        .set("Authorization", ownerA.auth)
        .send({
          campaignId,
          title: "Mid-Term Water Impact",
          beneficiariesReached: 450,
          outcomesAchieved: "Installed clean water filtration in 4 schools.",
          reportingPeriodStart: new Date(Date.now() - 10 * 86_400_000).toISOString(),
          reportingPeriodEnd: new Date().toISOString(),
        });
      expect(impRes.status).toBe(201);
      const reportId = impRes.body.data.report._id as string;
      expect(
        (
          await request(app)
            .post(`/api/v1/ngos/${ngoAId}/impact-reports/${reportId}/submit`)
            .set("Authorization", ownerA.auth)
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .post(`/api/v1/moderation/impact-reports/${reportId}/verify`)
            .set("Authorization", mod.auth)
            .send({ decision: "VERIFIED" })
        ).status
      ).toBe(200);
      const pubImp = await request(app).get(
        `/api/v1/campaigns/${campaignId}/impact-reports`
      );
      expect(pubImp.body.data.items).toHaveLength(1);

      // Notifications isolation
      const note = await Notification.create({
        recipientUserId: donor.user._id,
        type: "DONATION",
        title: "Thank you",
        message: "Your sandbox donation succeeded.",
      });
      expect(
        (
          await request(app)
            .patch(`/api/v1/notifications/${note._id}/read`)
            .set("Authorization", vol1.auth)
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/notifications/${note._id}/read`)
            .set("Authorization", donor.auth)
        ).status
      ).toBe(200);

      // ConsentRecord append-only
      expect(
        (
          await request(app)
            .post("/api/v1/consents")
            .set("Authorization", donor.auth)
            .send({ consentType: "COMMUNICATIONS", status: "GRANTED" })
        ).status
      ).toBe(201);
      expect(
        (
          await request(app)
            .post("/api/v1/consents")
            .set("Authorization", donor.auth)
            .send({ consentType: "COMMUNICATIONS", status: "WITHDRAWN" })
        ).status
      ).toBe(201);
      expect(
        await ConsentRecord.countDocuments({ userId: donor.user._id })
      ).toBe(2);

      // Audit logs: tenant strips ipAddress, platform retains it, immutable
      const tenantAudit = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/audit-logs`)
        .set("Authorization", ownerA.auth);
      expect(tenantAudit.status).toBe(200);
      expect(tenantAudit.body.data.items.length).toBeGreaterThan(0);
      expect(tenantAudit.body.data.items[0].ipAddress).toBeUndefined();

      const platformAudit = await request(app)
        .get("/api/v1/admin/audit-logs")
        .set("Authorization", admin.auth);
      expect(platformAudit.status).toBe(200);
      expect(platformAudit.body.data.items.length).toBeGreaterThan(0);
      expect(
        await AuditLog.countDocuments({ action: "DONATION_IDENTITY_UNMASKED" })
      ).toBe(1);
    }, 60_000);
  }
);
