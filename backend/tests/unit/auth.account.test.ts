import crypto from "node:crypto";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { logger } from "../../src/lib/logger";
import type { IRefreshSession } from "../../src/models/User";
import type { RecordAuditInput } from "../../src/services/audit.service";
import type {
  AuthUserRepository,
  StoredAuthUser,
} from "../../src/services/auth.service";
import { getEffectiveCsrfCookieName } from "../../src/services/csrf.service";
import { hashPassword, verifyPassword } from "../../src/services/password.service";
import { getEffectiveRefreshCookieName } from "../../src/services/token.service";

const TEST_ENV = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 1000,
  JWT_ACCESS_SECRET: "stage2-auth-unit-jwt-secret-at-least-32-chars-long!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-web",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "ss_refresh",
  CSRF_COOKIE_NAME: "ss_csrf",
  CSRF_SECRET: "stage2-auth-unit-csrf-secret-at-least-32-chars-long",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
  passwordResetTtlMs: 3_600_000,
  emailVerificationTtlMs: 86_400_000,
  AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
  AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
};

function createTestAuthRepo(): AuthUserRepository & {
  records: Map<string, StoredAuthUser>;
} {
  const records = new Map<string, StoredAuthUser>();
  const clone = (u: StoredAuthUser): StoredAuthUser => ({
    ...u,
    location: u.location ? { ...u.location } : undefined,
    refreshSessions: (u.refreshSessions ?? []).map((s) => ({
      ...s,
      previousTokenHashes: [...(s.previousTokenHashes ?? [])],
    })),
  });

  return {
    records,
    async findByEmailForAuth(email) {
      for (const u of records.values()) {
        if (u.email === email && !u.isDeleted) return clone(u);
      }
      return null;
    },
    async findByIdForAuth(id) {
      const u = records.get(id);
      return u && !u.isDeleted ? clone(u) : null;
    },
    async findByIdWithPasswordForAuth(id) {
      const u = records.get(id);
      return u && !u.isDeleted ? clone(u) : null;
    },
    async findByRefreshTokenHash(tokenHash) {
      for (const u of records.values()) {
        if (
          !u.isDeleted &&
          (u.refreshSessions ?? []).some(
            (s) =>
              s.tokenHash === tokenHash ||
              s.previousTokenHashes.includes(tokenHash)
          )
        ) {
          return clone(u);
        }
      }
      return null;
    },
    async findByPasswordResetTokenHash(tokenHash) {
      for (const u of records.values()) {
        if (!u.isDeleted && u.passwordResetTokenHash === tokenHash) return clone(u);
      }
      return null;
    },
    async findByEmailVerificationTokenHash(tokenHash) {
      for (const u of records.values()) {
        if (!u.isDeleted && u.emailVerificationTokenHash === tokenHash) return clone(u);
      }
      return null;
    },
    async createUser(data) {
      const id = crypto.randomBytes(12).toString("hex");
      const user: StoredAuthUser = {
        _id: { toString: () => id },
        fullName: data.fullName,
        email: data.email,
        passwordHash: data.passwordHash,
        phone: data.phone,
        role: "DONOR",
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      records.set(id, user);
      return clone(user);
    },
    async addLoginSession(userId, session: IRefreshSession, now) {
      const u = records.get(userId);
      if (!u) return;
      u.refreshSessions = [
        ...(u.refreshSessions ?? []).filter((s) => s.expiresAt > now && !s.revokedAt),
        { ...session, previousTokenHashes: [] },
      ];
      u.lastLoginAt = now;
    },
    async rotateRefreshSessionAtomically() {
      return null;
    },
    async revokeSessionFamily() {},
    async revokeSessionByTokenHash() {},
    async revokeAllSessionsAndBumpTokenVersion(userId) {
      const u = records.get(userId);
      if (!u) return;
      u.refreshSessions = [];
      u.tokenVersion += 1;
    },
    async setPasswordResetToken() {},
    async completePasswordResetAtomically() {
      return null;
    },
    async setEmailVerificationToken() {},
    async completeEmailVerificationAtomically() {
      return null;
    },
    async updateProfile(userId, update) {
      const u = records.get(userId);
      if (!u || u.isDeleted) return null;
      if (typeof update.set.fullName === "string") u.fullName = update.set.fullName;
      if (typeof update.set.phone === "string") u.phone = update.set.phone;
      if ("phone" in update.unset) u.phone = undefined;
      if (typeof update.set.avatarUrl === "string") u.avatarUrl = update.set.avatarUrl;
      if ("avatarUrl" in update.unset) u.avatarUrl = undefined;
      u.location = { ...(u.location ?? {}) };
      for (const key of ["city", "state", "country"] as const) {
        const path = `location.${key}`;
        if (typeof update.set[path] === "string") {
          u.location[key] = update.set[path] as string;
        }
        if (path in update.unset) delete u.location[key];
      }
      return clone(u);
    },
    async changePasswordAtomically(userId, expectedPasswordHash, newPasswordHash) {
      const u = records.get(userId);
      if (!u || u.isDeleted || u.passwordHash !== expectedPasswordHash) return null;
      u.passwordHash = newPasswordHash;
      u.refreshSessions = [];
      u.passwordResetTokenHash = undefined;
      u.passwordResetExpiresAt = undefined;
      u.tokenVersion += 1;
      return clone(u);
    },
  };
}

async function setupHarness() {
  const repo = createTestAuthRepo();
  const auditEvents: RecordAuditInput[] = [];
  const auditLogger = vi.fn(async (input: RecordAuditInput) => {
    auditEvents.push(input);
  });
  const app = createApp({
    env: TEST_ENV,
    authDeps: { repo, auditLogger },
  });

  const userId = crypto.randomBytes(12).toString("hex");
  const initialPassword = "OldStrongPassword1!";
  const passwordHash = await hashPassword(initialPassword, TEST_ENV.BCRYPT_ROUNDS);
  repo.records.set(userId, {
    _id: { toString: () => userId },
    fullName: "Asha Rao",
    email: "asha@example.org",
    passwordHash,
    phone: "+91 9876543210",
    role: "DONOR",
    accountStatus: "ACTIVE",
    emailVerified: true,
    location: { city: "Pune", state: "MH", country: "India" },
    tokenVersion: 1,
    refreshSessions: [],
    passwordResetTokenHash: "stale-reset-hash",
    passwordResetExpiresAt: new Date(Date.now() + 3_600_000),
    isDeleted: false,
    createdAt: new Date(),
  });

  const loginRes = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: "asha@example.org", password: initialPassword });
  expect(loginRes.status).toBe(200);
  const accessToken = loginRes.body.data.accessToken as string;
  const cookies = loginRes.headers["set-cookie"] as unknown as string[];

  return { app, repo, auditEvents, auditLogger, userId, initialPassword, accessToken, cookies };
}

describe("Stage 2 — Module 1: PATCH /auth/me & POST /auth/change-password (unit)", () => {
  it("rejects unauthenticated profile update and password change", async () => {
    const { app } = await setupHarness();
    const patchRes = await request(app).patch("/api/v1/auth/me").send({ fullName: "Hacker" });
    expect(patchRes.status).toBe(401);

    const pwRes = await request(app)
      .post("/api/v1/auth/change-password")
      .send({ currentPassword: "x", newPassword: "NewStrongPassword1!" });
    expect(pwRes.status).toBe(401);
  });

  it("updates allow-listed profile fields, supports clearing optional fields, and emits safe audit log", async () => {
    const { app, accessToken, auditEvents } = await setupHarness();

    const res = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        fullName: "Asha Kulkarni",
        phone: "+91 9000000001",
        avatarUrl: "https://cdn.example.org/avatars/asha.png",
        location: { city: "Mumbai", state: "Maharashtra", country: "India" },
      });

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({
      fullName: "Asha Kulkarni",
      email: "asha@example.org",
      phone: "+91 9000000001",
      avatarUrl: "https://cdn.example.org/avatars/asha.png",
      role: "DONOR",
      location: { city: "Mumbai", state: "Maharashtra", country: "India" },
    });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.user.refreshSessions).toBeUndefined();

    // Accepts safe relative /uploads/ path and clearing phone via null
    const clearRes = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ phone: null, avatarUrl: "/uploads/avatars/asha.jpg" });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.user.phone).toBeUndefined();
    expect(clearRes.body.data.user.avatarUrl).toBe("/uploads/avatars/asha.jpg");

    expect(auditEvents[0]?.action).toBe("USER_PROFILE_UPDATED");
    expect(JSON.stringify(auditEvents[0]?.metadata)).not.toContain("+91 9000000001");
  });

  it("rejects invalid profile fields and attempts to modify protected fields", async () => {
    const { app, accessToken, repo, userId } = await setupHarness();

    const badFields = [
      { fullName: "A" },
      { avatarUrl: "javascript:alert(1)" },
      { avatarUrl: "//evil.example/a.png" },
      { avatarUrl: "/uploads/../etc/passwd" },
      {},
    ];
    for (const payload of badFields) {
      const res = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${accessToken}`)
        .send(payload);
      expect(res.status).toBe(400);
    }

    const protectedFields = [
      { email: "evil@example.org" },
      { role: "PLATFORM_ADMIN" },
      { accountStatus: "SUSPENDED" },
      { emailVerified: false },
      { passwordHash: "fake" },
      { tokenVersion: 99 },
      { refreshSessions: [] },
      { isDeleted: true },
      { unknownExtraField: "nope" },
    ];
    for (const payload of protectedFields) {
      const res = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${accessToken}`)
        .send(payload);
      expect(res.status).toBe(400);
    }

    const stored = repo.records.get(userId)!;
    expect(stored.role).toBe("DONOR");
    expect(stored.email).toBe("asha@example.org");
    expect(stored.isDeleted).toBe(false);
  });

  it("changes password, hashes securely, revokes refresh sessions, bumps tokenVersion, clears cookies, audits, and invalidates old tokens", async () => {
    const { app, repo, auditEvents, userId, initialPassword, accessToken, cookies } =
      await setupHarness();
    const newPassword = "NewStrongPassword2@";
    const beforeHash = repo.records.get(userId)!.passwordHash;
    const beforeVersion = repo.records.get(userId)!.tokenVersion;

    expect(repo.records.get(userId)!.refreshSessions).toHaveLength(1);

    const res = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ currentPassword: initialPassword, newPassword });

    expect(res.status).toBe(200);
    const rawBody = JSON.stringify(res.body);
    expect(rawBody).not.toContain(initialPassword);
    expect(rawBody).not.toContain(newPassword);
    expect(rawBody).not.toContain("$2b$");

    // Cookies cleared
    const setCookies = res.headers["set-cookie"] as unknown as string[];
    expect(setCookies.some((c) => c.startsWith(`${getEffectiveRefreshCookieName(TEST_ENV)}=;`))).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${getEffectiveCsrfCookieName(TEST_ENV)}=;`))).toBe(true);

    // Stored hash updated, sessions cleared, tokenVersion bumped, reset token cleared
    const stored = repo.records.get(userId)!;
    expect(stored.passwordHash).not.toBe(beforeHash);
    expect(stored.passwordHash).not.toBe(newPassword);
    expect(await verifyPassword(newPassword, stored.passwordHash)).toBe(true);
    expect(stored.refreshSessions).toHaveLength(0);
    expect(stored.tokenVersion).toBe(beforeVersion + 1);
    expect(stored.passwordResetTokenHash).toBeUndefined();

    // Audit event recorded without password/hash
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe("USER_PASSWORD_CHANGED");
    const rawAudit = JSON.stringify(auditEvents[0]);
    expect(rawAudit).not.toContain(initialPassword);
    expect(rawAudit).not.toContain(newPassword);
    expect(rawAudit).not.toContain(stored.passwordHash);

    // Old access token immediately invalid (tokenVersion mismatch)
    const oldMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`);
    expect(oldMe.status).toBe(401);

    // Old refresh cookie cannot refresh (403 from session-bound CSRF after session revocation, or 401)
    const csrfCookie = cookies.find((c) => c.startsWith(`${getEffectiveCsrfCookieName(TEST_ENV)}=`))!;
    const csrfValue = csrfCookie.split(";")[0].split("=")[1];
    const oldRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookies.map((c) => c.split(";")[0]))
      .set("X-CSRF-Token", decodeURIComponent(csrfValue));
    expect([401, 403]).toContain(oldRefresh.status);

    // Old password login fails; new password login succeeds
    const badLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "asha@example.org", password: initialPassword });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "asha@example.org", password: newPassword });
    expect(goodLogin.status).toBe(200);
  });

  it("rejects wrong current password, weak password, >72-byte password, and same password without mutating auth state", async () => {
    const { app, repo, auditEvents, userId, initialPassword, accessToken } =
      await setupHarness();
    const beforeHash = repo.records.get(userId)!.passwordHash;
    const beforeVersion = repo.records.get(userId)!.tokenVersion;

    const wrongRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ currentPassword: "WrongPassword1!", newPassword: "BrandNewPassword1!" });
    expect(wrongRes.status).toBe(400);

    const weakRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ currentPassword: initialPassword, newPassword: "short" });
    expect(weakRes.status).toBe(400);

    const over72Res = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ currentPassword: initialPassword, newPassword: "🔐".repeat(20) });
    expect(over72Res.status).toBe(400);

    const sameRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ currentPassword: initialPassword, newPassword: initialPassword });
    expect(sameRes.status).toBe(400);

    const stored = repo.records.get(userId)!;
    expect(stored.passwordHash).toBe(beforeHash);
    expect(stored.tokenVersion).toBe(beforeVersion);
    expect(stored.refreshSessions).toHaveLength(1);
    expect(auditEvents).toHaveLength(0);
  });

  it("clears avatarUrl and location.city while preserving omitted sibling and profile fields", async () => {
    const { app, accessToken } = await setupHarness();

    // First set an avatarUrl so clearing it with "" is verified.
    const setRes = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ avatarUrl: "https://cdn.example.org/me.png" });
    expect(setRes.status).toBe(200);
    expect(setRes.body.data.user.avatarUrl).toBe("https://cdn.example.org/me.png");

    // Partial nested location update preserves state, country, fullName, phone, avatarUrl.
    const partialRes = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ location: { city: "Nagpur" } });
    expect(partialRes.status).toBe(200);
    expect(partialRes.body.data.user).toMatchObject({
      fullName: "Asha Rao",
      phone: "+91 9876543210",
      avatarUrl: "https://cdn.example.org/me.png",
      location: { city: "Nagpur", state: "MH", country: "India" },
    });

    // Explicitly clear avatarUrl and location.city using "" without affecting state/country.
    const clearRes = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ avatarUrl: "", location: { city: "" } });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.user.avatarUrl).toBeUndefined();
    expect(clearRes.body.data.user.location.city).toBeUndefined();
    expect(clearRes.body.data.user.location.state).toBe("MH");
    expect(clearRes.body.data.user.location.country).toBe("India");
    expect(clearRes.body.data.user.fullName).toBe("Asha Rao");
    expect(clearRes.body.data.user.phone).toBe("+91 9876543210");
  });

  it("still returns 200 and clears cookies when audit logging fails after committed profile or password updates, logging no secrets", async () => {
    const repo = createTestAuthRepo();
    const failingAudit = vi.fn().mockRejectedValue(new Error("Audit store unavailable"));
    const errorLogSpy = vi.spyOn(logger, "error").mockImplementation(() => {});

    const app = createApp({
      env: TEST_ENV,
      authDeps: { repo, auditLogger: failingAudit },
    });

    const userId = crypto.randomBytes(12).toString("hex");
    const initialPassword = "OldAuditPassword1!";
    const newPassword = "NewAuditPassword2@";
    const initialHash = await hashPassword(initialPassword, TEST_ENV.BCRYPT_ROUNDS);
    repo.records.set(userId, {
      _id: { toString: () => userId },
      fullName: "Asha Rao",
      email: "audit@example.org",
      passwordHash: initialHash,
      phone: "+91 9123456789",
      role: "DONOR",
      accountStatus: "ACTIVE",
      emailVerified: true,
      tokenVersion: 1,
      refreshSessions: [],
      passwordResetTokenHash: "stale-reset-token-hash",
      passwordResetExpiresAt: new Date(Date.now() + 3_600_000),
      isDeleted: false,
      createdAt: new Date(),
    });

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "audit@example.org", password: initialPassword });
    const accessToken = loginRes.body.data.accessToken as string;

    try {
      // 1. Profile update succeeds despite failing audit logger.
      const patchRes = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${accessToken}`)
        .send({ fullName: "Asha Audit-Safe", phone: "+91 9888877777" });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.user.fullName).toBe("Asha Audit-Safe");
      expect(failingAudit).toHaveBeenCalledTimes(1);
      expect(errorLogSpy).toHaveBeenCalledTimes(1);

      // 2. Password change succeeds, updates hash, revokes sessions, bumps tokenVersion,
      //    invalidates reset token, AND clears cookies despite failing audit logger.
      const pwRes = await request(app)
        .post("/api/v1/auth/change-password")
        .set("Authorization", `Bearer ${accessToken}`)
        .send({ currentPassword: initialPassword, newPassword });
      expect(pwRes.status).toBe(200);
      expect(failingAudit).toHaveBeenCalledTimes(2);
      expect(errorLogSpy).toHaveBeenCalledTimes(2);

      const setCookies = pwRes.headers["set-cookie"] as unknown as string[];
      expect(setCookies.some((c) => c.startsWith(`${getEffectiveRefreshCookieName(TEST_ENV)}=;`))).toBe(true);
      expect(setCookies.some((c) => c.startsWith(`${getEffectiveCsrfCookieName(TEST_ENV)}=;`))).toBe(true);

      const stored = repo.records.get(userId)!;
      expect(stored.passwordHash).not.toBe(initialHash);
      expect(await verifyPassword(newPassword, stored.passwordHash)).toBe(true);
      expect(stored.refreshSessions).toHaveLength(0);
      expect(stored.tokenVersion).toBe(2);
      expect(stored.passwordResetTokenHash).toBeUndefined();

      // Structured error logs must never leak passwords, hashes, tokens, or sensitive profile values.
      const loggedText = JSON.stringify(errorLogSpy.mock.calls);
      expect(loggedText).toContain("auth.audit_log_failed");
      expect(loggedText).not.toContain(initialPassword);
      expect(loggedText).not.toContain(newPassword);
      expect(loggedText).not.toContain(stored.passwordHash);
      expect(loggedText).not.toContain(initialHash);
      expect(loggedText).not.toContain("stale-reset-token-hash");
      expect(loggedText).not.toContain("+91 9888877777");
    } finally {
      errorLogSpy.mockRestore();
    }
  });

  it("handles concurrent password changes via CAS so at most one succeeds and the loser receives 409", async () => {
    const { app, repo, userId, initialPassword, accessToken } = await setupHarness();
    const beforeVersion = repo.records.get(userId)!.tokenVersion;
    const candidateA = "ConcurrentPassA1@";
    const candidateB = "ConcurrentPassB2@";

    const [resA, resB] = await Promise.all([
      request(app)
        .post("/api/v1/auth/change-password")
        .set("Authorization", `Bearer ${accessToken}`)
        .send({ currentPassword: initialPassword, newPassword: candidateA }),
      request(app)
        .post("/api/v1/auth/change-password")
        .set("Authorization", `Bearer ${accessToken}`)
        .send({ currentPassword: initialPassword, newPassword: candidateB }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const stored = repo.records.get(userId)!;
    expect(stored.tokenVersion).toBe(beforeVersion + 1);
    expect(stored.refreshSessions).toHaveLength(0);

    const loginA = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "asha@example.org", password: candidateA });
    const loginB = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "asha@example.org", password: candidateB });
    expect([loginA.status, loginB.status].sort((a, b) => a - b)).toEqual([200, 401]);
  });
});
