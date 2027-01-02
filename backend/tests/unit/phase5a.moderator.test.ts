import { Types, type ClientSession } from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import type { UserRole } from "../../src/constants/enums";
import { AuditLog } from "../../src/models/AuditLog";
import { Campaign } from "../../src/models/Campaign";
import { CampaignExpense } from "../../src/models/CampaignExpense";
import { ImpactReport } from "../../src/models/ImpactReport";
import { NGOMembership } from "../../src/models/NGOMembership";
import { NGOProfile } from "../../src/models/NGOProfile";
import { NGORequirement } from "../../src/models/NGORequirement";
import { RequirementFulfillment } from "../../src/models/RequirementFulfillment";
import type {
  AuthUserRepository,
  StoredAuthUser,
} from "../../src/services/auth.service";
import { createCampaignService } from "../../src/services/campaign.service";
import { createFinanceService } from "../../src/services/finance.service";
import { createNgoService } from "../../src/services/ngo.service";
import { createResourceService } from "../../src/services/resource.service";
import { signAccessToken } from "../../src/services/token.service";
import type { AuthenticatedUser } from "../../src/types/auth.types";

const oid = () => new Types.ObjectId();

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "phase5a-test-jwt-access-secret-at-least-32-chars!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-client",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "ss_refresh",
  CSRF_COOKIE_NAME: "ss_csrf",
  CSRF_SECRET: "phase5a-test-csrf-secret-at-least-32-chars-long!",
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

function makeStoredUser(role: UserRole, fullName = `User ${role}`): StoredAuthUser {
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

function makeActor(role: UserRole = "MODERATOR"): AuthenticatedUser {
  return {
    id: oid().toHexString(),
    fullName: `Actor ${role}`,
    email: `${role.toLowerCase()}@socialsync.org`,
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 1,
  };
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

function makeFakeSession(): ClientSession {
  return {
    withTransaction: vi.fn(async (fn: () => Promise<void>) => {
      await fn();
    }),
    endSession: vi.fn(async () => undefined),
    inTransaction: vi.fn(() => true),
  } as unknown as ClientSession;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Module 5A — Moderation notifications", () => {
  it("moderateCampaign notifies campaign creator with CAMPAIGN_STATUS after approval and skips on 409 replay", async () => {
    const actor = makeActor("MODERATOR");
    const creatorId = oid();
    const ngoId = oid();
    const campaignId = oid();
    const emitMock = vi.fn().mockResolvedValue(null);
    const auditMock = vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    vi.spyOn(Campaign, "findOne").mockReturnValue(
      mockChain({
        _id: campaignId,
        ngoProfileId: ngoId,
        createdByUserId: creatorId,
        status: "PENDING_APPROVAL",
      }) as never
    );

    const updateSpy = vi.spyOn(Campaign, "findOneAndUpdate");
    updateSpy.mockReturnValueOnce(
      mockChain({
        _id: campaignId,
        ngoProfileId: ngoId,
        createdByUserId: creatorId,
        title: "Clean Water Drive",
        slug: "clean-water-drive",
        summary: "Clean water access",
        description: "Providing clean water kits",
        category: "HEALTHCARE",
        images: [],
        currency: "INR",
        goalAmountMinor: 100000,
        totalRaisedMinor: 0,
        totalSpentMinor: 0,
        successfulDonationCount: 0,
        location: { city: "Pune", state: "MH", country: "India" },
        startDate: new Date(),
        endDate: new Date(Date.now() + 86_400_000),
        status: "APPROVED",
        moderationHistory: [],
      }) as never
    );

    const service = createCampaignService({
      notificationService: { emitNotificationSafe: emitMock },
    });

    await service.moderateCampaign({
      actor,
      campaignId: campaignId.toHexString(),
      dto: { decision: "APPROVED", notes: "Verified details" },
    });

    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: creatorId.toHexString(),
        type: "CAMPAIGN_STATUS",
        title: "Campaign approved",
        relatedEntityType: "Campaign",
        relatedEntityId: campaignId.toHexString(),
      })
    );

    // Replay returns 409 CONFLICT and does NOT emit a duplicate notification
    updateSpy.mockReturnValueOnce(mockChain(null) as never);
    await expect(
      service.moderateCampaign({
        actor,
        campaignId: campaignId.toHexString(),
        dto: { decision: "APPROVED", notes: "Duplicate retry" },
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(emitMock).toHaveBeenCalledTimes(1);
  });

  it("decideNgoVerification notifies authoritative active NGO_OWNER (not legacy adminUserId) and skips duplicate same-status emissions", async () => {
    const actor = makeActor("MODERATOR");
    const legacyCreatorId = oid();
    const currentOwnerId = oid();
    const ngoId = oid();
    const emitBulkMock = vi.fn().mockResolvedValue(1);
    const auditSpy = vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    const findOneSpy = vi.spyOn(NGOProfile, "findOne");
    findOneSpy.mockReturnValueOnce(
      mockChain({
        _id: ngoId,
        adminUserId: legacyCreatorId,
        verificationStatus: "PENDING",
      }) as never
    );

    const updateSpy = vi.spyOn(NGOProfile, "findOneAndUpdate");
    // Atomic pre-update document (`returnDocument: "before"`) on first transition
    updateSpy.mockReturnValueOnce(
      mockChain({
        _id: ngoId,
        adminUserId: legacyCreatorId,
        organizationName: "Hope Foundation",
        registrationNumber: "REG-101",
        verificationStatus: "PENDING",
        verificationDocuments: [],
      }) as never
    );

    vi.spyOn(NGOMembership, "findOne").mockReturnValue(mockChain(null) as never);
    const membershipSpy = vi
      .spyOn(NGOMembership, "find")
      .mockReturnValue(mockChain([{ userId: currentOwnerId }]) as never);

    const service = createNgoService({
      notificationService: { emitBulkNotificationsSafe: emitBulkMock },
    });

    const firstResult = await service.decideNgoVerification({
      actor,
      ngoId: ngoId.toHexString(),
      dto: { decision: "VERIFIED", notes: "All documents valid" },
    });

    expect(firstResult.verificationStatus).toBe("VERIFIED");
    expect(firstResult.verificationNotes).toBe("All documents valid");
    expect(updateSpy).toHaveBeenCalledWith(
      { _id: ngoId, isDeleted: false, verificationStatus: "PENDING" },
      expect.any(Object),
      { returnDocument: "before", runValidators: true }
    );
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          previousStatus: "PENDING",
          newStatus: "VERIFIED",
        }),
      })
    );
    expect(membershipSpy).toHaveBeenCalledWith({
      ngoProfileId: ngoId,
      role: "NGO_OWNER",
      status: "ACTIVE",
    });
    expect(emitBulkMock).toHaveBeenCalledTimes(1);
    expect(emitBulkMock).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientUserId: currentOwnerId.toHexString(),
        type: "MODERATION",
        title: "NGO verification verified",
        relatedEntityType: "NGOProfile",
        relatedEntityId: ngoId.toHexString(),
      }),
    ]);

    // Same-status replay (or concurrent loser) is strictly rejected with 409 and emits no duplicate notification.
    findOneSpy.mockReturnValueOnce(
      mockChain({
        _id: ngoId,
        adminUserId: legacyCreatorId,
        verificationStatus: "VERIFIED",
      }) as never
    );
    await expect(
      service.decideNgoVerification({
        actor,
        ngoId: ngoId.toHexString(),
        dto: { decision: "VERIFIED", notes: "Repeated identical call" },
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Concurrent race where pre-read saw stale PENDING but CAS update matches 0 docs also returns 409.
    findOneSpy.mockReturnValueOnce(
      mockChain({
        _id: ngoId,
        adminUserId: legacyCreatorId,
        verificationStatus: "PENDING",
      }) as never
    );
    updateSpy.mockReturnValueOnce(mockChain(null) as never);
    await expect(
      service.decideNgoVerification({
        actor,
        ngoId: ngoId.toHexString(),
        dto: { decision: "VERIFIED", notes: "Concurrent loser call" },
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(emitBulkMock).toHaveBeenCalledTimes(1);
  });

  it("decideNgoVerification isolates NGOMembership lookup failures without failing moderation", async () => {
    const actor = makeActor("MODERATOR");
    const legacyCreatorId = oid();
    const ngoId = oid();
    const emitBulkMock = vi.fn().mockResolvedValue(0);
    vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    vi.spyOn(NGOProfile, "findOne").mockReturnValue(
      mockChain({
        _id: ngoId,
        adminUserId: legacyCreatorId,
        verificationStatus: "PENDING",
      }) as never
    );
    vi.spyOn(NGOProfile, "findOneAndUpdate").mockReturnValue(
      mockChain({
        _id: ngoId,
        adminUserId: legacyCreatorId,
        organizationName: "Resilient NGO",
        registrationNumber: "REG-202",
        verificationStatus: "PENDING",
        verificationDocuments: [],
      }) as never
    );
    vi.spyOn(NGOMembership, "findOne").mockReturnValue(mockChain(null) as never);
    vi.spyOn(NGOMembership, "find").mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockRejectedValue(new Error("Transient membership read error")),
    } as never);

    const service = createNgoService({
      notificationService: { emitBulkNotificationsSafe: emitBulkMock },
    });

    const result = await service.decideNgoVerification({
      actor,
      ngoId: ngoId.toHexString(),
      dto: { decision: "REJECTED", notes: "Missing tax filing" },
    });

    expect(result.verificationStatus).toBe("REJECTED");
    expect(emitBulkMock).not.toHaveBeenCalled();
  });

  it("verifyFulfillment notifies recordedBy after transaction commit and skips on 409 already-finalized replay", async () => {
    const actor = makeActor("MODERATOR");
    const recorderId = oid();
    const ngoId = oid();
    const reqId = oid();
    const fulfillmentId = oid();
    const emitMock = vi.fn().mockResolvedValue(null);
    vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    const findByIdSpy = vi.spyOn(RequirementFulfillment, "findById");
    findByIdSpy.mockReturnValueOnce(
      mockChain({
        _id: fulfillmentId,
        requirementId: reqId,
        ngoProfileId: ngoId,
        recordedBy: recorderId,
        fulfilledQuantity: 10,
        unit: "kits",
        verificationStatus: "PENDING",
      }) as never
    );
    vi.spyOn(RequirementFulfillment, "findOneAndUpdate").mockReturnValue(
      mockChain({
        _id: fulfillmentId,
        requirementId: reqId,
        ngoProfileId: ngoId,
        recordedBy: recorderId,
        fulfilledQuantity: 10,
        unit: "kits",
        verificationStatus: "VERIFIED",
      }) as never
    );
    vi.spyOn(NGORequirement, "findById").mockReturnValue(
      mockChain({
        _id: reqId,
        requiredQuantity: 20,
        onHandQuantity: 0,
        fulfilledQuantity: 0,
        status: "OPEN",
      }) as never
    );
    vi.spyOn(NGORequirement, "findOneAndUpdate").mockReturnValue(
      mockChain({
        _id: reqId,
        requiredQuantity: 20,
        onHandQuantity: 0,
        fulfilledQuantity: 10,
        shortageQuantity: 10,
        status: "PARTIALLY_FULFILLED",
      }) as never
    );

    const service = createResourceService({
      startSession: async () => makeFakeSession(),
      notificationService: { emitNotificationSafe: emitMock },
    });

    const result = await service.verifyFulfillment({
      actor,
      fulfillmentId: fulfillmentId.toHexString(),
      dto: { decision: "VERIFIED", notes: "Delivery confirmed" },
    });

    expect(result.fulfillment.verificationStatus).toBe("VERIFIED");
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: recorderId.toHexString(),
        type: "MODERATION",
        title: "Fulfillment verified",
        relatedEntityType: "RequirementFulfillment",
        relatedEntityId: fulfillmentId.toHexString(),
      })
    );

    // Already finalized replay throws 409 and emits no duplicate notification
    findByIdSpy.mockReturnValueOnce(
      mockChain({
        _id: fulfillmentId,
        requirementId: reqId,
        ngoProfileId: ngoId,
        recordedBy: recorderId,
        fulfilledQuantity: 10,
        unit: "kits",
        verificationStatus: "VERIFIED",
      }) as never
    );
    await expect(
      service.verifyFulfillment({
        actor,
        fulfillmentId: fulfillmentId.toHexString(),
        dto: { decision: "VERIFIED" },
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(emitMock).toHaveBeenCalledTimes(1);
  });

  it("verifyExpense notifies submittedBy without leaking receiptUrl and handles 409 replay", async () => {
    const actor = makeActor("MODERATOR");
    const submitterId = oid();
    const ngoId = oid();
    const expenseId = oid();
    const emitMock = vi.fn().mockResolvedValue(null);
    vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    vi.spyOn(CampaignExpense, "findById").mockReturnValue(
      mockChain({
        _id: expenseId,
        ngoProfileId: ngoId,
        submittedBy: submitterId,
        status: "ACTIVE",
        verificationStatus: "PENDING",
      }) as never
    );
    const updateSpy = vi.spyOn(CampaignExpense, "findOneAndUpdate");
    updateSpy.mockReturnValueOnce(
      mockChain({
        _id: expenseId,
        ngoProfileId: ngoId,
        verificationStatus: "VERIFIED",
      }) as never
    );

    const service = createFinanceService({
      notificationService: { emitNotificationSafe: emitMock },
    });

    await service.verifyExpense({
      actor,
      expenseId: expenseId.toHexString(),
      dto: { decision: "VERIFIED" },
    });

    expect(emitMock).toHaveBeenCalledTimes(1);
    const payload = emitMock.mock.calls[0][0];
    expect(payload.recipientUserId).toBe(submitterId.toHexString());
    expect(payload.type).toBe("MODERATION");
    expect(payload.relatedEntityType).toBe("CampaignExpense");
    expect(payload.relatedEntityId).toBe(expenseId.toHexString());
    expect(JSON.stringify(payload)).not.toContain("receiptUrl");

    // Replay returns 409 and emits no duplicate notification
    updateSpy.mockReturnValueOnce(mockChain(null) as never);
    await expect(
      service.verifyExpense({
        actor,
        expenseId: expenseId.toHexString(),
        dto: { decision: "VERIFIED" },
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(emitMock).toHaveBeenCalledTimes(1);
  });

  it("verifyImpactReport notifies createdBy and handles 409 replay", async () => {
    const actor = makeActor("MODERATOR");
    const creatorId = oid();
    const ngoId = oid();
    const reportId = oid();
    const emitMock = vi.fn().mockResolvedValue(null);
    vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    vi.spyOn(ImpactReport, "findById").mockReturnValue(
      mockChain({
        _id: reportId,
        ngoProfileId: ngoId,
        createdBy: creatorId,
        verificationStatus: "PENDING",
      }) as never
    );
    const updateSpy = vi.spyOn(ImpactReport, "findOneAndUpdate");
    updateSpy.mockReturnValueOnce(
      mockChain({
        _id: reportId,
        ngoProfileId: ngoId,
        title: "Q1 Impact Summary",
        verificationStatus: "REJECTED",
      }) as never
    );

    const service = createFinanceService({
      notificationService: { emitNotificationSafe: emitMock },
    });

    await service.verifyImpactReport({
      actor,
      reportId: reportId.toHexString(),
      dto: { decision: "REJECTED" },
    });

    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: creatorId.toHexString(),
        type: "MODERATION",
        title: "Impact report rejected",
        relatedEntityType: "ImpactReport",
        relatedEntityId: reportId.toHexString(),
      })
    );

    // Replay returns 409 and emits no duplicate notification
    updateSpy.mockReturnValueOnce(mockChain(null) as never);
    await expect(
      service.verifyImpactReport({
        actor,
        reportId: reportId.toHexString(),
        dto: { decision: "REJECTED" },
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(emitMock).toHaveBeenCalledTimes(1);
  });

  it("real Notification emission failure never invalidates a successful moderation decision", async () => {
    const actor = makeActor("MODERATOR");
    const creatorId = oid();
    const ngoId = oid();
    const reportId = oid();
    vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    const { Notification } = await import("../../src/models/Notification");
    vi.spyOn(Notification, "create").mockRejectedValue(
      new Error("Simulated notification outage")
    );

    vi.spyOn(ImpactReport, "findById").mockReturnValue(
      mockChain({
        _id: reportId,
        ngoProfileId: ngoId,
        createdBy: creatorId,
        verificationStatus: "PENDING",
      }) as never
    );
    vi.spyOn(ImpactReport, "findOneAndUpdate").mockReturnValue(
      mockChain({
        _id: reportId,
        ngoProfileId: ngoId,
        title: "Annual Report",
        verificationStatus: "VERIFIED",
      }) as never
    );

    const service = createFinanceService();
    const updated = await service.verifyImpactReport({
      actor,
      reportId: reportId.toHexString(),
      dto: { decision: "VERIFIED" },
    });

    expect(updated.verificationStatus).toBe("VERIFIED");
  });
});

describe("Module 5A — GET /api/v1/moderation/expenses/:expenseId/receipt", () => {
  it("allows MODERATOR and PLATFORM_ADMIN, audits access without leaking receiptUrl into audit metadata", async () => {
    const moderator = makeStoredUser("MODERATOR");
    const admin = makeStoredUser("PLATFORM_ADMIN");
    const submitterId = oid();
    const ngoId = oid();
    const expenseId = oid();

    const auditSpy = vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);
    vi.spyOn(CampaignExpense, "findById").mockReturnValue(
      mockChain({
        _id: expenseId,
        ngoProfileId: ngoId,
        submittedBy: submitterId,
        receiptUrl: "https://storage.example.org/receipts/exp-1.pdf",
      }) as never
    );

    const { app, tokenFor } = makeAuthContext([moderator, admin]);

    for (const user of [moderator, admin]) {
      const res = await request(app)
        .get(`/api/v1/moderation/expenses/${expenseId.toHexString()}/receipt`)
        .set("Authorization", tokenFor(user));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        expenseId: expenseId.toHexString(),
        receiptUrl: "https://storage.example.org/receipts/exp-1.pdf",
      });
    }

    expect(auditSpy).toHaveBeenCalledTimes(2);
    const loggedPayload = auditSpy.mock.calls[0][0] as unknown as Record<string, unknown>;
    expect(loggedPayload.action).toBe("EXPENSE_RECEIPT_ACCESSED");
    expect(loggedPayload.entityType).toBe("CampaignExpense");
    expect((loggedPayload.metadata as Record<string, unknown>).accessScope).toBe(
      "PLATFORM_MODERATION"
    );
    expect(JSON.stringify(loggedPayload.metadata)).not.toContain("exp-1.pdf");
  });

  it("rejects unauthenticated requests (401) and non-moderator roles (403)", async () => {
    const donor = makeStoredUser("DONOR");
    const volunteer = makeStoredUser("VOLUNTEER");
    const ngoAdmin = makeStoredUser("NGO_ADMIN");
    const expenseId = oid().toHexString();
    const { app, tokenFor } = makeAuthContext([donor, volunteer, ngoAdmin]);

    const unauth = await request(app).get(
      `/api/v1/moderation/expenses/${expenseId}/receipt`
    );
    expect(unauth.status).toBe(401);

    for (const user of [donor, volunteer, ngoAdmin]) {
      const res = await request(app)
        .get(`/api/v1/moderation/expenses/${expenseId}/receipt`)
        .set("Authorization", tokenFor(user));
      expect(res.status).toBe(403);
    }
  });

  it("enforces SoD (403 SOD_VIOLATION) and writes no audit log when moderator submitted the expense", async () => {
    const moderator = makeStoredUser("MODERATOR");
    const expenseId = oid();
    const ngoId = oid();
    const auditSpy = vi.spyOn(AuditLog, "create").mockResolvedValue({} as never);

    vi.spyOn(CampaignExpense, "findById").mockReturnValue(
      mockChain({
        _id: expenseId,
        ngoProfileId: ngoId,
        submittedBy: moderator._id,
        receiptUrl: "https://storage.example.org/receipts/self.pdf",
      }) as never
    );

    const { app, tokenFor } = makeAuthContext([moderator]);
    const res = await request(app)
      .get(`/api/v1/moderation/expenses/${expenseId.toHexString()}/receipt`)
      .set("Authorization", tokenFor(moderator));

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("SOD_VIOLATION");
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid expenseId and 404 for nonexistent expense", async () => {
    const moderator = makeStoredUser("MODERATOR");
    vi.spyOn(CampaignExpense, "findById").mockReturnValue(mockChain(null) as never);
    const { app, tokenFor } = makeAuthContext([moderator]);

    const badRes = await request(app)
      .get("/api/v1/moderation/expenses/not-an-object-id/receipt")
      .set("Authorization", tokenFor(moderator));
    expect(badRes.status).toBe(400);

    const missingRes = await request(app)
      .get(`/api/v1/moderation/expenses/${oid().toHexString()}/receipt`)
      .set("Authorization", tokenFor(moderator));
    expect(missingRes.status).toBe(404);
  });

  it("keeps receiptUrl excluded from GET /api/v1/moderation/expenses list responses", async () => {
    const moderator = makeStoredUser("MODERATOR");
    const expenseId = oid();
    const campaignId = oid();
    const ngoId = oid();

    const findSpy = vi.spyOn(CampaignExpense, "find").mockReturnValue(
      mockChain([
        {
          _id: expenseId,
          campaignId,
          ngoProfileId: ngoId,
          category: "SUPPLIES",
          amountMinor: 5000,
          currency: "INR",
          description: "Blankets",
          expenseDate: new Date(),
          verificationStatus: "PENDING",
          status: "ACTIVE",
        },
      ]) as never
    );
    vi.spyOn(CampaignExpense, "countDocuments").mockResolvedValue(1);
    vi.spyOn(Campaign, "find").mockReturnValue(mockChain([]) as never);
    vi.spyOn(NGOProfile, "find").mockReturnValue(mockChain([]) as never);

    const { app, tokenFor } = makeAuthContext([moderator]);
    const res = await request(app)
      .get("/api/v1/moderation/expenses")
      .set("Authorization", tokenFor(moderator));

    expect(res.status).toBe(200);
    expect(findSpy.mock.results[0].value.select).toHaveBeenCalledWith(
      "-receiptUrl -submittedBy"
    );
    expect(res.body.data.items[0]).not.toHaveProperty("receiptUrl");
    expect(res.body.data.items[0]).not.toHaveProperty("submittedBy");
  });
});
