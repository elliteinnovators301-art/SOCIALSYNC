import { Types } from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import type { UserRole } from "../../src/constants/enums";
import { AuditLog } from "../../src/models/AuditLog";
import { Campaign } from "../../src/models/Campaign";
import { Donation } from "../../src/models/Donation";
import { NGOProfile } from "../../src/models/NGOProfile";
import { NGORequirement } from "../../src/models/NGORequirement";
import type { AuthUserRepository, StoredAuthUser } from "../../src/services/auth.service";
import { createDonationService } from "../../src/services/donation.service";
import { signAccessToken } from "../../src/services/token.service";

const oid = () => new Types.ObjectId();

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "phase2-test-jwt-access-secret-at-least-32-chars!!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-client",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "ss_refresh",
  CSRF_COOKIE_NAME: "ss_csrf",
  CSRF_SECRET: "phase2-test-csrf-secret-at-least-32-chars-long!!",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
  passwordResetTtlMs: 3_600_000,
  emailVerificationTtlMs: 86_400_000,
  AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
  AUTH_RATE_LIMIT_MAX_REQUESTS: 200,
};

function makeUser(role: UserRole = "DONOR"): StoredAuthUser {
  return {
    _id: oid(),
    fullName: "Test Donor",
    email: "donor@example.org",
    passwordHash: "hashed",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 1,
    isDeleted: false,
  } as unknown as StoredAuthUser;
}

function makeApp(users: StoredAuthUser[]) {
  const map = new Map(users.map((u) => [u._id.toString(), u]));
  const repo = {
    async findByIdForAuth(id: string) {
      return map.get(id) ?? null;
    },
  } as unknown as AuthUserRepository;
  const app = createApp({ env: testEnv, authDeps: { repo } });
  const auth = (u: StoredAuthUser) =>
    `Bearer ${signAccessToken({ userId: u._id.toString(), tokenVersion: u.tokenVersion }, testEnv).token}`;
  return { app, auth };
}

function mockChain<T>(result: T) {
  return {
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    session: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(result),
  };
}

describe("Phase 2 Donor backend APIs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes authoritative lifetime donor summary grouped by currency on GET /donations/me/summary", async () => {
    const donor = makeUser("DONOR");
    const { app, auth } = makeApp([donor]);

    const aggSpy = vi
      .spyOn(Donation, "aggregate")
      .mockResolvedValueOnce([
        { _id: "SUCCEEDED", count: 4 },
        { _id: "FAILED", count: 2 },
        { _id: "PENDING", count: 1 },
        { _id: "REVERSED", count: 1 },
      ] as never)
      .mockResolvedValueOnce([
        { _id: "INR", totalAmountMinor: 450000, count: 3 },
        { _id: "USD", totalAmountMinor: 2500, count: 1 },
      ] as never);

    const res = await request(app)
      .get("/api/v1/donations/me/summary")
      .set("Authorization", auth(donor));

    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({
      totalDonations: 8,
      succeededCount: 4,
      pendingCount: 1,
      failedCount: 2,
      reversedCount: 1,
      succeededTotalsByCurrency: [
        { currency: "INR", totalAmountMinor: 450000, count: 3 },
        { currency: "USD", totalAmountMinor: 2500, count: 1 },
      ],
    });
    expect(aggSpy).toHaveBeenCalledTimes(2);
  });

  it("applies status/campaign/date filters, validates date ordering, and enriches GET /donations/me", async () => {
    const donor = makeUser("DONOR");
    const campId = oid();
    const ngoId = oid();
    const { app, auth } = makeApp([donor]);

    const findChain = mockChain([
      {
        _id: oid(),
        donorUserId: new Types.ObjectId(donor._id.toString()),
        campaignId: campId,
        ngoProfileId: ngoId,
        amountMinor: 100000,
        currency: "INR",
        donationType: "CAMPAIGN_SUPPORT",
        isSandbox: true,
        sandboxTransactionRef: "SBX-FILTER-1",
        donationDate: new Date("2026-06-15T00:00:00.000Z"),
        status: "SUCCEEDED",
        isAnonymous: false,
      },
    ]);
    const findSpy = vi.spyOn(Donation, "find").mockReturnValue(findChain as never);
    vi.spyOn(Donation, "countDocuments").mockResolvedValue(1 as never);
    vi.spyOn(Campaign, "find").mockReturnValue(
      mockChain([{ _id: campId, title: "School Kits", slug: "school-kits", category: "EDUCATION", status: "ACTIVE" }]) as never
    );
    vi.spyOn(NGOProfile, "find").mockReturnValue(
      mockChain([{ _id: ngoId, organizationName: "EduBridge", verificationStatus: "VERIFIED" }]) as never
    );

    const res = await request(app)
      .get(
        `/api/v1/donations/me?status=SUCCEEDED&campaignId=${campId.toHexString()}&fromDate=2026-06-01&toDate=2026-06-30`
      )
      .set("Authorization", auth(donor));

    expect(res.status).toBe(200);
    expect(res.body.data.items[0].campaign.title).toBe("School Kits");
    expect(res.body.data.items[0].ngo.organizationName).toBe("EduBridge");
    expect(findChain.select).toHaveBeenCalledWith("-idempotencyKey");
    expect(findSpy.mock.calls[0][0]).toMatchObject({
      status: "SUCCEEDED",
      campaignId: expect.any(Types.ObjectId),
      donationDate: {
        $gte: expect.any(Date),
        $lte: expect.any(Date),
      },
    });

    const badRange = await request(app)
      .get("/api/v1/donations/me?fromDate=2026-07-10&toDate=2026-07-01")
      .set("Authorization", auth(donor));
    expect(badRange.status).toBe(400);
  });

  it("enriches GET /api/v1/requirements with safe NGO and active campaign summaries", async () => {
    const ngoId = oid();
    const campId = oid();
    const { app } = makeApp([]);

    vi.spyOn(NGORequirement, "find").mockReturnValue(
      mockChain([
        {
          _id: oid(),
          ngoProfileId: ngoId,
          campaignId: campId,
          category: "FOOD_KITS",
          resourceName: "Ration Packs",
          unit: "packs",
          requiredQuantity: 50,
          onHandQuantity: 10,
          fulfilledQuantity: 15,
          shortageQuantity: 25,
          urgency: "HIGH",
          location: { city: "Pune", state: "MH", country: "IN" },
          requiredByDate: new Date(),
          status: "PARTIALLY_FULFILLED",
        },
      ]) as never
    );
    vi.spyOn(NGORequirement, "countDocuments").mockResolvedValue(1 as never);
    vi.spyOn(NGOProfile, "find").mockReturnValue(
      mockChain([{ _id: ngoId, organizationName: "Care Trust", verificationStatus: "VERIFIED" }]) as never
    );
    vi.spyOn(Campaign, "find").mockReturnValue(
      mockChain([{ _id: campId, title: "Food Relief", status: "ACTIVE", currency: "INR", goalAmountMinor: 100000, totalRaisedMinor: 25000 }]) as never
    );

    const res = await request(app).get("/api/v1/requirements?category=FOOD_KITS&urgency=HIGH&city=Pune");
    expect(res.status).toBe(200);
    expect(res.body.data.items[0].ngo.organizationName).toBe("Care Trust");
    expect(res.body.data.items[0].campaign.title).toBe("Food Relief");
  });

  it("emits post-commit notification on new donation, skips duplicate on idempotent replay, and ignores notification errors", async () => {
    const actor = {
      id: oid().toHexString(),
      email: "donor@example.org",
      fullName: "Donor One",
      role: "DONOR" as const,
      accountStatus: "ACTIVE" as const,
      emailVerified: true,
      tokenVersion: 1,
      tokenId: "jti-1",
    };
    const campId = oid();
    const ngoId = oid();
    const emitMock = vi.fn().mockResolvedValue(null); // simulates swallowed notification error

    const createdId = oid();
    const sessionStub = {
      withTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()),
      endSession: vi.fn(async () => {}),
    };

    const service = createDonationService({
      startSession: async () => sessionStub as never,
      notificationService: { emitNotificationSafe: emitMock },
    });

    const existingDoc = {
      _id: createdId,
      donorUserId: new Types.ObjectId(actor.id),
      campaignId: campId,
      ngoProfileId: ngoId,
      amountMinor: 50000,
      currency: "INR",
      donationType: "CAMPAIGN_SUPPORT",
      isSandbox: true,
      sandboxTransactionRef: "SBX-REPLAY-1",
      idempotencyKey: "idem-key-123456",
      donationDate: new Date(),
      status: "SUCCEEDED",
      isAnonymous: false,
    };

    // Replay case: MUST NOT emit notification
    vi.spyOn(Donation, "findOne").mockReturnValueOnce(mockChain(existingDoc) as never);
    const replayRes = await service.createSandboxDonation({
      actor,
      campaignId: campId.toHexString(),
      idempotencyKey: "idem-key-123456",
      dto: {
        amountMinor: 50000,
        currency: "INR",
        donationType: "CAMPAIGN_SUPPORT",
        isAnonymous: false,
        simulateOutcome: "SUCCEEDED",
      },
    });
    expect(replayRes.replayed).toBe(true);
    expect(emitMock).not.toHaveBeenCalled();

    // New SUCCEEDED donation: emits notification once post-commit and succeeds even if emit returns null
    vi.spyOn(AuditLog, "create").mockResolvedValue([{}] as never);
    vi.spyOn(Donation, "findOne").mockReturnValueOnce(mockChain(null) as never);
    vi.spyOn(Campaign, "findOne").mockReturnValueOnce(
      mockChain({ _id: campId, ngoProfileId: ngoId, currency: "INR", status: "ACTIVE" }) as never
    );
    vi.spyOn(NGOProfile, "findOne").mockReturnValueOnce(
      mockChain({ _id: ngoId, verificationStatus: "VERIFIED" }) as never
    );
    vi.spyOn(Donation, "create").mockResolvedValueOnce([
      {
        toObject: () => ({ ...existingDoc, _id: oid(), status: "SUCCEEDED", sandboxTransactionRef: "SBX-NEW-1" }),
      },
    ] as never);
    vi.spyOn(Campaign, "updateOne").mockResolvedValueOnce({ matchedCount: 1 } as never);

    const newOkRes = await service.createSandboxDonation({
      actor,
      campaignId: campId.toHexString(),
      idempotencyKey: "idem-new-ok-12345",
      dto: {
        amountMinor: 50000,
        currency: "INR",
        donationType: "CAMPAIGN_SUPPORT",
        isAnonymous: false,
        simulateOutcome: "SUCCEEDED",
      },
    });
    expect(newOkRes.replayed).toBe(false);
    expect(newOkRes.donation.status).toBe("SUCCEEDED");
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: actor.id,
        type: "DONATION",
        title: "Sandbox donation succeeded",
      })
    );

    // New FAILED donation: does NOT update Campaign totals, emits failure notification
    emitMock.mockClear();
    vi.spyOn(Donation, "findOne").mockReturnValueOnce(mockChain(null) as never);
    vi.spyOn(Campaign, "findOne").mockReturnValueOnce(
      mockChain({ _id: campId, ngoProfileId: ngoId, currency: "INR", status: "ACTIVE" }) as never
    );
    vi.spyOn(NGOProfile, "findOne").mockReturnValueOnce(
      mockChain({ _id: ngoId, verificationStatus: "VERIFIED" }) as never
    );
    vi.spyOn(Donation, "create").mockResolvedValueOnce([
      {
        toObject: () => ({
          ...existingDoc,
          _id: oid(),
          status: "FAILED",
          failureReason: "Simulated sandbox failure",
          sandboxTransactionRef: "SBX-FAIL-1",
        }),
      },
    ] as never);
    const campUpdateSpy = vi.spyOn(Campaign, "updateOne").mockClear();

    const failRes = await service.createSandboxDonation({
      actor,
      campaignId: campId.toHexString(),
      idempotencyKey: "idem-new-fail-12345",
      dto: {
        amountMinor: 50000,
        currency: "INR",
        donationType: "CAMPAIGN_SUPPORT",
        isAnonymous: false,
        simulateOutcome: "FAILED",
      },
    });
    expect(failRes.donation.status).toBe("FAILED");
    expect(campUpdateSpy).not.toHaveBeenCalled();
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: actor.id,
        type: "DONATION",
        title: "Sandbox donation failed",
      })
    );
  });
});
