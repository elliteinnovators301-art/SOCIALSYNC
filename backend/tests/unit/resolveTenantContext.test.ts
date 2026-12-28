import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import type {
  MembershipStatus,
  NgoMembershipRole,
  UserRole,
  VerificationStatus,
} from "../../src/constants/enums";
import { PERMISSIONS } from "../../src/constants/permissions";
import { createAuthenticateMiddleware } from "../../src/middleware/authenticate";
import { requirePermission } from "../../src/middleware/requirePermission";
import { requireVerifiedNgo } from "../../src/middleware/requireVerifiedNgo";
import {
  createImmutablePermissionSet,
  createResolveTenantContext,
  type ResolvedMembershipRecord,
  type ResolvedNgoRecord,
  type TenantLookupRepository,
} from "../../src/middleware/resolveTenantContext";
import type { StoredAuthUser } from "../../src/services/auth.service";
import { signAccessToken } from "../../src/services/token.service";
import { toTenantScope } from "../../src/utils/tenantQuery";

const NGO_A = "64b7f8c2e1b0a12345678901";
const NGO_B = "64b7f8c2e1b0a12345678902";
const NGO_MISSING = "64b7f8c2e1b0a123456789ff";

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "tenant_ctx_test_secret_at_least_32_characters_xyz",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-web",
  refreshTokenTtlMs: 7 * 86_400_000,
  COOKIE_NAME: "socialsync_refresh",
  CSRF_COOKIE_NAME: "socialsync_csrf",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
};

function makeHarness(options?: {
  ngos?: Map<string, ResolvedNgoRecord>;
  memberships?: ResolvedMembershipRecord[];
  users?: Map<string, StoredAuthUser>;
  customParamName?: string;
  forceDbError?: boolean;
}) {
  const users = options?.users ?? new Map<string, StoredAuthUser>();
  const ngos = options?.ngos ?? new Map<string, ResolvedNgoRecord>();
  const memberships = options?.memberships ?? [];

  const findActiveNgoById = vi.fn(async (ngoId: string) => {
    if (options?.forceDbError) throw new Error("Simulated Mongo outage");
    const rec = ngos.get(ngoId);
    if (!rec || rec.isDeleted) return null;
    return rec;
  });

  const findActiveMembership = vi.fn(async (userId: string, ngoId: string) => {
    if (options?.forceDbError) throw new Error("Simulated Mongo outage");
    return (
      memberships.find(
        (m) =>
          m.userId.toString() === userId &&
          m.ngoProfileId.toString() === ngoId &&
          m.status === "ACTIVE"
      ) ?? null
    );
  });

  const repo: TenantLookupRepository = {
    findActiveNgoById,
    findActiveMembership,
  };

  const authenticate = createAuthenticateMiddleware(testEnv, {
    async findByIdForAuth(id: string) {
      return users.get(id) ?? null;
    },
  });

  const resolveTenant = createResolveTenantContext({
    repo,
    paramName: options?.customParamName,
  });

  const app = createApp({
    env: testEnv,
    getDbState: () => "CONNECTED",
    mountTestRoutes: (expressApp) => {
      // Unauthenticated tenant route (verifies middleware enforces 401 itself)
      expressApp.get(
        "/api/v1/test/unauth/:ngoId/context",
        resolveTenant,
        (_req, res) => res.json({ ok: true })
      );

      // Standard tenant context inspection route (no verified-only gate)
      expressApp.post(
        "/api/v1/test/ngos/:ngoId/draft",
        authenticate,
        resolveTenant,
        requirePermission(PERMISSIONS.NGO_READ_TENANT, "NGO"),
        (req, res) => {
          const ctx = req.tenantContext!;
          const scope = toTenantScope(ctx);
          res.json({
            ngoProfileId: ctx.ngoProfileId,
            scopeNgoId: scope.ngoProfileId.toHexString(),
            verificationStatus: ctx.verificationStatus,
            membershipId: ctx.membershipId,
            tenantRole: ctx.tenantRole,
            membershipVersion: ctx.membershipVersion,
            hasCampaignCreate: ctx.permissions.has(PERMISSIONS.CAMPAIGN_CREATE),
            hasExpenseVoid: ctx.permissions.has(PERMISSIONS.EXPENSE_VOID),
            isFrozen: Object.isFrozen(ctx),
            permsFrozen: Object.isFrozen(ctx.permissions),
          });
        }
      );

      // Verified-only operation
      expressApp.post(
        "/api/v1/test/ngos/:ngoId/publish",
        authenticate,
        resolveTenant,
        requireVerifiedNgo,
        requirePermission(PERMISSIONS.CAMPAIGN_SUBMIT, "NGO"),
        (_req, res) => res.json({ published: true })
      );

      // Missing TenantContext before requireVerifiedNgo
      expressApp.post(
        "/api/v1/test/missing-context",
        authenticate,
        requireVerifiedNgo,
        (_req, res) => res.json({ ok: true })
      );

      // Custom parameter name route
      if (options?.customParamName) {
        expressApp.get(
          `/api/v1/test/custom/:${options.customParamName}/info`,
          authenticate,
          resolveTenant,
          (req, res) =>
            res.json({ ngoProfileId: req.tenantContext!.ngoProfileId })
        );
      }
    },
  });

  const tokenFor = (id: string) =>
    signAccessToken(
      { userId: id, tokenVersion: users.get(id)!.tokenVersion },
      testEnv
    ).token;

  return { app, users, ngos, memberships, findActiveNgoById, findActiveMembership, tokenFor };
}

function makeUser(id: string, role: UserRole): StoredAuthUser {
  return {
    _id: { toString: () => id },
    fullName: id,
    email: `${id}@example.org`,
    passwordHash: "hashed",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 0,
    isDeleted: false,
  };
}

function makeNgo(
  id: string,
  verificationStatus: VerificationStatus = "VERIFIED",
  isDeleted = false
): ResolvedNgoRecord {
  return {
    _id: { toString: () => id },
    verificationStatus,
    isDeleted,
  };
}

function makeMembership(
  id: string,
  userId: string,
  ngoId: string,
  role: NgoMembershipRole,
  status: MembershipStatus = "ACTIVE",
  membershipVersion = 1
): ResolvedMembershipRecord {
  return {
    _id: { toString: () => id },
    userId: { toString: () => userId },
    ngoProfileId: { toString: () => ngoId },
    role,
    status,
    membershipVersion,
  };
}

describe("Phase 4.4C-1 — resolveTenantContext & requireVerifiedNgo (Unit / Supertest)", () => {
  it("enforces 401 when unauthenticated and 400 INVALID_ID before any DB lookup", async () => {
    const h = makeHarness();

    const unauth = await request(h.app).get(`/api/v1/test/unauth/${NGO_A}/context`);
    expect(unauth.status).toBe(401);
    expect(unauth.body.code).toBe("UNAUTHENTICATED");

    h.users.set("u-1", makeUser("u-1", "DONOR"));
    const invalid = await request(h.app)
      .post("/api/v1/test/ngos/not-a-valid-objectid/draft")
      .set("Authorization", `Bearer ${h.tokenFor("u-1")}`);
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("INVALID_ID");
    expect(h.findActiveNgoById).not.toHaveBeenCalled();
    expect(h.findActiveMembership).not.toHaveBeenCalled();
  });

  it("returns uniform 404 NOT_FOUND for missing NGO, deleted NGO, non-member, suspended, and revoked membership (C-01 Option B)", async () => {
    const users = new Map([
      ["u-non", makeUser("u-non", "DONOR")],
      ["u-susp", makeUser("u-susp", "DONOR")],
      ["u-rev", makeUser("u-rev", "DONOR")],
      ["u-del", makeUser("u-del", "DONOR")],
    ]);
    const ngos = new Map([
      [NGO_A, makeNgo(NGO_A, "VERIFIED", false)],
      [NGO_B, makeNgo(NGO_B, "VERIFIED", true)], // deleted
    ]);
    const memberships = [
      makeMembership("m-1", "u-susp", NGO_A, "NGO_ADMIN", "SUSPENDED"),
      makeMembership("m-2", "u-rev", NGO_A, "NGO_OWNER", "REVOKED"),
      makeMembership("m-3", "u-del", NGO_B, "NGO_OWNER", "ACTIVE"),
    ];
    const h = makeHarness({ users, ngos, memberships });

    const cases = [
      ["u-non", NGO_MISSING], // missing NGO
      ["u-del", NGO_B], // deleted NGO
      ["u-non", NGO_A], // non-member
      ["u-susp", NGO_A], // suspended membership
      ["u-rev", NGO_A], // revoked membership
    ] as const;

    const responses = [];
    for (const [uid, ngoId] of cases) {
      const res = await request(h.app)
        .post(`/api/v1/test/ngos/${ngoId}/draft`)
        .set("Authorization", `Bearer ${h.tokenFor(uid)}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("NOT_FOUND");
      responses.push(res.body.message);
    }
    // Identical anti-enumeration message across all 5 cases
    expect(new Set(responses).size).toBe(1);
  });

  it("resolves active NGO_OWNER, NGO_ADMIN, and specialist roles into immutable TenantContext", async () => {
    const users = new Map([
      ["u-owner", makeUser("u-owner", "DONOR")],
      ["u-admin", makeUser("u-admin", "VOLUNTEER")],
      ["u-fin", makeUser("u-fin", "DONOR")],
    ]);
    const ngos = new Map([[NGO_A, makeNgo(NGO_A, "VERIFIED")]]);
    const memberships = [
      makeMembership("m-o", "u-owner", NGO_A, "NGO_OWNER", "ACTIVE", 3),
      makeMembership("m-a", "u-admin", NGO_A, "NGO_ADMIN", "ACTIVE", 2),
      makeMembership("m-f", "u-fin", NGO_A, "FINANCE_MANAGER", "ACTIVE", 1),
    ];
    const h = makeHarness({ users, ngos, memberships });

    const ownerRes = await request(h.app)
      .post(`/api/v1/test/ngos/${NGO_A}/draft`)
      .set("Authorization", `Bearer ${h.tokenFor("u-owner")}`);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body).toMatchObject({
      ngoProfileId: NGO_A,
      scopeNgoId: NGO_A,
      verificationStatus: "VERIFIED",
      membershipId: "m-o",
      tenantRole: "NGO_OWNER",
      membershipVersion: 3,
      hasCampaignCreate: true,
      hasExpenseVoid: true,
      isFrozen: true,
      permsFrozen: true,
    });

    const finRes = await request(h.app)
      .post(`/api/v1/test/ngos/${NGO_A}/draft`)
      .set("Authorization", `Bearer ${h.tokenFor("u-fin")}`);
    expect(finRes.status).toBe(200);
    expect(finRes.body).toMatchObject({
      tenantRole: "FINANCE_MANAGER",
      hasCampaignCreate: false,
      hasExpenseVoid: true,
    });

    // Runtime immutability check on permission set
    const permSet = createImmutablePermissionSet([PERMISSIONS.NGO_READ_TENANT]);
    expect(permSet.has(PERMISSIONS.NGO_READ_TENANT)).toBe(true);
    expect(permSet.size).toBe(1);
    expect(() => (permSet as Set<string>).add("campaign:create")).toThrow(TypeError);
    expect(() => (permSet as Set<string>).delete(PERMISSIONS.NGO_READ_TENANT)).toThrow(TypeError);
    expect(() => (permSet as Set<string>).clear()).toThrow(TypeError);
  });

  it("denies global NGO_ADMIN, PLATFORM_ADMIN, and MODERATOR without membership (404)", async () => {
    const users = new Map([
      ["u-ngo-global", makeUser("u-ngo-global", "NGO_ADMIN")],
      ["u-pa", makeUser("u-pa", "PLATFORM_ADMIN")],
      ["u-mod", makeUser("u-mod", "MODERATOR")],
    ]);
    const ngos = new Map([[NGO_A, makeNgo(NGO_A, "VERIFIED")]]);
    const h = makeHarness({ users, ngos, memberships: [] });

    for (const uid of ["u-ngo-global", "u-pa", "u-mod"]) {
      const res = await request(h.app)
        .post(`/api/v1/test/ngos/${NGO_A}/draft`)
        .set("Authorization", `Bearer ${h.tokenFor(uid)}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("NOT_FOUND");
    }
  });

  it("supports multi-NGO memberships independently and ignores all spoofed headers/body/query", async () => {
    const users = new Map([["u-multi", makeUser("u-multi", "DONOR")]]);
    const ngos = new Map([
      [NGO_A, makeNgo(NGO_A, "VERIFIED")],
      [NGO_B, makeNgo(NGO_B, "PENDING")],
    ]);
    const memberships = [
      makeMembership("m-a", "u-multi", NGO_A, "NGO_OWNER", "ACTIVE"),
      makeMembership("m-b", "u-multi", NGO_B, "FINANCE_MANAGER", "ACTIVE"),
    ];
    const h = makeHarness({ users, ngos, memberships });
    const tok = h.tokenFor("u-multi");

    // Spoofing NGO_A owner context while calling NGO_B fails to escalate
    const resB = await request(h.app)
      .post(`/api/v1/test/ngos/${NGO_B}/draft?ngoProfileId=${NGO_A}&role=NGO_OWNER`)
      .set("Authorization", `Bearer ${tok}`)
      .set("X-Tenant-Id", NGO_A)
      .set("X-NGO-Role", "NGO_OWNER")
      .set("X-Role", "PLATFORM_ADMIN")
      .set("X-Permissions", "campaign:create")
      .send({ ngoProfileId: NGO_A, tenantRole: "NGO_OWNER", role: "PLATFORM_ADMIN" });

    expect(resB.status).toBe(200);
    expect(resB.body).toMatchObject({
      ngoProfileId: NGO_B,
      tenantRole: "FINANCE_MANAGER",
      verificationStatus: "PENDING",
      hasCampaignCreate: false,
      hasExpenseVoid: true,
    });

    const resA = await request(h.app)
      .post(`/api/v1/test/ngos/${NGO_A}/draft`)
      .set("Authorization", `Bearer ${tok}`);
    expect(resA.status).toBe(200);
    expect(resA.body).toMatchObject({
      ngoProfileId: NGO_A,
      tenantRole: "NGO_OWNER",
      hasCampaignCreate: true,
    });
  });

  it("enforces requireVerifiedNgo selectively across VERIFIED/PENDING/REJECTED/SUSPENDED and missing context", async () => {
    const users = new Map([["u-1", makeUser("u-1", "DONOR")]]);
    const statuses: VerificationStatus[] = [
      "VERIFIED",
      "PENDING",
      "REJECTED",
      "SUSPENDED",
    ];
    const ngoIds = statuses.map(
      (_, idx) => `64b7f8c2e1b0a1234567891${idx}`
    );
    const ngos = new Map(
      statuses.map((st, idx) => [ngoIds[idx], makeNgo(ngoIds[idx], st)])
    );
    const memberships = ngoIds.map((id, idx) =>
      makeMembership(`m-${idx}`, "u-1", id, "NGO_OWNER", "ACTIVE")
    );
    const h = makeHarness({ users, ngos, memberships });
    const tok = h.tokenFor("u-1");

    // Missing TenantContext -> 403 TENANT_CONTEXT_REQUIRED
    const missingCtx = await request(h.app)
      .post("/api/v1/test/missing-context")
      .set("Authorization", `Bearer ${tok}`);
    expect(missingCtx.status).toBe(403);
    expect(missingCtx.body.code).toBe("TENANT_CONTEXT_REQUIRED");

    // PENDING allows draft route (no requireVerifiedNgo)
    expect(
      (
        await request(h.app)
          .post(`/api/v1/test/ngos/${ngoIds[1]}/draft`)
          .set("Authorization", `Bearer ${tok}`)
      ).status
    ).toBe(200);

    // Verified-only route allows ONLY VERIFIED
    expect(
      (
        await request(h.app)
          .post(`/api/v1/test/ngos/${ngoIds[0]}/publish`)
          .set("Authorization", `Bearer ${tok}`)
      ).status
    ).toBe(200);

    for (const idx of [1, 2, 3]) {
      const denied = await request(h.app)
        .post(`/api/v1/test/ngos/${ngoIds[idx]}/publish`)
        .set("Authorization", `Bearer ${tok}`);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe("NGO_NOT_VERIFIED");
    }
  });

  it("supports configurable paramName, forwards DB errors safely, and validates toTenantScope()", async () => {
    const users = new Map([["u-1", makeUser("u-1", "DONOR")]]);
    const ngos = new Map([[NGO_A, makeNgo(NGO_A, "VERIFIED")]]);
    const memberships = [
      makeMembership("m-1", "u-1", NGO_A, "NGO_ADMIN", "ACTIVE"),
    ];

    const custom = makeHarness({
      users,
      ngos,
      memberships,
      customParamName: "organizationId",
    });
    const customRes = await request(custom.app)
      .get(`/api/v1/test/custom/${NGO_A}/info`)
      .set("Authorization", `Bearer ${custom.tokenFor("u-1")}`);
    expect(customRes.status).toBe(200);
    expect(customRes.body.ngoProfileId).toBe(NGO_A);

    const dbErr = makeHarness({ users, ngos, memberships, forceDbError: true });
    const errRes = await request(dbErr.app)
      .post(`/api/v1/test/ngos/${NGO_A}/draft`)
      .set("Authorization", `Bearer ${dbErr.tokenFor("u-1")}`);
    expect(errRes.status).toBe(500);
    expect(errRes.body.code).toBe("INTERNAL_SERVER_ERROR");

    // toTenantScope() checks
    const valid = toTenantScope({ ngoProfileId: NGO_A });
    expect(valid.ngoProfileId.toHexString()).toBe(NGO_A);
    expect(Object.isFrozen(valid)).toBe(true);
    expect(() => toTenantScope(undefined)).toThrow(/Verified NGO tenant context/);
    expect(() => toTenantScope({ ngoProfileId: "bad-id" })).toThrow(
      /Verified NGO tenant context/
    );
  });
});
