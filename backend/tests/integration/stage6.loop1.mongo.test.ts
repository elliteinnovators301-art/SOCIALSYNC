import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  AuditLog,
  Contribution,
  Donation,
  NGOMembership,
  NGOProfile,
  RequirementFulfillment,
  ResourceListing,
  ResourceRequest,
  User,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 6 Loop 1 — M4-01 resource hardening & M4-02 donations/contributions lifecycle (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_stage6_l1_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "stage6-l1-jwt-secret-at-least-32-chars-long!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "stage6-l1-csrf-secret-at-least-32-chars-long!!!!!!",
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

    async function createNgo(
      ownerAuth: string,
      regNo: string,
      name: string,
      modAuth?: string
    ) {
      const res = await request(app)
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
      expect(res.status).toBe(201);
      const ngoId = res.body.data.ngo.id as string;

      if (modAuth) {
        const vRes = await request(app)
          .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
          .set("Authorization", modAuth)
          .send({ decision: "VERIFIED", notes: "Verified for Stage 6 Loop 1 test." });
        expect(vRes.status).toBe(200);
      }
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

    it("M4-01: enriches public listings with verified partner NGOs, excludes unverified/deleted owners, guards requests, audits updates, and preserves WITHDRAWN/EXPIRED on transfer cancel", async () => {
      const mod = await createTestUser("MODERATOR", "Mod S6");
      const ownerVerified = await createTestUser("NGO_ADMIN", "Verified Owner");
      const ownerUnverified = await createTestUser("NGO_ADMIN", "Unverified Owner");
      const ownerDeleted = await createTestUser("NGO_ADMIN", "Deleted Owner");
      const requester = await createTestUser("NGO_ADMIN", "Requester Owner");

      const ngoVerified = await createNgo(ownerVerified.auth, "S6-V-01", "Verified Aid Org", mod.auth);
      const ngoUnverified = await createNgo(ownerUnverified.auth, "S6-U-01", "Pending Aid Org");
      const ngoDeleted = await createNgo(ownerDeleted.auth, "S6-D-01", "Deleted Aid Org", mod.auth);
      const ngoReq = await createNgo(requester.auth, "S6-R-01", "Requesting Relief Org", mod.auth);

      const mkListing = async (ngoId: string, auth: string, resourceName: string, qty = 20) => {
        const res = await request(app)
          .post(`/api/v1/ngos/${ngoId}/resource-listings`)
          .set("Authorization", auth)
          .send({
            category: "FOOD_KITS",
            resourceName,
            totalQuantity: qty,
            unit: "kits",
            condition: "NEW",
            location: { city: "Pune", state: "MH", country: "India" },
          });
        expect(res.status).toBe(201);
        return res.body.data.listing._id as string;
      };

      const listingVerified = await mkListing(ngoVerified, ownerVerified.auth, "Verified Ration Kits", 30);
      const listingUnverified = await mkListing(ngoUnverified, ownerUnverified.auth, "Pending Ration Kits", 10);
      const listingDeleted = await mkListing(ngoDeleted, ownerDeleted.auth, "Deleted Ration Kits", 10);

      // Soft-delete owner NGO
      await NGOProfile.updateOne({ _id: ngoDeleted }, { $set: { isDeleted: true } });

      // Public listing returns strictly verified non-deleted owner with enriched NGO metadata
      const pubRes = await request(app).get("/api/v1/resource-listings?page=1&limit=20");
      expect(pubRes.status).toBe(200);
      expect(pubRes.body.data.pagination.total).toBe(1);
      expect(pubRes.body.data.items).toHaveLength(1);
      expect(pubRes.body.data.items[0]).toMatchObject({
        resourceName: "Verified Ration Kits",
        ngo: {
          id: ngoVerified,
          organizationName: "Verified Aid Org",
          verificationStatus: "VERIFIED",
        },
      });

      // Request against unverified or deleted owner NGO is rejected with 404
      const reqUnverified = await request(app)
        .post(`/api/v1/ngos/${ngoReq}/resource-requests`)
        .set("Authorization", requester.auth)
        .send({ resourceListingId: listingUnverified, requestedQuantity: 2 });
      expect(reqUnverified.status).toBe(404);

      const reqDeleted = await request(app)
        .post(`/api/v1/ngos/${ngoReq}/resource-requests`)
        .set("Authorization", requester.auth)
        .send({ resourceListingId: listingDeleted, requestedQuantity: 2 });
      expect(reqDeleted.status).toBe(404);

      // Valid request -> approve -> cancel transfer restores inventory & status AVAILABLE
      const rr1 = await request(app)
        .post(`/api/v1/ngos/${ngoReq}/resource-requests`)
        .set("Authorization", requester.auth)
        .send({ resourceListingId: listingVerified, requestedQuantity: 10 });
      expect(rr1.status).toBe(201);
      const dec1 = await request(app)
        .post(`/api/v1/ngos/${ngoVerified}/resource-requests/${rr1.body.data.request._id}/decide`)
        .set("Authorization", ownerVerified.auth)
        .send({ decision: "APPROVED" });
      expect(dec1.status).toBe(200);
      const tr1Id = dec1.body.data.transfer._id as string;

      const cancelTr1 = await request(app)
        .post(`/api/v1/ngos/${ngoVerified}/resource-transfers/${tr1Id}/status`)
        .set("Authorization", ownerVerified.auth)
        .send({ status: "CANCELLED", trackingNotes: "Vehicle unavailable" });
      expect(cancelTr1.status).toBe(200);

      const afterCancel1 = await ResourceListing.findById(listingVerified).lean();
      expect(afterCancel1).toMatchObject({
        allocatedQuantity: 0,
        availableQuantity: 30,
        status: "AVAILABLE",
      });
      const rr1After = await ResourceRequest.findById(rr1.body.data.request._id).lean();
      expect(rr1After?.fulfillmentStatus).toBe("CANCELLED");

      // Second transfer while listing is manually WITHDRAWN: cancelling transfer preserves WITHDRAWN
      const rr2 = await request(app)
        .post(`/api/v1/ngos/${ngoReq}/resource-requests`)
        .set("Authorization", requester.auth)
        .send({ resourceListingId: listingVerified, requestedQuantity: 10 });
      expect(rr2.status).toBe(201);
      const dec2 = await request(app)
        .post(`/api/v1/ngos/${ngoVerified}/resource-requests/${rr2.body.data.request._id}/decide`)
        .set("Authorization", ownerVerified.auth)
        .send({ decision: "APPROVED" });
      expect(dec2.status).toBe(200);
      const tr2Id = dec2.body.data.transfer._id as string;

      const withdrawRes = await request(app)
        .patch(`/api/v1/ngos/${ngoVerified}/resource-listings/${listingVerified}`)
        .set("Authorization", ownerVerified.auth)
        .send({ status: "WITHDRAWN", totalQuantity: 25 });
      expect(withdrawRes.status).toBe(200);
      expect(withdrawRes.body.data.listing.status).toBe("WITHDRAWN");

      // Audit log recorded for listing update
      const updateAudit = await AuditLog.findOne({
        action: "RESOURCE_LISTING_UPDATED",
        entityId: new mongoose.Types.ObjectId(listingVerified),
      }).lean();
      expect(updateAudit).not.toBeNull();
      expect(updateAudit?.metadata).toMatchObject({
        previousTotalQuantity: 30,
        nextTotalQuantity: 25,
        previousStatus: "PARTIALLY_ALLOCATED",
        nextStatus: "WITHDRAWN",
      });

      const cancelTr2 = await request(app)
        .post(`/api/v1/ngos/${ngoVerified}/resource-transfers/${tr2Id}/status`)
        .set("Authorization", ownerVerified.auth)
        .send({ status: "CANCELLED" });
      expect(cancelTr2.status).toBe(200);

      const afterCancel2 = await ResourceListing.findById(listingVerified).lean();
      expect(afterCancel2).toMatchObject({
        allocatedQuantity: 0,
        availableQuantity: 25,
        status: "WITHDRAWN",
      });

      // Third test: EXPIRED listing status is also preserved on transfer cancellation
      const listingExp = await mkListing(ngoVerified, ownerVerified.auth, "Perishable Milk Packs", 15);
      const rr3 = await request(app)
        .post(`/api/v1/ngos/${ngoReq}/resource-requests`)
        .set("Authorization", requester.auth)
        .send({ resourceListingId: listingExp, requestedQuantity: 5 });
      expect(rr3.status).toBe(201);
      const dec3 = await request(app)
        .post(`/api/v1/ngos/${ngoVerified}/resource-requests/${rr3.body.data.request._id}/decide`)
        .set("Authorization", ownerVerified.auth)
        .send({ decision: "APPROVED" });
      expect(dec3.status).toBe(200);
      const tr3Id = dec3.body.data.transfer._id as string;

      const expireRes = await request(app)
        .patch(`/api/v1/ngos/${ngoVerified}/resource-listings/${listingExp}`)
        .set("Authorization", ownerVerified.auth)
        .send({ status: "EXPIRED" });
      expect(expireRes.status).toBe(200);

      const cancelTr3 = await request(app)
        .post(`/api/v1/ngos/${ngoVerified}/resource-transfers/${tr3Id}/status`)
        .set("Authorization", ownerVerified.auth)
        .send({ status: "CANCELLED" });
      expect(cancelTr3.status).toBe(200);

      const afterCancel3 = await ResourceListing.findById(listingExp).lean();
      expect(afterCancel3).toMatchObject({
        allocatedQuantity: 0,
        availableQuantity: 15,
        status: "EXPIRED",
      });
    });

    it("M4-02: enriches donations/contributions while preserving anonymous masking, tenant isolation, strict lifecycle transitions, concurrency CAS, and audit logs", async () => {
      const mod = await createTestUser("MODERATOR", "Mod S6B");
      const ownerA = await createTestUser("NGO_ADMIN", "Asha Coordinator");
      const ownerB = await createTestUser("NGO_ADMIN", "Other NGO Admin");
      const donorNamed = await createTestUser("DONOR", "Meera Nair");
      const donorAnon = await createTestUser("DONOR", "Secret Supporter");

      const ngoA = await createNgo(ownerA.auth, "S6-C-01", "Asha Care Foundation", mod.auth);
      const ngoB = await createNgo(ownerB.auth, "S6-C-02", "Beta Relief", mod.auth);

      // Create & publish active campaign for donations
      const campRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/campaigns`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Stage 6 Clean Water",
          summary: "Clean water filters for community clinics.",
          description: "Installing water filtration units across rural primary clinics.",
          category: "HEALTHCARE",
          currency: "INR",
          goalAmountMinor: 500000,
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: new Date(Date.now() - 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 20 * 86_400_000).toISOString(),
        });
      expect(campRes.status).toBe(201);
      const campId = campRes.body.data.campaign.id as string;

      // Seed named + anonymous succeeded donations
      const namedDonation = await Donation.create({
        donorUserId: donorNamed.user._id,
        campaignId: new mongoose.Types.ObjectId(campId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        amountMinor: 250000,
        currency: "INR",
        donationType: "CAMPAIGN_SUPPORT",
        isSandbox: true,
        sandboxTransactionRef: `SBX-S6-NAMED-${Date.now()}`,
        idempotencyKey: `idem-s6-named-${Date.now()}`,
        donationDate: new Date(),
        status: "SUCCEEDED",
        isAnonymous: false,
      });
      await Donation.create({
        donorUserId: donorAnon.user._id,
        campaignId: new mongoose.Types.ObjectId(campId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        amountMinor: 150000,
        currency: "INR",
        donationType: "CAMPAIGN_SUPPORT",
        isSandbox: true,
        sandboxTransactionRef: `SBX-S6-ANON-${Date.now()}`,
        idempotencyKey: `idem-s6-anon-${Date.now()}`,
        donationDate: new Date(),
        status: "SUCCEEDED",
        isAnonymous: true,
      });

      // Verify tenant donations enrichment + masking
      const donRes = await request(app)
        .get(`/api/v1/ngos/${ngoA}/donations?page=1&limit=10`)
        .set("Authorization", ownerA.auth);
      expect(donRes.status).toBe(200);
      const namedRow = donRes.body.data.items.find(
        (d: { id: string }) => d.id === namedDonation._id.toHexString()
      );
      const anonRow = donRes.body.data.items.find(
        (d: { isAnonymous: boolean }) => d.isAnonymous
      );
      expect(namedRow).toMatchObject({
        donorName: "Meera Nair",
        isIdentityMasked: false,
        isSandbox: true,
        campaign: { id: campId, title: "Stage 6 Clean Water" },
      });
      expect(anonRow.donorName).toBe("Anonymous Donor");
      expect(anonRow.donorUserId).toBeUndefined();
      expect(anonRow.isIdentityMasked).toBe(true);

      // Requirement + contributions (1 IN_KIND named, 1 IN_KIND anonymous, 1 MONETARY_SANDBOX)
      const reqRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/requirements`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "FOOD_KITS",
          resourceName: "Clinic Nutrition Kits",
          unit: "kits",
          requiredQuantity: 50,
          onHandQuantity: 0,
          urgency: "HIGH",
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        });
      expect(reqRes.status).toBe(201);
      const reqId = reqRes.body.data.requirement._id as string;

      const cInKindRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/contributions`)
        .set("Authorization", ownerA.auth)
        .send({
          requirementId: reqId,
          contributionType: "IN_KIND",
          quantity: 10,
          unit: "kits",
          isAnonymous: false,
          notes: "Initial pledge",
        });
      expect(cInKindRes.status).toBe(201);
      const cInKindId = cInKindRes.body.data.contribution.id as string;

      // Anonymous contribution by donorAnon so NGO owner MUST see masked identity
      const cAnon = await Contribution.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributorUserId: donorAnon.user._id,
        contributionType: "IN_KIND",
        quantity: 5,
        unit: "kits",
        contributionDate: new Date(),
        status: "PLEDGED",
        isAnonymous: true,
      });

      const cMoneyRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/contributions`)
        .set("Authorization", ownerA.auth)
        .send({
          requirementId: reqId,
          contributionType: "MONETARY_SANDBOX",
          quantity: 8,
          unit: "kits",
          donationId: namedDonation._id.toHexString(),
          isAnonymous: false,
        });
      expect(cMoneyRes.status).toBe(201);
      const cMoneyId = cMoneyRes.body.data.contribution.id as string;

      // Verify contribution enrichment & masking
      const contribListRes = await request(app)
        .get(`/api/v1/ngos/${ngoA}/contributions?page=1&limit=10`)
        .set("Authorization", ownerA.auth);
      expect(contribListRes.status).toBe(200);

      const listInKind = contribListRes.body.data.items.find(
        (c: { id: string }) => c.id === cInKindId
      );
      const listAnon = contribListRes.body.data.items.find(
        (c: { id: string }) => c.id === cAnon._id.toHexString()
      );
      const listMoney = contribListRes.body.data.items.find(
        (c: { id: string }) => c.id === cMoneyId
      );

      expect(listInKind).toMatchObject({
        requirementName: "Clinic Nutrition Kits",
        contributorName: "Asha Coordinator",
        isIdentityMasked: false,
        status: "PLEDGED",
      });
      expect(listAnon.requirementName).toBe("Clinic Nutrition Kits");
      expect(listAnon.contributorName).toBe("Anonymous Contributor");
      expect(listAnon.contributorUserId).toBeUndefined();
      expect(listAnon.isIdentityMasked).toBe(true);
      expect(listMoney).toMatchObject({
        requirementName: "Clinic Nutrition Kits",
        status: "DELIVERED",
        donation: {
          id: namedDonation._id.toHexString(),
          amountMinor: 250000,
          currency: "INR",
          status: "SUCCEEDED",
          sandboxTransactionRef: namedDonation.sandboxTransactionRef,
          isSandbox: true,
        },
      });

      // Strict Zod rejects setting VERIFIED or PLEDGED
      const rejectVerified = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cInKindId}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "VERIFIED" });
      expect(rejectVerified.status).toBe(400);

      // Skipping PLEDGED -> DELIVERED rejected with 409
      const rejectSkip = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cInKindId}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "DELIVERED" });
      expect(rejectSkip.status).toBe(409);

      // Valid lifecycle: PLEDGED -> IN_TRANSIT -> DELIVERED
      const toInTransit = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cInKindId}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "IN_TRANSIT", reason: "Dispatched to depot" });
      expect(toInTransit.status).toBe(200);
      expect(toInTransit.body.data.contribution.status).toBe("IN_TRANSIT");

      const toDelivered = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cInKindId}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "DELIVERED", reason: "Handed to clinic" });
      expect(toDelivered.status).toBe(200);
      expect(toDelivered.body.data.contribution.status).toBe("DELIVERED");

      // Audit logs persisted
      const contribAudits = await AuditLog.find({
        action: "CONTRIBUTION_STATUS_UPDATED",
        entityId: new mongoose.Types.ObjectId(cInKindId),
      }).lean();
      expect(contribAudits).toHaveLength(2);

      // Cannot cancel MONETARY_SANDBOX directly
      const cancelMoney = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cMoneyId}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED" });
      expect(cancelMoney.status).toBe(409);

      // Cannot cancel DELIVERED IN_KIND when a PENDING fulfillment links to it
      await RequirementFulfillment.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributionId: new mongoose.Types.ObjectId(cInKindId),
        fulfilledQuantity: 10,
        unit: "kits",
        fulfillmentDate: new Date(),
        verificationStatus: "PENDING",
        evidenceUrls: [],
        recordedBy: ownerA.user._id,
      });
      const cancelLinked = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cInKindId}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED" });
      expect(cancelLinked.status).toBe(409);

      // Concurrent PLEDGED -> IN_TRANSIT (same target): strictly [200, 409] and exactly 1 audit log
      const [race1, race2] = await Promise.all([
        request(app)
          .patch(`/api/v1/ngos/${ngoA}/contributions/${cAnon._id.toHexString()}/status`)
          .set("Authorization", ownerA.auth)
          .send({ status: "IN_TRANSIT" }),
        request(app)
          .patch(`/api/v1/ngos/${ngoA}/contributions/${cAnon._id.toHexString()}/status`)
          .set("Authorization", ownerA.auth)
          .send({ status: "IN_TRANSIT" }),
      ]);
      expect([race1.status, race2.status].sort()).toEqual([200, 409]);
      const raceAudits1 = await AuditLog.countDocuments({
        action: "CONTRIBUTION_STATUS_UPDATED",
        entityId: cAnon._id,
      });
      expect(raceAudits1).toBe(1);

      // Concurrent IN_TRANSIT -> CANCELLED: strictly [200, 409] and exactly 1 additional audit log
      const [cancelRace1, cancelRace2] = await Promise.all([
        request(app)
          .patch(`/api/v1/ngos/${ngoA}/contributions/${cAnon._id.toHexString()}/status`)
          .set("Authorization", ownerA.auth)
          .send({ status: "CANCELLED" }),
        request(app)
          .patch(`/api/v1/ngos/${ngoA}/contributions/${cAnon._id.toHexString()}/status`)
          .set("Authorization", ownerA.auth)
          .send({ status: "CANCELLED" }),
      ]);
      expect([cancelRace1.status, cancelRace2.status].sort()).toEqual([200, 409]);
      const raceAudits2 = await AuditLog.countDocuments({
        action: "CONTRIBUTION_STATUS_UPDATED",
        entityId: cAnon._id,
      });
      expect(raceAudits2).toBe(2);

      // Terminal CANCELLED cannot exit
      const cCancelled = await Contribution.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributorUserId: ownerA.user._id,
        contributionType: "IN_KIND",
        quantity: 2,
        unit: "kits",
        contributionDate: new Date(),
        status: "CANCELLED",
        isAnonymous: false,
      });
      const exitCancelled = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cCancelled._id.toHexString()}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "IN_TRANSIT" });
      expect(exitCancelled.status).toBe(409);

      // Unlinked DELIVERED IN_KIND can be cancelled
      const cUnlinkedDeliv = await Contribution.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributorUserId: ownerA.user._id,
        contributionType: "IN_KIND",
        quantity: 3,
        unit: "kits",
        contributionDate: new Date(),
        status: "DELIVERED",
        isAnonymous: false,
      });
      const cancelUnlinkedDeliv = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cUnlinkedDeliv._id.toHexString()}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED", reason: "Damaged before verification" });
      expect(cancelUnlinkedDeliv.status).toBe(200);
      expect(cancelUnlinkedDeliv.body.data.contribution.status).toBe("CANCELLED");

      // Terminal VERIFIED cannot exit
      const cTerm = await Contribution.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributorUserId: ownerA.user._id,
        contributionType: "IN_KIND",
        quantity: 2,
        unit: "kits",
        contributionDate: new Date(),
        status: "VERIFIED",
        isAnonymous: false,
      });
      const exitVerified = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cTerm._id.toHexString()}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED" });
      expect(exitVerified.status).toBe(409);

      // DISPUTED fulfillment blocks DELIVERED -> CANCELLED with 409
      const cDisputed = await Contribution.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributorUserId: ownerA.user._id,
        contributionType: "IN_KIND",
        quantity: 4,
        unit: "kits",
        contributionDate: new Date(),
        status: "DELIVERED",
        isAnonymous: false,
      });
      await RequirementFulfillment.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributionId: cDisputed._id,
        fulfilledQuantity: 4,
        unit: "kits",
        fulfillmentDate: new Date(),
        verificationStatus: "DISPUTED",
        evidenceUrls: [],
        recordedBy: ownerA.user._id,
      });
      const cancelDisputed = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cDisputed._id.toHexString()}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED" });
      expect(cancelDisputed.status).toBe(409);

      // REJECTED fulfillment permits DELIVERED -> CANCELLED with 200
      const cRejected = await Contribution.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributorUserId: ownerA.user._id,
        contributionType: "IN_KIND",
        quantity: 4,
        unit: "kits",
        contributionDate: new Date(),
        status: "DELIVERED",
        isAnonymous: false,
      });
      await RequirementFulfillment.create({
        requirementId: new mongoose.Types.ObjectId(reqId),
        ngoProfileId: new mongoose.Types.ObjectId(ngoA),
        contributionId: cRejected._id,
        fulfilledQuantity: 4,
        unit: "kits",
        fulfillmentDate: new Date(),
        verificationStatus: "REJECTED",
        evidenceUrls: [],
        recordedBy: ownerA.user._id,
      });
      const cancelRejected = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cRejected._id.toHexString()}/status`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED", reason: "Rejected delivery returned" });
      expect(cancelRejected.status).toBe(200);
      expect(cancelRejected.body.data.contribution.status).toBe("CANCELLED");

      // Concurrent createFulfillment vs updateContributionStatus("CANCELLED") across 5 independent rounds:
      // NEVER may BOTH Contribution.status === "CANCELLED" AND a PENDING fulfillment exist.
      for (let i = 0; i < 5; i += 1) {
        const cRace = await Contribution.create({
          requirementId: new mongoose.Types.ObjectId(reqId),
          ngoProfileId: new mongoose.Types.ObjectId(ngoA),
          contributorUserId: ownerA.user._id,
          contributionType: "IN_KIND",
          quantity: 2,
          unit: "kits",
          contributionDate: new Date(),
          status: "DELIVERED",
          isAnonymous: false,
        });
        const [fulfillRes, cancelRes] = await Promise.all([
          request(app)
            .post(`/api/v1/ngos/${ngoA}/requirements/${reqId}/fulfillments`)
            .set("Authorization", ownerA.auth)
            .send({
              contributionId: cRace._id.toHexString(),
              fulfilledQuantity: 2,
              unit: "kits",
              evidenceUrls: [],
            }),
          request(app)
            .patch(`/api/v1/ngos/${ngoA}/contributions/${cRace._id.toHexString()}/status`)
            .set("Authorization", ownerA.auth)
            .send({ status: "CANCELLED" }),
        ]);

        // Exactly one winner: either fulfillment created (201 + 409) or cancelled (409 + 200)
        expect(
          (fulfillRes.status === 201 && cancelRes.status === 409) ||
            (fulfillRes.status === 409 && cancelRes.status === 200)
        ).toBe(true);

        // Verify persisted MongoDB invariant directly
        const persistedContrib = await Contribution.findById(cRace._id).lean();
        const persistedFulfill = await RequirementFulfillment.findOne({
          contributionId: cRace._id,
          verificationStatus: "PENDING",
        }).lean();

        expect(
          persistedContrib?.status === "CANCELLED" && Boolean(persistedFulfill)
        ).toBe(false);
        if (fulfillRes.status === 201) {
          expect(persistedContrib?.status).toBe("DELIVERED");
          expect(persistedFulfill).not.toBeNull();
        } else {
          expect(persistedContrib?.status).toBe("CANCELLED");
          expect(persistedFulfill).toBeNull();
        }
      }

      // Cross-tenant access denial (404 anti-enumeration)
      const crossDon = await request(app)
        .get(`/api/v1/ngos/${ngoA}/donations`)
        .set("Authorization", ownerB.auth);
      expect(crossDon.status).toBe(404);

      const crossContrib = await request(app)
        .get(`/api/v1/ngos/${ngoA}/contributions`)
        .set("Authorization", ownerB.auth);
      expect(crossContrib.status).toBe(404);

      const crossPatch = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/contributions/${cInKindId}/status`)
        .set("Authorization", ownerB.auth)
        .send({ status: "CANCELLED" });
      expect(crossPatch.status).toBe(404);
    });

    it("RBAC-UI-FM-03: allows FINANCE_MANAGER and COORDINATOR to fetch minimal eligible requirement options without granting REQUIREMENT_MANAGE_TENANT", async () => {
      const mod = await createTestUser("MODERATOR", "Mod FM03");
      const ownerA = await createTestUser("NGO_ADMIN", "Owner A FM03");
      const ownerB = await createTestUser("NGO_ADMIN", "Owner B FM03");
      const financeA = await createTestUser("NGO_ADMIN", "Finance A FM03");
      const coordA = await createTestUser("NGO_ADMIN", "Coord A FM03");
      const campMgrA = await createTestUser("NGO_ADMIN", "CampMgr A FM03");
      const volunteer = await createTestUser("VOLUNTEER", "Volunteer FM03");

      const ngoA = await createNgo(ownerA.auth, "S6-FM03-A", "FM03 NGO A", mod.auth);
      const ngoB = await createNgo(ownerB.auth, "S6-FM03-B", "FM03 NGO B", mod.auth);

      await NGOMembership.insertMany([
        { userId: financeA.user._id, ngoProfileId: ngoA, role: "FINANCE_MANAGER", status: "ACTIVE", membershipVersion: 1 },
        { userId: coordA.user._id, ngoProfileId: ngoA, role: "COORDINATOR", status: "ACTIVE", membershipVersion: 1 },
        { userId: campMgrA.user._id, ngoProfileId: ngoA, role: "CAMPAIGN_MANAGER", status: "ACTIVE", membershipVersion: 1 },
      ]);

      // NGO A: 1 OPEN, 1 CANCELLED (excluded)
      const rOpen = await request(app)
        .post(`/api/v1/ngos/${ngoA}/requirements`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "FOOD_KITS",
          resourceName: "FM03 Food Kits",
          description: "Internal description must not be projected",
          unit: "kits",
          requiredQuantity: 40,
          urgency: "HIGH",
          requiredSkills: ["logistics"],
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: "2027-06-01T00:00:00.000Z",
        });
      expect(rOpen.status).toBe(201);
      const reqOpenId = rOpen.body.data.requirement._id as string;

      const rCancelled = await request(app)
        .post(`/api/v1/ngos/${ngoA}/requirements`)
        .set("Authorization", ownerA.auth)
        .send({
          category: "BLANKETS",
          resourceName: "FM03 Cancelled Blankets",
          unit: "blankets",
          requiredQuantity: 10,
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: "2027-06-01T00:00:00.000Z",
        });
      expect(rCancelled.status).toBe(201);
      await request(app)
        .patch(`/api/v1/ngos/${ngoA}/requirements/${rCancelled.body.data.requirement._id}`)
        .set("Authorization", ownerA.auth)
        .send({ status: "CANCELLED" });

      // NGO B private requirement (must never leak to NGO A)
      const rB = await request(app)
        .post(`/api/v1/ngos/${ngoB}/requirements`)
        .set("Authorization", ownerB.auth)
        .send({
          category: "MEDICAL_SUPPLIES",
          resourceName: "NGO B Private Meds",
          unit: "boxes",
          requiredQuantity: 15,
          location: { city: "Mumbai", state: "MH", country: "India" },
          requiredByDate: "2027-06-01T00:00:00.000Z",
        });
      expect(rB.status).toBe(201);

      // 1. FINANCE_MANAGER can load eligible options with strictly minimal fields
      const finOpts = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements/eligible-options`)
        .set("Authorization", financeA.auth);
      expect(finOpts.status).toBe(200);
      expect(finOpts.body.data.items).toHaveLength(1);
      const item = finOpts.body.data.items[0];
      expect(item).toEqual({
        _id: reqOpenId,
        resourceName: "FM03 Food Kits",
        unit: "kits",
        status: "OPEN",
        shortageQuantity: 40,
      });
      expect(Object.keys(item).sort()).toEqual([
        "_id",
        "resourceName",
        "shortageQuantity",
        "status",
        "unit",
      ]);

      // 2. FINANCE_MANAGER can create a valid contribution using selected requirement
      const finContrib = await request(app)
        .post(`/api/v1/ngos/${ngoA}/contributions`)
        .set("Authorization", financeA.auth)
        .send({
          requirementId: reqOpenId,
          contributionType: "IN_KIND",
          quantity: 5,
          unit: "kits",
          notes: "Created by FINANCE_MANAGER",
        });
      expect(finContrib.status).toBe(201);
      expect(finContrib.body.data.contribution.status).toBe("PLEDGED");

      // 3. COORDINATOR retains eligible-options, requirements, and contribution creation access
      const coordOpts = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements/eligible-options`)
        .set("Authorization", coordA.auth);
      expect(coordOpts.status).toBe(200);
      expect(coordOpts.body.data.items).toHaveLength(1);
      const coordReqList = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements`)
        .set("Authorization", coordA.auth);
      expect(coordReqList.status).toBe(200);

      // 4. CAMPAIGN_MANAGER denied on eligible-options and contribution creation
      const cmOpts = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements/eligible-options`)
        .set("Authorization", campMgrA.auth);
      expect(cmOpts.status).toBe(403);
      const cmContrib = await request(app)
        .post(`/api/v1/ngos/${ngoA}/contributions`)
        .set("Authorization", campMgrA.auth)
        .send({ requirementId: reqOpenId, contributionType: "IN_KIND", quantity: 1, unit: "kits" });
      expect(cmContrib.status).toBe(403);

      // 5. Cross-tenant & 6. unauthorized users rejected
      const crossOpts = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements/eligible-options`)
        .set("Authorization", ownerB.auth);
      expect(crossOpts.status).toBe(404);
      const volOpts = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements/eligible-options`)
        .set("Authorization", volunteer.auth);
      expect(volOpts.status).toBe(404);
      const unauthOpts = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements/eligible-options`);
      expect(unauthOpts.status).toBe(401);

      // 7. Existing requirement-management permissions remain strictly unchanged
      const finListFull = await request(app)
        .get(`/api/v1/ngos/${ngoA}/requirements`)
        .set("Authorization", financeA.auth);
      expect(finListFull.status).toBe(403);
      const finCreateReq = await request(app)
        .post(`/api/v1/ngos/${ngoA}/requirements`)
        .set("Authorization", financeA.auth)
        .send({
          category: "FOOD_KITS",
          resourceName: "Forbidden Req",
          unit: "kits",
          requiredQuantity: 5,
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: "2027-06-01T00:00:00.000Z",
        });
      expect(finCreateReq.status).toBe(403);
      const finPatchReq = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/requirements/${reqOpenId}`)
        .set("Authorization", financeA.auth)
        .send({ urgency: "LOW" });
      expect(finPatchReq.status).toBe(403);
    });
  }
);
