import { Types } from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import type { UserRole } from "../../src/constants/enums";
import { Campaign } from "../../src/models/Campaign";
import { CampaignExpense } from "../../src/models/CampaignExpense";
import { Donation } from "../../src/models/Donation";
import { ImpactReport } from "../../src/models/ImpactReport";
import { NGOProfile } from "../../src/models/NGOProfile";
import { NGORequirement } from "../../src/models/NGORequirement";
import { RequirementFulfillment } from "../../src/models/RequirementFulfillment";
import type { AuthUserRepository, StoredAuthUser } from "../../src/services/auth.service";
import {
  createNotificationService,
  type NotificationRepository,
} from "../../src/services/notification.service";
import { signAccessToken } from "../../src/services/token.service";

const oid = () => new Types.ObjectId();

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "phase1-test-jwt-access-secret-at-least-32-chars!!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-client",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "ss_refresh",
  CSRF_COOKIE_NAME: "ss_csrf",
  CSRF_SECRET: "phase1-test-csrf-secret-at-least-32-chars-long!!",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
  passwordResetTtlMs: 3_600_000,
  emailVerificationTtlMs: 86_400_000,
  AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
  AUTH_RATE_LIMIT_MAX_REQUESTS: 200,
};

function makeAuthContext(users: StoredAuthUser[]) {
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));
  const repo = {
    async findByIdForAuth(id: string) {
      return userMap.get(id) ?? null;
    },
  } as unknown as AuthUserRepository;

  const app = createApp({ env: testEnv, authDeps: { repo } });
  const tokenFor = (user: StoredAuthUser) =>
    `Bearer ${signAccessToken({ userId: user._id.toString(), tokenVersion: user.tokenVersion }, testEnv).token}`;

  return { app, tokenFor };
}

function makeUser(role: UserRole, fullName = `User ${role}`): StoredAuthUser {
  return {
    _id: oid(),
    fullName,
    email: `${role.toLowerCase()}@example.org`,
    passwordHash: "hashed",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 1,
    isDeleted: false,
  } as unknown as StoredAuthUser;
}

function mockLeanQuery<T>(result: T) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

describe("Phase 1 notification service foundation", () => {
  it("validates and creates a notification via createNotification", async () => {
    const recipientId = oid();
    const createMock = vi.fn().mockImplementation(async (payload) => ({
      _id: oid(),
      ...payload,
      createdAt: new Date(),
    }));
    const service = createNotificationService({
      repo: {
        create: createMock,
        insertMany: vi.fn(),
      } as unknown as NotificationRepository,
    });

    const created = await service.createNotification({
      recipientUserId: recipientId.toHexString(),
      type: "DONATION",
      title: "  Donation recorded  ",
      message: "Your sandbox donation succeeded.",
    });

    expect(created.title).toBe("Donation recorded");
    expect(created.isRead).toBe(false);
    expect(created.recipientUserId).toBe(recipientId.toHexString());
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid payloads in createNotification and swallows errors in emitNotificationSafe", async () => {
    const createMock = vi.fn().mockRejectedValue(new Error("DB down"));
    const service = createNotificationService({
      repo: {
        create: createMock,
        insertMany: vi.fn(),
      } as unknown as NotificationRepository,
    });

    await expect(
      service.createNotification({
        recipientUserId: "not-an-object-id",
        type: "SYSTEM",
        title: "",
        message: "msg",
      })
    ).rejects.toThrow("Invalid notification payload");

    // Non-throwing post-commit safety for invalid input
    const skipped = await service.emitNotificationSafe({
      recipientUserId: "bad-id",
      type: "SYSTEM",
      title: "Test",
      message: "Body",
    });
    expect(skipped).toBeNull();
    expect(createMock).not.toHaveBeenCalled();

    // Non-throwing post-commit safety for DB outage
    const failed = await service.emitNotificationSafe({
      recipientUserId: oid().toHexString(),
      type: "SYSTEM",
      title: "Test",
      message: "Body",
    });
    expect(failed).toBeNull();
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates recipients and skips invalid entries in emitBulkNotificationsSafe", async () => {
    const recipient = oid().toHexString();
    const entity = oid().toHexString();
    const insertMany = vi.fn().mockImplementation(async (docs) =>
      docs.map((d: object) => ({ _id: oid(), ...d }))
    );
    const service = createNotificationService({
      repo: {
        create: vi.fn(),
        insertMany,
      } as unknown as NotificationRepository,
    });

    const count = await service.emitBulkNotificationsSafe([
      {
        recipientUserId: recipient,
        type: "MODERATION",
        title: "Decision posted",
        message: "Approved",
        relatedEntityId: entity,
      },
      {
        recipientUserId: recipient,
        type: "MODERATION",
        title: "Duplicate",
        message: "Should dedupe",
        relatedEntityId: entity,
      },
      {
        recipientUserId: "invalid-id",
        type: "MODERATION",
        title: "Bad",
        message: "Skipped",
      },
    ]);

    expect(count).toBe(1);
    expect(insertMany).toHaveBeenCalledTimes(1);
    expect(insertMany.mock.calls[0][0]).toHaveLength(1);
  });
});

describe("Phase 1 P0 backend endpoints security & contracts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects unauthenticated requests to all new Phase 1 endpoints with 401", async () => {
    const { app } = makeAuthContext([]);
    const fakeId = oid().toHexString();

    for (const path of [
      `/api/v1/donations/${fakeId}`,
      `/api/v1/moderation/campaigns/${fakeId}`,
      "/api/v1/moderation/fulfillments",
      "/api/v1/moderation/expenses",
      "/api/v1/moderation/impact-reports",
    ]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(401);
    }
  });

  it("allows donor to retrieve own donation, blocks others with 404, and preserves /donations/me route order", async () => {
    const donorA = makeUser("DONOR", "Alice Donor");
    const donorB = makeUser("DONOR", "Bob Donor");
    const donationId = oid();
    const campaignId = oid();
    const ngoId = oid();
    const { app, tokenFor } = makeAuthContext([donorA, donorB]);

    const donationDoc = {
      _id: donationId,
      donorUserId: new Types.ObjectId(donorA._id.toString()),
      campaignId,
      ngoProfileId: ngoId,
      amountMinor: 250000,
      currency: "INR",
      donationType: "CAMPAIGN_SUPPORT",
      isSandbox: true,
      sandboxTransactionRef: "SBX-TEST-001",
      donationDate: new Date("2026-12-01T10:00:00.000Z"),
      status: "SUCCEEDED",
      isAnonymous: false,
      donorMessage: "Keep going!",
    };

    const findOneSpy = vi
      .spyOn(Donation, "findOne")
      .mockImplementation((filter: Record<string, unknown>) => {
        const matchesOwner =
          String(filter.donorUserId) === String(donorA._id);
        return mockLeanQuery(matchesOwner ? donationDoc : null) as never;
      });
    vi.spyOn(Donation, "find").mockReturnValue(
      mockLeanQuery([donationDoc]) as never
    );
    vi.spyOn(Donation, "countDocuments").mockResolvedValue(1 as never);
    vi.spyOn(Campaign, "findOne").mockReturnValue(
      mockLeanQuery({
        _id: campaignId,
        title: "Clean Water Drive",
        slug: "clean-water-drive",
        category: "ENVIRONMENT",
        status: "ACTIVE",
      }) as never
    );
    vi.spyOn(Campaign, "find").mockReturnValue(
      mockLeanQuery([
        {
          _id: campaignId,
          title: "Clean Water Drive",
          slug: "clean-water-drive",
          category: "ENVIRONMENT",
          status: "ACTIVE",
        },
      ]) as never
    );
    vi.spyOn(NGOProfile, "findOne").mockReturnValue(
      mockLeanQuery({
        _id: ngoId,
        organizationName: "Green Horizon Trust",
        verificationStatus: "VERIFIED",
        address: { city: "Pune", state: "MH", country: "IN" },
      }) as never
    );
    vi.spyOn(NGOProfile, "find").mockReturnValue(
      mockLeanQuery([
        {
          _id: ngoId,
          organizationName: "Green Horizon Trust",
          verificationStatus: "VERIFIED",
        },
      ]) as never
    );

    // /donations/me must NOT be shadowed by /donations/:donationId
    const meRes = await request(app)
      .get("/api/v1/donations/me")
      .set("Authorization", tokenFor(donorA));
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.items).toHaveLength(1);

    // Own donation returns 200 with safe receipt enrichment
    const ownRes = await request(app)
      .get(`/api/v1/donations/${donationId.toHexString()}`)
      .set("Authorization", tokenFor(donorA));
    expect(ownRes.status).toBe(200);
    expect(ownRes.body.data.donation.sandboxTransactionRef).toBe("SBX-TEST-001");
    expect(ownRes.body.data.donation.campaign.title).toBe("Clean Water Drive");
    expect(ownRes.body.data.donation.ngo.organizationName).toBe(
      "Green Horizon Trust"
    );

    // Another donor gets 404 (no cross-donor leak)
    const otherRes = await request(app)
      .get(`/api/v1/donations/${donationId.toHexString()}`)
      .set("Authorization", tokenFor(donorB));
    expect(otherRes.status).toBe(404);
    expect(findOneSpy).toHaveBeenCalled();
  });

  it("denies non-moderators from moderation detail and queue endpoints", async () => {
    const donor = makeUser("DONOR");
    const ngoAdmin = makeUser("NGO_ADMIN");
    const volunteer = makeUser("VOLUNTEER");
    const { app, tokenFor } = makeAuthContext([donor, ngoAdmin, volunteer]);
    const fakeId = oid().toHexString();

    for (const user of [donor, ngoAdmin, volunteer]) {
      for (const path of [
        `/api/v1/moderation/campaigns/${fakeId}`,
        "/api/v1/moderation/fulfillments",
        "/api/v1/moderation/expenses",
        "/api/v1/moderation/impact-reports",
      ]) {
        const res = await request(app)
          .get(path)
          .set("Authorization", tokenFor(user));
        expect(res.status, `${user.role} ${path}`).toBe(403);
      }
    }
  });

  it("enforces SoD on GET /moderation/campaigns/:campaignId", async () => {
    const modCreator = makeUser("MODERATOR", "Creator Mod");
    const modReviewer = makeUser("MODERATOR", "Reviewer Mod");
    const campaignId = oid();
    const ngoId = oid();
    const { app, tokenFor } = makeAuthContext([modCreator, modReviewer]);

    vi.spyOn(Campaign, "findOne").mockReturnValue(
      mockLeanQuery({
        _id: campaignId,
        ngoProfileId: ngoId,
        createdByUserId: new Types.ObjectId(modCreator._id.toString()),
        title: "Pending Drive",
        slug: "pending-drive",
        summary: "Summary text for pending drive.",
        description: "Full description of pending campaign.",
        category: "EDUCATION",
        images: [],
        currency: "INR",
        goalAmountMinor: 100000,
        totalRaisedMinor: 0,
        totalSpentMinor: 0,
        successfulDonationCount: 0,
        location: { city: "Pune", state: "MH", country: "IN" },
        startDate: new Date(),
        endDate: new Date(Date.now() + 86_400_000),
        status: "PENDING_APPROVAL",
        moderationHistory: [],
        isDeleted: false,
      }) as never
    );
    vi.spyOn(NGOProfile, "findOne").mockReturnValue(
      mockLeanQuery({
        _id: ngoId,
        organizationName: "Alpha Trust",
        registrationNumber: "REG-001",
        verificationStatus: "VERIFIED",
        address: { city: "Pune", state: "MH", country: "IN" },
      }) as never
    );

    const selfRes = await request(app)
      .get(`/api/v1/moderation/campaigns/${campaignId.toHexString()}`)
      .set("Authorization", tokenFor(modCreator));
    expect(selfRes.status).toBe(403);
    expect(selfRes.body.code).toBe("SOD_VIOLATION");

    const reviewerRes = await request(app)
      .get(`/api/v1/moderation/campaigns/${campaignId.toHexString()}`)
      .set("Authorization", tokenFor(modReviewer));
    expect(reviewerRes.status).toBe(200);
    expect(reviewerRes.body.data.campaign.status).toBe("PENDING_APPROVAL");
    expect(reviewerRes.body.data.ngo.organizationName).toBe("Alpha Trust");
  });

  it("supports pagination, filtering, SoD exclusion, and field protection on moderation queues", async () => {
    const mod = makeUser("MODERATOR");
    const reqId = oid();
    const campId = oid();
    const ngoId = oid();
    const { app, tokenFor } = makeAuthContext([mod]);

    const fulfillFind = vi.spyOn(RequirementFulfillment, "find").mockReturnValue(
      mockLeanQuery([
        {
          _id: oid(),
          requirementId: reqId,
          ngoProfileId: ngoId,
          fulfilledQuantity: 10,
          unit: "kits",
          fulfillmentDate: new Date(),
          verificationStatus: "PENDING",
          evidenceUrls: [],
        },
      ]) as never
    );
    vi.spyOn(RequirementFulfillment, "countDocuments").mockResolvedValue(1 as never);
    vi.spyOn(NGORequirement, "find").mockReturnValue(
      mockLeanQuery([
        {
          _id: reqId,
          resourceName: "Hygiene Kits",
          category: "HYGIENE_KITS",
          urgency: "HIGH",
          requiredQuantity: 50,
          onHandQuantity: 10,
          fulfilledQuantity: 0,
          shortageQuantity: 40,
          status: "OPEN",
        },
      ]) as never
    );
    vi.spyOn(NGOProfile, "find").mockReturnValue(
      mockLeanQuery([
        {
          _id: ngoId,
          organizationName: "Hope Trust",
          verificationStatus: "VERIFIED",
        },
      ]) as never
    );

    const expChain = mockLeanQuery([
      {
        _id: oid(),
        campaignId: campId,
        ngoProfileId: ngoId,
        category: "SUPPLIES",
        amountMinor: 5000,
        currency: "INR",
        description: "Bought kits",
        expenseDate: new Date(),
        verificationStatus: "PENDING",
        status: "ACTIVE",
      },
    ]);
    const expFind = vi.spyOn(CampaignExpense, "find").mockReturnValue(expChain as never);
    vi.spyOn(CampaignExpense, "countDocuments").mockResolvedValue(1 as never);
    vi.spyOn(Campaign, "find").mockReturnValue(
      mockLeanQuery([{ _id: campId, title: "Relief Drive", status: "ACTIVE" }]) as never
    );

    const repFind = vi.spyOn(ImpactReport, "find").mockReturnValue(
      mockLeanQuery([
        {
          _id: oid(),
          campaignId: campId,
          ngoProfileId: ngoId,
          title: "Q1 Impact",
          beneficiariesReached: 100,
          resourcesDistributed: [],
          outcomesAchieved: "Reached 100 families.",
          supportingEvidenceUrls: [],
          reportingPeriodStart: new Date(),
          reportingPeriodEnd: new Date(),
          currency: "INR",
          fundsReceivedMinor: 10000,
          fundsSpentMinor: 5000,
          verificationStatus: "PENDING",
        },
      ]) as never
    );
    vi.spyOn(ImpactReport, "countDocuments").mockResolvedValue(1 as never);

    const fRes = await request(app)
      .get("/api/v1/moderation/fulfillments?verificationStatus=PENDING&page=1&limit=10")
      .set("Authorization", tokenFor(mod));
    expect(fRes.status).toBe(200);
    expect(fRes.body.data.items[0].requirement.resourceName).toBe("Hygiene Kits");
    expect(fulfillFind.mock.calls[0][0]).toMatchObject({
      verificationStatus: "PENDING",
      recordedBy: { $ne: expect.any(Types.ObjectId) },
    });

    const eRes = await request(app)
      .get("/api/v1/moderation/expenses?verificationStatus=PENDING&page=1&limit=10")
      .set("Authorization", tokenFor(mod));
    expect(eRes.status).toBe(200);
    expect(eRes.body.data.items[0].campaign.title).toBe("Relief Drive");
    expect(expChain.select).toHaveBeenCalledWith("-receiptUrl -submittedBy");
    expect(expFind.mock.calls[0][0]).toMatchObject({
      status: "ACTIVE",
      verificationStatus: "PENDING",
      submittedBy: { $ne: expect.any(Types.ObjectId) },
    });

    const rRes = await request(app)
      .get("/api/v1/moderation/impact-reports?verificationStatus=PENDING&page=1&limit=10")
      .set("Authorization", tokenFor(mod));
    expect(rRes.status).toBe(200);
    expect(rRes.body.data.items[0].title).toBe("Q1 Impact");
    expect(repFind.mock.calls[0][0]).toMatchObject({
      verificationStatus: "PENDING",
      createdBy: { $ne: expect.any(Types.ObjectId) },
    });

    // Private NGO DRAFT impact reports must be rejected in moderation queue filter
    const draftRes = await request(app)
      .get("/api/v1/moderation/impact-reports?verificationStatus=DRAFT")
      .set("Authorization", tokenFor(mod));
    expect(draftRes.status).toBe(400);
  });
});
