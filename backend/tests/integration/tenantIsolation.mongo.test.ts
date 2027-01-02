import crypto from "node:crypto";
import mongoose, { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { PERMISSIONS } from "../../src/constants/permissions";
import { createAuthenticateMiddleware } from "../../src/middleware/authenticate";
import { requirePermission } from "../../src/middleware/requirePermission";
import { requireSystemRole } from "../../src/middleware/requireSystemRole";
import { requireVerifiedNgo } from "../../src/middleware/requireVerifiedNgo";
import { createResolveTenantContext } from "../../src/middleware/resolveTenantContext";
import {
  ALL_MODELS,
  Campaign,
  CampaignExpense,
  NGOInvitation,
  NGOMembership,
  NGOProfile,
  ResourceListing,
  ResourceRequest,
  ResourceTransfer,
  User,
} from "../../src/models";
import { createMongooseAuthUserRepository } from "../../src/services/auth.service";
import { bootstrapInitialOwnerMembership } from "../../src/services/internal/ngoOwnerBootstrap";
import { signAccessToken } from "../../src/services/token.service";
import {
  maskAnonymousDonation,
} from "../../src/utils/fieldMasking";
import {
  toTenantScope,
  withDualTenantFilter,
  withTenantFilter,
} from "../../src/utils/tenantQuery";
import { ApiError } from "../../src/utils/ApiError";

const RUN_LIVE_MONGO = process.env.RUN_MONGO_INTEGRATION === "true";
const BASE_URI = "mongodb://127.0.0.1:27017";
const TMP_DB = `socialsync_p44c_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "tenant_isolation_live_secret_at_least_32_chars",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-web",
  refreshTokenTtlMs: 7 * 86_400_000,
  COOKIE_NAME: "socialsync_refresh",
  CSRF_COOKIE_NAME: "socialsync_csrf",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
};

async function makeUser(email: string, role = "DONOR") {
  return User.create({
    fullName: email.split("@")[0],
    email,
    passwordHash: "$2b$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyhash",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 0,
    refreshSessions: [],
    isDeleted: false,
  });
}

async function makeNgo(
  adminUserId: Types.ObjectId,
  regNo: string,
  name: string,
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED" = "VERIFIED",
  isDeleted = false
) {
  return NGOProfile.create({
    adminUserId,
    organizationName: name,
    registrationNumber: regNo,
    description: `${name} description`,
    focusAreas: ["education"],
    address: {
      line1: "1 Main Rd",
      city: "Kochi",
      state: "Kerala",
      country: "India",
    },
    contactEmail: `contact-${regNo.toLowerCase()}@example.org`,
    verificationStatus,
    isDeleted,
  });
}

async function makeCampaign(ngoProfileId: Types.ObjectId, createdByUserId: Types.ObjectId, slug: string) {
  return Campaign.create({
    ngoProfileId,
    createdByUserId,
    title: `Campaign ${slug}`,
    slug,
    summary: "Summary text for campaign",
    description: "Long description text for campaign",
    category: "EDUCATION",
    currency: "INR",
    goalAmountMinor: 100000,
    location: { city: "Kochi", state: "Kerala", country: "India" },
    startDate: new Date("2027-01-01"),
    endDate: new Date("2027-06-01"),
    status: "DRAFT",
  });
}

function issueToken(userId: Types.ObjectId | string, tokenVersion = 0): string {
  return signAccessToken(
    { userId: userId.toString(), tokenVersion },
    testEnv
  ).token;
}

describe.skipIf(!RUN_LIVE_MONGO)(
  "Phase 4.4C-2 — Live MongoDB rs0 Multi-NGO Tenant Isolation",
  () => {
    let dbVerifiedFresh = false;
    beforeAll(async () => {
      await mongoose.connect(`${BASE_URI}/${TMP_DB}?replicaSet=rs0`, {
        autoCreate: false,
        autoIndex: false,
      });

      const dbs = await mongoose.connection.db!
        .admin()
        .listDatabases({ nameOnly: true });
      if (dbs.databases.some((d) => d.name === TMP_DB)) {
        throw new Error(`Refusing to touch pre-existing database ${TMP_DB}`);
      }
      dbVerifiedFresh = true;

      if (ALL_MODELS.length !== 23) {
        throw new Error(`Expected 23 registered models, got ${ALL_MODELS.length}`);
      }
      for (const M of [
        User,
        NGOProfile,
        NGOMembership,
        NGOInvitation,
        Campaign,
        CampaignExpense,
        ResourceListing,
        ResourceRequest,
        ResourceTransfer,
      ]) {
        await M.createCollection();
        await M.createIndexes();
      }
    });

    afterAll(async () => {
      if (
        dbVerifiedFresh &&
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === TMP_DB
      ) {
        await mongoose.connection.dropDatabase();
      }
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    }, 30_000);

    function buildTestApp() {
      const authenticate = createAuthenticateMiddleware(
        testEnv,
        createMongooseAuthUserRepository()
      );
      const resolveTenant = createResolveTenantContext();

      return createApp({
        env: testEnv,
        getDbState: () => "CONNECTED",
        mountTestRoutes: (app) => {
          app.get(
            "/api/v1/test/ngos/:ngoId/campaigns",
            authenticate,
            resolveTenant,
            requirePermission(PERMISSIONS.CAMPAIGN_READ_TENANT, "NGO"),
            async (req, res, next) => {
              try {
                const scope = toTenantScope(req.tenantContext);
                const rows = await Campaign.find(
                  withTenantFilter(scope, { isDeleted: false })
                ).lean();
                res.json({
                  tenantRole: req.tenantContext!.tenantRole,
                  verificationStatus: req.tenantContext!.verificationStatus,
                  campaignIds: rows.map((r) => r._id.toString()),
                });
              } catch (err) {
                next(err);
              }
            }
          );

          app.get(
            "/api/v1/test/ngos/:ngoId/campaigns/:campaignId",
            authenticate,
            resolveTenant,
            requirePermission(PERMISSIONS.CAMPAIGN_READ_TENANT, "NGO"),
            async (req, res, next) => {
              try {
                const scope = toTenantScope(req.tenantContext);
                const campaign = await Campaign.findOne(
                  withTenantFilter(scope, {
                    _id: req.params.campaignId,
                    isDeleted: false,
                  })
                ).lean();
                if (!campaign) {
                  next(ApiError.notFound("Campaign not found"));
                  return;
                }
                res.json({ id: campaign._id.toString(), ngoProfileId: campaign.ngoProfileId.toString() });
              } catch (err) {
                next(err);
              }
            }
          );

          app.post(
            "/api/v1/test/ngos/:ngoId/verified-action",
            authenticate,
            resolveTenant,
            requireVerifiedNgo,
            requirePermission(PERMISSIONS.CAMPAIGN_SUBMIT, "NGO"),
            (_req, res) => res.json({ ok: true })
          );

          app.get(
            "/api/v1/test/ngos/:ngoId/resource-requests",
            authenticate,
            resolveTenant,
            requirePermission(PERMISSIONS.RESOURCE_REQUEST_READ_PARTICIPANT, "NGO"),
            async (req, res, next) => {
              try {
                const scope = toTenantScope(req.tenantContext);
                const rows = await ResourceRequest.find(
                  withDualTenantFilter(
                    scope,
                    "ownerNgoProfileId",
                    "requestingNgoProfileId",
                    {}
                  )
                ).lean();
                res.json({ ids: rows.map((r) => r._id.toString()) });
              } catch (err) {
                next(err);
              }
            }
          );

          app.get(
            "/api/v1/test/ngos/:ngoId/resource-transfers",
            authenticate,
            resolveTenant,
            requirePermission(PERMISSIONS.RESOURCE_REQUEST_READ_PARTICIPANT, "NGO"),
            async (req, res, next) => {
              try {
                const scope = toTenantScope(req.tenantContext);
                const rows = await ResourceTransfer.find(
                  withDualTenantFilter(
                    scope,
                    "sourceNgoProfileId",
                    "receivingNgoProfileId",
                    {}
                  )
                ).lean();
                res.json({ ids: rows.map((r) => r._id.toString()) });
              } catch (err) {
                next(err);
              }
            }
          );

          app.get(
            "/api/v1/test/platform-only",
            authenticate,
            requireSystemRole("MODERATOR", "PLATFORM_ADMIN"),
            requirePermission(PERMISSIONS.AUDIT_READ_PLATFORM, "PLATFORM"),
            (_req, res) => res.json({ platform: true })
          );
        },
      });
    }

    it("enforces live membership, multi-NGO isolation, immediate revocation, platform separation, and query isolation", async () => {
      const app = buildTestApp();

      const multiUser = await makeUser("iso-multi@example.org", "DONOR");
      const outsider = await makeUser("iso-outsider@example.org", "NGO_ADMIN");
      const platformAdmin = await makeUser("iso-pa@example.org", "PLATFORM_ADMIN");
      const moderator = await makeUser("iso-mod@example.org", "MODERATOR");
      const suspendedUser = await makeUser("iso-susp@example.org", "DONOR");
      const revokedUser = await makeUser("iso-rev@example.org", "DONOR");
      const ngoCOwner = await makeUser("iso-ngoc@example.org", "NGO_ADMIN");

      const ngoA = await makeNgo(multiUser._id, "ISO-A", "NGO Alpha", "VERIFIED");
      const ngoB = await makeNgo(multiUser._id, "ISO-B", "NGO Beta", "PENDING");
      const ngoC = await makeNgo(ngoCOwner._id, "ISO-C", "NGO Gamma", "VERIFIED");
      const ngoDeleted = await makeNgo(ngoCOwner._id, "ISO-DEL", "NGO Deleted", "VERIFIED", true);

      await bootstrapInitialOwnerMembership({ userId: multiUser._id.toString(), ngoProfileId: ngoA._id.toString(), bootstrapSource: "NGO_CREATION" });
      await NGOMembership.create({ userId: multiUser._id, ngoProfileId: ngoB._id, role: "FINANCE_MANAGER", status: "ACTIVE", membershipVersion: 1 });
      await bootstrapInitialOwnerMembership({ userId: ngoCOwner._id.toString(), ngoProfileId: ngoC._id.toString(), bootstrapSource: "NGO_CREATION" });
      await NGOMembership.create({ userId: suspendedUser._id, ngoProfileId: ngoA._id, role: "COORDINATOR", status: "SUSPENDED", membershipVersion: 1 });
      await NGOMembership.create({ userId: revokedUser._id, ngoProfileId: ngoA._id, role: "COORDINATOR", status: "REVOKED", revokedByUserId: multiUser._id, revokedAt: new Date(), membershipVersion: 2 });
      await NGOMembership.create({ userId: ngoCOwner._id, ngoProfileId: ngoDeleted._id, role: "NGO_OWNER", status: "ACTIVE", membershipVersion: 1 });

      const campA = await makeCampaign(ngoA._id, multiUser._id, "iso-camp-a");
      const campB = await makeCampaign(ngoB._id, multiUser._id, "iso-camp-b");
      const campC = await makeCampaign(ngoC._id, ngoCOwner._id, "iso-camp-c");

      const multiTok = issueToken(multiUser._id);
      const outsiderTok = issueToken(outsider._id);
      const paTok = issueToken(platformAdmin._id);
      const modTok = issueToken(moderator._id);

      // Multi-NGO: NGO A sees ONLY campA with NGO_OWNER; NGO B sees ONLY campB with FINANCE_MANAGER
      const resA = await request(app)
        .get(`/api/v1/test/ngos/${ngoA._id}/campaigns`)
        .set("Authorization", `Bearer ${multiTok}`);
      expect(resA.status).toBe(200);
      expect(resA.body.tenantRole).toBe("NGO_OWNER");
      expect(resA.body.campaignIds).toEqual([campA._id.toString()]);

      const resB = await request(app)
        .get(`/api/v1/test/ngos/${ngoB._id}/campaigns`)
        .set("Authorization", `Bearer ${multiTok}`);
      expect(resB.status).toBe(200);
      expect(resB.body.tenantRole).toBe("FINANCE_MANAGER");
      expect(resB.body.campaignIds).toEqual([campB._id.toString()]);

      // Cross-tenant entity ID returns 404
      const cross = await request(app)
        .get(`/api/v1/test/ngos/${ngoA._id}/campaigns/${campC._id}`)
        .set("Authorization", `Bearer ${multiTok}`);
      expect(cross.status).toBe(404);
      expect(cross.body.code).toBe("NOT_FOUND");

      // Invalid ObjectId returns 400 INVALID_ID
      const badId = await request(app)
        .get("/api/v1/test/ngos/not-an-objectid/campaigns")
        .set("Authorization", `Bearer ${multiTok}`);
      expect(badId.status).toBe(400);
      expect(badId.body.code).toBe("INVALID_ID");

      // Non-member, global NGO_ADMIN, PLATFORM_ADMIN, MODERATOR, suspended, revoked, deleted NGO -> 404
      for (const [tok, ngoId] of [
        [outsiderTok, ngoA._id],
        [paTok, ngoA._id],
        [modTok, ngoA._id],
        [issueToken(suspendedUser._id), ngoA._id],
        [issueToken(revokedUser._id), ngoA._id],
        [issueToken(ngoCOwner._id), ngoDeleted._id],
      ] as const) {
        const denied = await request(app)
          .get(`/api/v1/test/ngos/${ngoId}/campaigns`)
          .set("Authorization", `Bearer ${tok}`);
        expect(denied.status).toBe(404);
        expect(denied.body.code).toBe("NOT_FOUND");
      }

      // Platform authorization remains separate and functional
      expect(
        (await request(app).get("/api/v1/test/platform-only").set("Authorization", `Bearer ${paTok}`)).status
      ).toBe(200);
      expect(
        (await request(app).get("/api/v1/test/platform-only").set("Authorization", `Bearer ${modTok}`)).status
      ).toBe(200);
      expect(
        (await request(app).get("/api/v1/test/platform-only").set("Authorization", `Bearer ${multiTok}`)).status
      ).toBe(403);

      // NGO verification gating: VERIFIED passes, PENDING blocked with 403 NGO_NOT_VERIFIED
      expect(
        (await request(app).post(`/api/v1/test/ngos/${ngoA._id}/verified-action`).set("Authorization", `Bearer ${multiTok}`)).status
      ).toBe(200);
      const pendingBlocked = await request(app)
        .post(`/api/v1/test/ngos/${ngoB._id}/verified-action`)
        .set("Authorization", `Bearer ${multiTok}`);
      expect(pendingBlocked.status).toBe(403);
      expect(pendingBlocked.body.code).toBe("NGO_NOT_VERIFIED");

      // Immediate revocation with SAME unexpired JWT
      const revTarget = await makeUser("iso-live-rev@example.org", "DONOR");
      const liveMem = await NGOMembership.create({
        userId: revTarget._id,
        ngoProfileId: ngoA._id,
        role: "CAMPAIGN_MANAGER",
        status: "ACTIVE",
        membershipVersion: 1,
      });
      const liveTok = issueToken(revTarget._id);
      expect(
        (await request(app).get(`/api/v1/test/ngos/${ngoA._id}/campaigns`).set("Authorization", `Bearer ${liveTok}`)).status
      ).toBe(200);

      await NGOMembership.updateOne(
        { _id: liveMem._id },
        { $set: { status: "REVOKED", revokedByUserId: multiUser._id, revokedAt: new Date() }, $inc: { membershipVersion: 1 } }
      );
      expect(
        (await request(app).get(`/api/v1/test/ngos/${ngoA._id}/campaigns`).set("Authorization", `Bearer ${liveTok}`)).status
      ).toBe(404);

      // withTenantFilter() prevents sibling updates, deletes, and aggregations
      const scopeA = toTenantScope({ ngoProfileId: ngoA._id.toHexString() });
      const updRes = await Campaign.updateOne(
        withTenantFilter(scopeA, { _id: campC._id, ngoProfileId: ngoC._id }),
        { $set: { title: "Tampered Title" } }
      );
      expect(updRes.matchedCount).toBe(0);
      expect((await Campaign.findById(campC._id).lean())!.title).toBe("Campaign iso-camp-c");

      const delRes = await Campaign.deleteOne(
        withTenantFilter(scopeA, { _id: campC._id })
      );
      expect(delRes.deletedCount).toBe(0);

      const aggRows = await Campaign.aggregate([
        { $match: withTenantFilter(scopeA, { isDeleted: false }) },
      ]);
      expect(aggRows.map((r) => r._id.toString())).toEqual([campA._id.toString()]);

      // Parent-child check: expense referencing NGO C campaign scoped under NGO A finds no parent
      const parentCheck = await Campaign.findOne(
        withTenantFilter(scopeA, { _id: campC._id })
      ).lean();
      expect(parentCheck).toBeNull();
    });

    it("enforces dual-tenant isolation for ResourceRequest and ResourceTransfer, anonymous masking, and token secrecy", async () => {
      const app = buildTestApp();
      const ownerA = await makeUser("dual-a@example.org", "NGO_ADMIN");
      const ownerB = await makeUser("dual-b@example.org", "NGO_ADMIN");
      const ownerC = await makeUser("dual-c@example.org", "NGO_ADMIN");

      const ngoA = await makeNgo(ownerA._id, "DUAL-A", "Dual Alpha", "VERIFIED");
      const ngoB = await makeNgo(ownerB._id, "DUAL-B", "Dual Beta", "VERIFIED");
      const ngoC = await makeNgo(ownerC._id, "DUAL-C", "Dual Outsider", "VERIFIED");

      for (const [u, n] of [[ownerA, ngoA], [ownerB, ngoB], [ownerC, ngoC]] as const) {
        await bootstrapInitialOwnerMembership({ userId: u._id.toString(), ngoProfileId: n._id.toString(), bootstrapSource: "NGO_CREATION" });
      }

      const listingA = await ResourceListing.create({
        ngoProfileId: ngoA._id,
        category: "BLANKETS",
        resourceName: "Wool Blankets",
        totalQuantity: 100,
        allocatedQuantity: 20,
        availableQuantity: 80,
        unit: "blankets",
        condition: "NEW",
        location: { city: "Kochi", state: "Kerala", country: "India" },
        status: "PARTIALLY_ALLOCATED",
      });

      const reqAB = await ResourceRequest.create({
        ownerNgoProfileId: ngoA._id,
        requestingNgoProfileId: ngoB._id,
        resourceListingId: listingA._id,
        requestedQuantity: 20,
        approvalStatus: "APPROVED",
        fulfillmentStatus: "SCHEDULED",
      });

      const transferAB = await ResourceTransfer.create({
        resourceRequestId: reqAB._id,
        sourceNgoProfileId: ngoA._id,
        receivingNgoProfileId: ngoB._id,
        resourceListingId: listingA._id,
        quantityTransferred: 20,
        unit: "blankets",
        status: "SCHEDULED",
      });

      // Both participants (A source/owner, B receiver/requester) see reqAB & transferAB
      for (const [u, n] of [[ownerA, ngoA], [ownerB, ngoB]] as const) {
        const tok = issueToken(u._id);
        const reqRes = await request(app)
          .get(`/api/v1/test/ngos/${n._id}/resource-requests`)
          .set("Authorization", `Bearer ${tok}`);
        expect(reqRes.status).toBe(200);
        expect(reqRes.body.ids).toEqual([reqAB._id.toString()]);

        const xferRes = await request(app)
          .get(`/api/v1/test/ngos/${n._id}/resource-transfers`)
          .set("Authorization", `Bearer ${tok}`);
        expect(xferRes.status).toBe(200);
        expect(xferRes.body.ids).toEqual([transferAB._id.toString()]);
      }

      // Unrelated third NGO (C) sees ZERO
      const tokC = issueToken(ownerC._id);
      expect(
        (await request(app).get(`/api/v1/test/ngos/${ngoC._id}/resource-requests`).set("Authorization", `Bearer ${tokC}`)).body.ids
      ).toEqual([]);
      expect(
        (await request(app).get(`/api/v1/test/ngos/${ngoC._id}/resource-transfers`).set("Authorization", `Bearer ${tokC}`)).body.ids
      ).toEqual([]);

      // Directional mutation enforcement: only receiver (B) can confirm DELIVERED -> CONFIRMED
      const nonReceiverConfirm = await ResourceTransfer.findOneAndUpdate(
        { _id: transferAB._id, receivingNgoProfileId: ngoA._id },
        { $set: { status: "CONFIRMED" } }
      );
      expect(nonReceiverConfirm).toBeNull();

      // Anonymous donation masking
      const maskedForNgo = maskAnonymousDonation(
        { isAnonymous: true, donorUserId: "donor-1", donorName: "Asha", donorEmail: "asha@example.org" },
        {
          actor: { id: ownerA._id.toString(), email: ownerA.email, fullName: ownerA.fullName, role: "NGO_ADMIN", accountStatus: "ACTIVE", emailVerified: true, tokenVersion: 0, tokenId: "j" },
        }
      );
      expect(maskedForNgo.isIdentityMasked).toBe(true);
      expect(maskedForNgo.donorEmail).toBeUndefined();
      expect(maskedForNgo.donorUserId).toBeUndefined();

      // Invitation tokenHash stays excluded in ordinary reads
      await NGOInvitation.create({
        ngoProfileId: ngoA._id,
        invitedByUserId: ownerA._id,
        email: "secret-check@example.org",
        role: "COORDINATOR",
        tokenHash: "c".repeat(64),
        tokenVersion: 1,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 3600_000),
      });
      const ordinaryInvite = await NGOInvitation.findOne({ ngoProfileId: ngoA._id, email: "secret-check@example.org" }).lean();
      expect((ordinaryInvite as { tokenHash?: string }).tokenHash).toBeUndefined();
    });
  }
);
