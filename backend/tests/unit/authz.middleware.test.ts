import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import type { UserRole } from "../../src/constants/enums";
import { PERMISSIONS } from "../../src/constants/permissions";
import { createAuthenticateMiddleware } from "../../src/middleware/authenticate";
import {
  requireAllPermissions,
  requireAnyPermission,
  requirePermission,
} from "../../src/middleware/requirePermission";
import { requireSystemRole } from "../../src/middleware/requireSystemRole";
import { resolveNgoRolePermissions } from "../../src/services/authorization.service";
import type { StoredAuthUser } from "../../src/services/auth.service";
import { signAccessToken } from "../../src/services/token.service";

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "authz_middleware_test_secret_at_least_32_chars",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-web",
  refreshTokenTtlMs: 7 * 86_400_000,
  COOKIE_NAME: "socialsync_refresh",
  CSRF_COOKIE_NAME: "socialsync_csrf",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
};

function makeHarness(users: Map<string, StoredAuthUser>) {
  const authenticate = createAuthenticateMiddleware(testEnv, {
    async findByIdForAuth(id: string) {
      return users.get(id) ?? null;
    },
  });

  const app = createApp({
    env: testEnv,
    getDbState: () => "CONNECTED",
    mountTestRoutes: (expressApp) => {
      expressApp.get(
        "/api/v1/test/public-campaigns",
        requirePermission(PERMISSIONS.CAMPAIGN_READ_PUBLIC, "PUBLIC"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      expressApp.get(
        "/api/v1/test/platform-audit",
        authenticate,
        requireSystemRole("MODERATOR", "PLATFORM_ADMIN"),
        requirePermission(PERMISSIONS.AUDIT_READ_PLATFORM, "PLATFORM"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      expressApp.post(
        "/api/v1/test/platform-roles",
        authenticate,
        requirePermission(PERMISSIONS.USER_ASSIGN_PLATFORM_ROLE, "PLATFORM"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      expressApp.post(
        "/api/v1/test/ngo/campaigns",
        authenticate,
        requirePermission(PERMISSIONS.CAMPAIGN_CREATE, "NGO"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      // Test-only route simulating a trusted server middleware (4.4B/4.4C)
      // attaching req.tenantContext with CAMPAIGN_MANAGER role.
      expressApp.post(
        "/api/v1/test/ngo/with-server-context/campaign",
        authenticate,
        (req, _res, next) => {
          req.tenantContext = {
            ngoProfileId: "64b7f8c2e1b0a12345678901",
            verificationStatus: "VERIFIED",
            membershipId: "64b7f8c2e1b0a12345678999",
            tenantRole: "CAMPAIGN_MANAGER",
            membershipVersion: 1,
            permissions: resolveNgoRolePermissions("CAMPAIGN_MANAGER"),
          };
          next();
        },
        requirePermission(PERMISSIONS.CAMPAIGN_CREATE, "NGO"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      expressApp.post(
        "/api/v1/test/ngo/with-server-context/expense-void",
        authenticate,
        (req, _res, next) => {
          req.tenantContext = {
            ngoProfileId: "64b7f8c2e1b0a12345678901",
            verificationStatus: "VERIFIED",
            membershipId: "64b7f8c2e1b0a12345678999",
            tenantRole: "CAMPAIGN_MANAGER",
            membershipVersion: 1,
            permissions: resolveNgoRolePermissions("CAMPAIGN_MANAGER"),
          };
          next();
        },
        requirePermission(PERMISSIONS.EXPENSE_VOID, "NGO"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      expressApp.post(
        "/api/v1/test/donor-only",
        authenticate,
        requireAllPermissions([PERMISSIONS.DONATION_CREATE], "SELF"),
        (_req, res) => {
          res.json({ ok: true });
        }
      );

      expressApp.get(
        "/api/v1/test/any-platform",
        authenticate,
        requireAnyPermission(
          [
            PERMISSIONS.USER_ASSIGN_PLATFORM_ROLE,
            PERMISSIONS.AUDIT_READ_PLATFORM,
          ],
          "PLATFORM"
        ),
        (_req, res) => {
          res.json({ ok: true });
        }
      );
    },
  });

  const issueToken = (id: string) =>
    signAccessToken(
      { userId: id, tokenVersion: users.get(id)!.tokenVersion },
      testEnv
    ).token;

  return { app, issueToken };
}

function seedUsers(): Map<string, StoredAuthUser> {
  const entries: Array<[string, UserRole]> = [
    ["u-platform", "PLATFORM_ADMIN"],
    ["u-mod", "MODERATOR"],
    ["u-ngo-global", "NGO_ADMIN"],
    ["u-donor", "DONOR"],
    ["u-vol", "VOLUNTEER"],
  ];

  const map = new Map<string, StoredAuthUser>();
  for (const [id, role] of entries) {
    map.set(id, {
      _id: { toString: () => id },
      fullName: id,
      email: `${id}@example.org`,
      passwordHash: "hashed",
      role,
      accountStatus: "ACTIVE",
      emailVerified: true,
      tokenVersion: 0,
      isDeleted: false,
    });
  }
  return map;
}

describe("Subphase 4.4A — RBAC Middleware Integration (Supertest)", () => {
  it("allows public catalog route without token and rejects unauthenticated protected routes with 401", async () => {
    const { app } = makeHarness(seedUsers());

    expect((await request(app).get("/api/v1/test/public-campaigns")).status).toBe(
      200
    );
    expect(
      (await request(app).get("/api/v1/test/platform-audit")).status
    ).toBe(401);
    expect(
      (await request(app).post("/api/v1/test/ngo/campaigns")).status
    ).toBe(401);
    expect((await request(app).post("/api/v1/test/donor-only")).status).toBe(401);
  });

  it("enforces PLATFORM_ADMIN and MODERATOR separation with Phase 4.3 JWT auth", async () => {
    const { app, issueToken } = makeHarness(seedUsers());

    const paToken = issueToken("u-platform");
    const modToken = issueToken("u-mod");
    const donorToken = issueToken("u-donor");

    // Both PLATFORM_ADMIN and MODERATOR read platform audit
    expect(
      (
        await request(app)
          .get("/api/v1/test/platform-audit")
          .set("Authorization", `Bearer ${paToken}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get("/api/v1/test/platform-audit")
          .set("Authorization", `Bearer ${modToken}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get("/api/v1/test/platform-audit")
          .set("Authorization", `Bearer ${donorToken}`)
      ).status
    ).toBe(403);

    // Only PLATFORM_ADMIN assigns platform roles
    expect(
      (
        await request(app)
          .post("/api/v1/test/platform-roles")
          .set("Authorization", `Bearer ${paToken}`)
      ).status
    ).toBe(200);
    const modAssign = await request(app)
      .post("/api/v1/test/platform-roles")
      .set("Authorization", `Bearer ${modToken}`);
    expect(modAssign.status).toBe(403);
    expect(modAssign.body.code).toBe("INSUFFICIENT_PERMISSION");

    // requireAnyPermission grants MODERATOR via AUDIT_READ_PLATFORM
    expect(
      (
        await request(app)
          .get("/api/v1/test/any-platform")
          .set("Authorization", `Bearer ${modToken}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get("/api/v1/test/any-platform")
          .set("Authorization", `Bearer ${donorToken}`)
      ).status
    ).toBe(403);
  });

  it("denies NGO scope when server tenantContext is missing and ignores spoofed headers/body/query", async () => {
    const { app, issueToken } = makeHarness(seedUsers());
    const ngoGlobalToken = issueToken("u-ngo-global");
    const donorToken = issueToken("u-donor");

    // Global NGO_ADMIN + spoofed client role/tenant headers/body/query STILL denied
    const spoofedNgo = await request(app)
      .post("/api/v1/test/ngo/campaigns?role=NGO_OWNER&ngoProfileId=64b7f8c2e1b0a12345678901")
      .set("Authorization", `Bearer ${ngoGlobalToken}`)
      .set("X-Role", "PLATFORM_ADMIN")
      .set("X-NGO-Role", "NGO_OWNER")
      .set("X-Tenant-Id", "64b7f8c2e1b0a12345678901")
      .set("X-Permissions", "campaign:create")
      .send({
        role: "NGO_OWNER",
        tenantRole: "NGO_OWNER",
        permissions: ["campaign:create"],
        ngoProfileId: "64b7f8c2e1b0a12345678901",
      });
    expect(spoofedNgo.status).toBe(403);
    expect(spoofedNgo.body.code).toBe("TENANT_CONTEXT_REQUIRED");

    // Donor spoofing PLATFORM_ADMIN headers/body/query denied
    const spoofedPlatform = await request(app)
      .post("/api/v1/test/platform-roles?role=PLATFORM_ADMIN")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("X-Role", "PLATFORM_ADMIN")
      .set("X-Permissions", "user:assign_platform_role")
      .send({ role: "PLATFORM_ADMIN" });
    expect(spoofedPlatform.status).toBe(403);
    expect(spoofedPlatform.body.code).toBe("INSUFFICIENT_PERMISSION");
  });

  it("uses server-attached tenantContext cleanly for allow and deny", async () => {
    const { app, issueToken } = makeHarness(seedUsers());
    const donorToken = issueToken("u-donor");

    expect(
      (
        await request(app)
          .post("/api/v1/test/ngo/with-server-context/campaign")
          .set("Authorization", `Bearer ${donorToken}`)
      ).status
    ).toBe(200);

    const denied = await request(app)
      .post("/api/v1/test/ngo/with-server-context/expense-void")
      .set("Authorization", `Bearer ${donorToken}`);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("INSUFFICIENT_PERMISSION");
  });

  it("immediately reflects live role revocation without re-issuing JWT", async () => {
    const users = seedUsers();
    const { app, issueToken } = makeHarness(users);
    const token = issueToken("u-mod");

    expect(
      (
        await request(app)
          .get("/api/v1/test/platform-audit")
          .set("Authorization", `Bearer ${token}`)
      ).status
    ).toBe(200);

    // Demote live in store — same unexpired JWT loses platform access immediately
    users.get("u-mod")!.role = "DONOR";

    expect(
      (
        await request(app)
          .get("/api/v1/test/platform-audit")
          .set("Authorization", `Bearer ${token}`)
      ).status
    ).toBe(403);
  });
});
