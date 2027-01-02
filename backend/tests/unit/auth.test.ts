import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import type { IRefreshSession } from "../../src/models/User";
import {
  MAX_ACTIVE_SESSIONS,
  MAX_PREVIOUS_TOKEN_HASHES,
  type AuthUserRepository,
  type StoredAuthUser,
} from "../../src/services/auth.service";
import {
  evaluateCsrfOriginPolicy,
  generateCsrfToken,
  getEffectiveCsrfCookieName,
  verifySessionBoundCsrfToken,
} from "../../src/services/csrf.service";
import type { EmailService } from "../../src/services/email.service";
import {
  hashPassword,
  verifyPassword,
} from "../../src/services/password.service";
import {
  getEffectiveRefreshCookieName,
  signAccessToken,
} from "../../src/services/token.service";

function createInMemoryAuthRepo(): AuthUserRepository & {
  records: Map<string, StoredAuthUser>;
} {
  const records = new Map<string, StoredAuthUser>();

  const clone = (u: StoredAuthUser): StoredAuthUser => ({
    ...u,
    refreshSessions: (u.refreshSessions ?? []).map((s) => ({
      ...s,
      previousTokenHashes: [...(s.previousTokenHashes ?? [])],
    })),
  });

  const repo: AuthUserRepository & { records: Map<string, StoredAuthUser> } = {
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
        if (!u.isDeleted && u.passwordResetTokenHash === tokenHash) {
          return clone(u);
        }
      }
      return null;
    },
    async findByEmailVerificationTokenHash(tokenHash) {
      for (const u of records.values()) {
        if (!u.isDeleted && u.emailVerificationTokenHash === tokenHash) {
          return clone(u);
        }
      }
      return null;
    },
    async createUser(data) {
      for (const u of records.values()) {
        if (u.email === data.email) {
          const dup = new Error("duplicate") as Error & { code: number };
          dup.code = 11000;
          throw dup;
        }
      }
      const id = crypto.randomBytes(12).toString("hex");
      const user: StoredAuthUser = {
        _id: { toString: () => id },
        fullName: data.fullName,
        email: data.email,
        passwordHash: data.passwordHash,
        phone: data.phone,
        role: "DONOR",
        accountStatus: "ACTIVE",
        emailVerified: false,
        emailVerificationTokenHash: data.emailVerificationTokenHash,
        emailVerificationExpiresAt: data.emailVerificationExpiresAt,
        tokenVersion: 0,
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
      const active = (u.refreshSessions ?? []).filter(
        (s) => s.expiresAt > now && !s.revokedAt
      );
      active.push({
        ...session,
        previousTokenHashes: [...(session.previousTokenHashes ?? [])],
      });
      u.refreshSessions = active.slice(-MAX_ACTIVE_SESSIONS);
      u.lastLoginAt = now;
    },
    async rotateRefreshSessionAtomically(
      oldTokenHash,
      newTokenHash,
      newExpiresAt,
      now
    ) {
      // JS single-threaded execution models MongoDB atomic findOneAndUpdate.
      for (const u of records.values()) {
        if (u.isDeleted || u.accountStatus !== "ACTIVE") continue;
        const target = (u.refreshSessions ?? []).find(
          (s) =>
            s.tokenHash === oldTokenHash &&
            s.expiresAt > now &&
            !s.revokedAt
        );
        if (target) {
          target.previousTokenHashes = [
            ...target.previousTokenHashes,
            oldTokenHash,
          ].slice(-MAX_PREVIOUS_TOKEN_HASHES);
          target.tokenHash = newTokenHash;
          target.expiresAt = newExpiresAt;
          target.lastRotatedAt = now;
          return clone(u);
        }
      }
      return null;
    },
    async revokeSessionFamily(userId, familyId, now) {
      const u = records.get(userId);
      if (!u) return;
      let revokedAny = false;
      for (const s of u.refreshSessions ?? []) {
        if (s.familyId === familyId && !s.revokedAt) {
          s.revokedAt = now;
          revokedAny = true;
        }
      }
      if (revokedAny) {
        u.tokenVersion += 1;
      }
    },
    async revokeSessionByTokenHash(userId, tokenHash) {
      const u = records.get(userId);
      if (!u) return;
      u.refreshSessions = (u.refreshSessions ?? []).filter(
        (s) => s.tokenHash !== tokenHash
      );
    },
    async revokeAllSessionsAndBumpTokenVersion(userId) {
      const u = records.get(userId);
      if (!u) return;
      u.refreshSessions = [];
      u.tokenVersion += 1;
    },
    async setPasswordResetToken(userId, tokenHash, expiresAt) {
      const u = records.get(userId);
      if (!u) return;
      u.passwordResetTokenHash = tokenHash;
      u.passwordResetExpiresAt = expiresAt;
    },
    async completePasswordResetAtomically(tokenHash, newPasswordHash, now) {
      for (const u of records.values()) {
        if (
          !u.isDeleted &&
          u.passwordResetTokenHash === tokenHash &&
          u.passwordResetExpiresAt &&
          u.passwordResetExpiresAt > now
        ) {
          u.passwordHash = newPasswordHash;
          u.refreshSessions = [];
          u.passwordResetTokenHash = undefined;
          u.passwordResetExpiresAt = undefined;
          u.tokenVersion += 1;
          return clone(u);
        }
      }
      return null;
    },
    async setEmailVerificationToken(userId, tokenHash, expiresAt) {
      const u = records.get(userId);
      if (!u) return;
      u.emailVerificationTokenHash = tokenHash;
      u.emailVerificationExpiresAt = expiresAt;
    },
    async completeEmailVerificationAtomically(tokenHash, now) {
      for (const u of records.values()) {
        if (
          !u.isDeleted &&
          !u.emailVerified &&
          u.emailVerificationTokenHash === tokenHash &&
          u.emailVerificationExpiresAt &&
          u.emailVerificationExpiresAt > now
        ) {
          u.emailVerified = true;
          u.emailVerificationTokenHash = undefined;
          u.emailVerificationExpiresAt = undefined;
          return clone(u);
        }
      }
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
  return repo;
}

function makeTestHarness(overrides?: {
  authMax?: number;
  requireVerified?: boolean;
  clock?: () => Date;
  cookieSecure?: boolean;
  cookieDomain?: string;
  csrfSecret?: string;
  corsAllowedOrigins?: string[];
}) {
  const repo = createInMemoryAuthRepo();
  const capturedVerifyTokens: string[] = [];
  const capturedResetTokens: string[] = [];

  const emailService: EmailService = {
    async sendVerificationEmail({ rawToken }) {
      capturedVerifyTokens.push(rawToken);
      return { delivered: true, provider: "test-memory" };
    },
    async sendPasswordResetEmail({ rawToken }) {
      capturedResetTokens.push(rawToken);
      return { delivered: true, provider: "test-memory" };
    },
  };

  const env = {
    NODE_ENV: "test" as const,
    corsAllowedOrigins: overrides?.corsAllowedOrigins ?? [
      "http://localhost:3000",
    ],
    LOG_LEVEL: "silent" as const,
    RATE_LIMIT_WINDOW_MS: 60_000,
    RATE_LIMIT_MAX_REQUESTS: 500,
    AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
    AUTH_RATE_LIMIT_MAX_REQUESTS: overrides?.authMax ?? 100,
    JWT_ACCESS_SECRET: "unit_test_secret_at_least_32_characters_long_abc",
    CSRF_SECRET: overrides?.csrfSecret,
    JWT_ACCESS_EXPIRES_IN: "15m",
    JWT_ISSUER: "socialsync-api",
    JWT_AUDIENCE: "socialsync-web",
    REFRESH_TOKEN_EXPIRES_IN: "7d",
    refreshTokenTtlMs: 7 * 86_400_000,
    BCRYPT_ROUNDS: 10, // lower ONLY inside unit tests for speed
    COOKIE_NAME: "socialsync_refresh",
    CSRF_COOKIE_NAME: "socialsync_csrf",
    COOKIE_SECURE: overrides?.cookieSecure ?? false,
    COOKIE_SAME_SITE: "lax" as const,
    COOKIE_DOMAIN: overrides?.cookieDomain,
    REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: overrides?.requireVerified ?? true,
    passwordResetTtlMs: 20 * 60_000,
    emailVerificationTtlMs: 24 * 3_600_000,
    EMAIL_PROVIDER: "disabled" as const,
  };

  const capturedConsents: Array<{
    userId: string;
    consentedAt: Date;
    policyVersion: string;
  }> = [];

  const app = createApp({
    env,
    getDbState: () => "CONNECTED",
    authDeps: {
      repo,
      emailService,
      now: overrides?.clock,
      recordRegistrationConsent: async (entry) => {
        capturedConsents.push(entry);
      },
    },
  });

  return {
    app,
    env,
    repo,
    capturedVerifyTokens,
    capturedResetTokens,
    capturedConsents,
  };
}

function extractCookies(setCookieHeader: string[] | string | undefined) {
  const arr = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const map: Record<string, string> = {};
  for (const c of arr) {
    const [pair] = c.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1));
    }
  }
  return { raw: arr, map };
}

async function registerVerifyAndLogin(
  harness: ReturnType<typeof makeTestHarness>,
  email = "asha@example.org",
  password = "SafePassword123"
) {
  const reg = await request(harness.app)
    .post("/api/v1/auth/register")
    .send({ fullName: "Asha Nair", email, password, acceptTerms: true });
  expect(reg.status).toBe(201);

  const verifyToken = harness.capturedVerifyTokens.at(-1)!;
  const ver = await request(harness.app)
    .post("/api/v1/auth/verify-email")
    .send({ token: verifyToken });
  expect(ver.status).toBe(200);

  const login = await request(harness.app)
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:3000")
    .send({ email, password });
  expect(login.status).toBe(200);

  const cookies = extractCookies(login.headers["set-cookie"]);
  return {
    user: login.body.data.user,
    accessToken: login.body.data.accessToken as string,
    csrfToken: login.body.data.csrfToken as string,
    refreshCookieRaw: cookies.raw.find((c) =>
      c.startsWith("socialsync_refresh=")
    )!,
    refreshToken: cookies.map.socialsync_refresh,
    csrfCookie: cookies.map.socialsync_csrf,
    cookieHeader: `socialsync_refresh=${encodeURIComponent(cookies.map.socialsync_refresh)}; socialsync_csrf=${encodeURIComponent(cookies.map.socialsync_csrf)}`,
  };
}

describe("Phase 4.3 — Registration & Password Security", () => {
  it("registers safely with hashed password, default DONOR role, and unverified email", async () => {
    const h = makeTestHarness();
    const res = await request(h.app).post("/api/v1/auth/register").send({
      fullName: "Ravi Kumar",
      email: "  RAVI@Example.ORG ",
      password: "MySecurePassword1",
      acceptTerms: true,
    });

    expect(res.status).toBe(201);
    expect(h.capturedConsents).toHaveLength(1);
    expect(h.capturedConsents[0].userId).toBe(res.body.data.user.id);
    expect(h.capturedConsents[0].policyVersion).toBe("1.0");
    expect(res.body.data.user.email).toBe("ravi@example.org");
    expect(res.body.data.user.role).toBe("DONOR");
    expect(res.body.data.user.emailVerified).toBe(false);
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("MySecurePassword1");

    const stored = await h.repo.findByEmailForAuth("ravi@example.org");
    expect(stored?.passwordHash).not.toBe("MySecurePassword1");
    expect(await verifyPassword("MySecurePassword1", stored!.passwordHash)).toBe(
      true
    );
    expect(await verifyPassword("WrongPassword", stored!.passwordHash)).toBe(
      false
    );
  });

  it("rejects duplicate email, invalid email, weak password, >72-byte password, and missing fields", async () => {
    const h = makeTestHarness();
    await request(h.app).post("/api/v1/auth/register").send({
      fullName: "User One",
      email: "dup@example.org",
      password: "ValidPassword1",
      acceptTerms: true,
    });

    expect(
      (
        await request(h.app).post("/api/v1/auth/register").send({
          fullName: "User Two",
          email: "dup@example.org",
          password: "ValidPassword1",
          acceptTerms: true,
        })
      ).status
    ).toBe(409);

    expect(
      (
        await request(h.app).post("/api/v1/auth/register").send({
          fullName: "Bad",
          email: "not-an-email",
          password: "ValidPassword1",
        })
      ).status
    ).toBe(400);

    expect(
      (
        await request(h.app).post("/api/v1/auth/register").send({
          fullName: "Weak",
          email: "weak@example.org",
          password: "short",
        })
      ).status
    ).toBe(400);

    expect(
      (
        await request(h.app).post("/api/v1/auth/register").send({
          fullName: "Too Long",
          email: "long@example.org",
          password: "a".repeat(73),
        })
      ).status
    ).toBe(400);

    expect(
      (await request(h.app).post("/api/v1/auth/register").send({})).status
    ).toBe(400);
  });

  it("rejects client attempts to pass role, emailVerified, passwordHash, or internal fields", async () => {
    const h = makeTestHarness();
    const cases = [
      { role: "MODERATOR" },
      { emailVerified: true },
      { passwordHash: "$2b$10$fake" },
      { refreshSessions: [] },
      { tokenVersion: 99 },
      { accountStatus: "ACTIVE" },
    ];
    for (const extra of cases) {
      const res = await request(h.app)
        .post("/api/v1/auth/register")
        .send({
          fullName: "Attacker",
          email: `atk-${Math.random()}@example.org`,
          password: "ValidPassword1",
          acceptTerms: true,
          ...extra,
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    }
  });
});

describe("Phase 4.3 — Login & Account Policies", () => {
  it("enforces unverified, suspended, invalid credentials identically, and rate limits", async () => {
    const h = makeTestHarness({ authMax: 5 });

    // Register (unverified)
    await request(h.app).post("/api/v1/auth/register").send({
      fullName: "Unverified User",
      email: "unv@example.org",
      password: "SafePassword1",
      acceptTerms: true,
    });

    const unvLogin = await request(h.app)
      .post("/api/v1/auth/login")
      .send({ email: "unv@example.org", password: "SafePassword1" });
    expect(unvLogin.status).toBe(403);
    expect(unvLogin.body.code).toBe("EMAIL_NOT_VERIFIED");

    const unknownUser = await request(h.app)
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.org", password: "SafePassword1" });
    const wrongPass = await request(h.app)
      .post("/api/v1/auth/login")
      .send({ email: "unv@example.org", password: "WrongPassword1" });

    // Same generic response — prevents enumeration
    expect(unknownUser.status).toBe(401);
    expect(wrongPass.status).toBe(401);
    expect(unknownUser.body.message).toBe(wrongPass.body.message);
    expect(unknownUser.body.code).toBe(wrongPass.body.code);

    // Suspended account check
    const rec = await h.repo.findByEmailForAuth("unv@example.org");
    h.repo.records.get(rec!._id.toString())!.accountStatus = "SUSPENDED";
    const suspended = await request(h.app)
      .post("/api/v1/auth/login")
      .send({ email: "unv@example.org", password: "SafePassword1" });
    expect(suspended.status).toBe(403);
    expect(suspended.body.code).toBe("ACCOUNT_INACTIVE");

    // 6th auth request hits auth rate limiter (limit 5)
    const throttled = await request(h.app)
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.org", password: "SafePassword1" });
    expect(throttled.status).toBe(429);
    expect(throttled.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("sets HttpOnly refresh cookie and omits refresh token from JSON body", async () => {
    const h = makeTestHarness();
    const session = await registerVerifyAndLogin(h);

    expect(session.refreshCookieRaw).toMatch(/HttpOnly/i);
    expect(session.refreshCookieRaw).toMatch(/Path=\/api\/v1\/auth/i);
    expect(session.refreshCookieRaw).toMatch(/SameSite=Lax/i);
    expect(session.refreshToken).toBeTruthy();
    expect(session.accessToken).toBeTruthy();
    expect(session.csrfToken).toBeTruthy();
  });
});

describe("Phase 4.3 — JWT Access Tokens & authenticate Middleware", () => {
  it("accepts valid token on /me and rejects expired, bad signature, wrong iss/aud, none alg, malformed, and revoked", async () => {
    const h = makeTestHarness();
    const session = await registerVerifyAndLogin(h);

    const meOk = await request(h.app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`);
    expect(meOk.status).toBe(200);
    expect(meOk.body.data.user.email).toBe("asha@example.org");
    expect(meOk.body.data.user.passwordHash).toBeUndefined();

    // Expired
    const expired = signAccessToken(
      { userId: session.user.id, tokenVersion: 0 },
      { ...h.env, JWT_ACCESS_EXPIRES_IN: "1ms" }
    ).token;
    await new Promise((r) => setTimeout(r, 15));
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${expired}`)
      ).body.code
    ).toBe("TOKEN_EXPIRED");

    // Wrong signature
    const badSig = jwt.sign(
      { ver: 0 },
      "completely_different_signing_secret_123456",
      {
        subject: session.user.id,
        jwtid: "jti-1",
        issuer: h.env.JWT_ISSUER,
        audience: h.env.JWT_AUDIENCE,
        expiresIn: "5m",
      }
    );
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${badSig}`)
      ).status
    ).toBe(401);

    // Wrong issuer & audience
    const wrongIss = jwt.sign({ ver: 0 }, h.env.JWT_ACCESS_SECRET, {
      subject: session.user.id,
      jwtid: "jti-2",
      issuer: "evil-issuer",
      audience: h.env.JWT_AUDIENCE,
      expiresIn: "5m",
    });
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${wrongIss}`)
      ).status
    ).toBe(401);

    const wrongAud = jwt.sign({ ver: 0 }, h.env.JWT_ACCESS_SECRET, {
      subject: session.user.id,
      jwtid: "jti-3",
      issuer: h.env.JWT_ISSUER,
      audience: "wrong-audience",
      expiresIn: "5m",
    });
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${wrongAud}`)
      ).status
    ).toBe(401);

    // Unsigned algorithm 'none'
    const header = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" })
    ).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        sub: session.user.id,
        jti: "jti-none",
        ver: 0,
        iss: h.env.JWT_ISSUER,
        aud: h.env.JWT_AUDIENCE,
      })
    ).toString("base64url");
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${header}.${payload}.`)
      ).status
    ).toBe(401);

    // Malformed
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", "Bearer not-a-jwt")
      ).status
    ).toBe(401);

    // Revoked via tokenVersion bump
    await h.repo.revokeAllSessionsAndBumpTokenVersion(session.user.id);
    const revoked = await request(h.app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`);
    expect(revoked.status).toBe(401);
    expect(revoked.body.code).toBe("TOKEN_REVOKED");
  });
});

describe("Phase 4.3 — Refresh Rotation, Reuse Detection, Concurrency & CSRF", () => {
  it("rotates refresh token, omits refresh token from JSON, detects reuse, and revokes family", async () => {
    const h = makeTestHarness();
    const s1 = await registerVerifyAndLogin(h);

    // Valid refresh rotates token & CSRF
    const ref1 = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", s1.cookieHeader)
      .set("X-CSRF-Token", s1.csrfToken);

    expect(ref1.status).toBe(200);
    expect(ref1.body.data.refreshToken).toBeUndefined();
    const refCookies = extractCookies(ref1.headers["set-cookie"]);
    expect(refCookies.map.socialsync_refresh).not.toBe(s1.refreshToken);
    expect(ref1.body.data.csrfToken).not.toBe(s1.csrfToken);

    // Reusing OLD rotated refresh token triggers REUSE DETECTION & revokes family!
    const reuse = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", s1.cookieHeader)
      .set("X-CSRF-Token", s1.csrfToken);
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe("TOKEN_REUSED");

    // Even the newer rotated token in the compromised family now fails
    const postRevokeCookie = `socialsync_refresh=${encodeURIComponent(refCookies.map.socialsync_refresh)}; socialsync_csrf=${encodeURIComponent(refCookies.map.socialsync_csrf)}`;
    const afterCompromise = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", postRevokeCookie)
      .set("X-CSRF-Token", ref1.body.data.csrfToken);
    expect(afterCompromise.status).toBe(401);
  });

  it("allows only ONE winner under concurrent refresh attempts", async () => {
    const h = makeTestHarness();
    const s = await registerVerifyAndLogin(h);

    const [a, b] = await Promise.all([
      request(h.app)
        .post("/api/v1/auth/refresh")
        .set("Origin", "http://localhost:3000")
        .set("Cookie", s.cookieHeader)
        .set("X-CSRF-Token", s.csrfToken),
      request(h.app)
        .post("/api/v1/auth/refresh")
        .set("Origin", "http://localhost:3000")
        .set("Cookie", s.cookieHeader)
        .set("X-CSRF-Token", s.csrfToken),
    ]);

    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 401]);
  });

  it("enforces CSRF token & Origin validation on refresh and logout", async () => {
    const h = makeTestHarness();
    const s = await registerVerifyAndLogin(h);

    // Missing CSRF token
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set("Cookie", s.cookieHeader)
      ).body.code
    ).toBe("CSRF_INVALID");

    // Wrong CSRF token
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/logout")
          .set("Cookie", s.cookieHeader)
          .set("X-CSRF-Token", "wrong_csrf_token_1234567890")
      ).body.code
    ).toBe("CSRF_INVALID");

    // Disallowed Origin
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set("Origin", "https://attacker.example")
          .set("Cookie", s.cookieHeader)
          .set("X-CSRF-Token", s.csrfToken)
      ).status
    ).toBe(403);

    // Valid logout clears cookies and revokes session
    const logoutOk = await request(h.app)
      .post("/api/v1/auth/logout")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", s.cookieHeader)
      .set("X-CSRF-Token", s.csrfToken);
    expect(logoutOk.status).toBe(200);
    const cleared = extractCookies(logoutOk.headers["set-cookie"]).raw.join(";");
    expect(cleared).toContain("socialsync_refresh=;");
    expect(cleared).toContain("socialsync_csrf=;");
  });

  it("supports logout-all revoking all sessions and access tokens", async () => {
    const h = makeTestHarness();
    const s1 = await registerVerifyAndLogin(h);

    const outAll = await request(h.app)
      .post("/api/v1/auth/logout-all")
      .set("Authorization", `Bearer ${s1.accessToken}`);
    expect(outAll.status).toBe(200);

    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${s1.accessToken}`)
      ).body.code
    ).toBe("TOKEN_REVOKED");
  });

  it("rejects expired refresh token cleanly", async () => {
    let nowMs = Date.now();
    const h = makeTestHarness({ clock: () => new Date(nowMs) });
    const s = await registerVerifyAndLogin(h);

    nowMs += 8 * 86_400_000; // past 7d TTL
    const res = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", s.cookieHeader)
      .set("X-CSRF-Token", s.csrfToken);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("TOKEN_EXPIRED");
  });
});

describe("Phase 4.3 — Password Reset & Email Verification", () => {
  it("completes single-use password reset, revokes old sessions, and rejects expired/reused/invalid tokens", async () => {
    let nowMs = Date.now();
    const h = makeTestHarness({ clock: () => new Date(nowMs) });
    const s = await registerVerifyAndLogin(h, "reset@example.org", "OldPass1234");

    // Non-enumerating forgot-password
    const unknownForgot = await request(h.app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "ghost@example.org" });
    const knownForgot = await request(h.app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "reset@example.org" });
    expect(unknownForgot.status).toBe(200);
    expect(knownForgot.status).toBe(200);
    expect(unknownForgot.body.message).toBe(knownForgot.body.message);

    const resetToken = h.capturedResetTokens.at(-1)!;

    // Invalid token
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/reset-password")
          .send({ token: "invalid_token_value_1234567890", newPassword: "NewPassword1" })
      ).status
    ).toBe(400);

    // Valid reset
    const ok = await request(h.app)
      .post("/api/v1/auth/reset-password")
      .send({ token: resetToken, newPassword: "BrandNewPassword1" });
    expect(ok.status).toBe(200);

    // Reused token rejected
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/reset-password")
          .send({ token: resetToken, newPassword: "AnotherPassword1" })
      ).status
    ).toBe(400);

    // Old access token revoked
    expect(
      (
        await request(h.app)
          .get("/api/v1/auth/me")
          .set("Authorization", `Bearer ${s.accessToken}`)
      ).body.code
    ).toBe("TOKEN_REVOKED");

    // New password works, old fails
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/login")
          .send({ email: "reset@example.org", password: "OldPass1234" })
      ).status
    ).toBe(401);
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/login")
          .send({ email: "reset@example.org", password: "BrandNewPassword1" })
      ).status
    ).toBe(200);

    // Expired reset token rejected
    await request(h.app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "reset@example.org" });
    const expToken = h.capturedResetTokens.at(-1)!;
    nowMs += 21 * 60_000;
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/reset-password")
          .send({ token: expToken, newPassword: "LatePassword1" })
      ).status
    ).toBe(400);
  });

  it("handles email verification single-use, expiration, already-verified, and resend rate limit", async () => {
    let nowMs = Date.now();
    const h = makeTestHarness({ clock: () => new Date(nowMs), authMax: 7 });

    await request(h.app).post("/api/v1/auth/register").send({
      fullName: "Verify Me",
      email: "ver@example.org",
      password: "SafePassword1",
      acceptTerms: true,
    });
    const firstToken = h.capturedVerifyTokens.at(-1)!;

    // Invalid token
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/verify-email")
          .send({ token: "invalid_verify_token_1234567890" })
      ).status
    ).toBe(400);

    // Valid verify
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/verify-email")
          .send({ token: firstToken })
      ).status
    ).toBe(200);

    // Reused / already verified rejected
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/verify-email")
          .send({ token: firstToken })
      ).status
    ).toBe(400);

    // Resend on already-verified is non-enumerating 200 and sends no new token
    const countBefore = h.capturedVerifyTokens.length;
    const resendVerified = await request(h.app)
      .post("/api/v1/auth/resend-verification")
      .send({ email: "ver@example.org" });
    expect(resendVerified.status).toBe(200);
    expect(h.capturedVerifyTokens.length).toBe(countBefore);

    // Register second user & expire token
    await request(h.app).post("/api/v1/auth/register").send({
      fullName: "Expire Me",
      email: "exp@example.org",
      password: "SafePassword1",
      acceptTerms: true,
    });
    const expToken = h.capturedVerifyTokens.at(-1)!;
    nowMs += 25 * 3_600_000;
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/verify-email")
          .send({ token: expToken })
      ).status
    ).toBe(400);

    // Resend hits auth rate limit (7th request > 6)
    const throttled = await request(h.app)
      .post("/api/v1/auth/resend-verification")
      .send({ email: "exp@example.org" });
    expect(throttled.status).toBe(429);
  });

  it("hashPassword produces distinct salted hashes", async () => {
    const a = await hashPassword("SamePassword1", 10);
    const b = await hashPassword("SamePassword1", 10);
    expect(a).not.toBe(b);
    expect(await verifyPassword("SamePassword1", a)).toBe(true);
  });
});

describe("Phase 4.3 Security Fixes — CSRF-01, CSRF-02 & AUTH-MONGO-01", () => {
  it("CSRF-01: binds CSRF tokens with HMAC to sessionId and blocks cross-session replay and unsigned cookie injection", async () => {
    const h = makeTestHarness();
    const sA = await registerVerifyAndLogin(h, "alice@example.org");

    // Second login creates an independent session B
    const loginB = await request(h.app)
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email: "alice@example.org", password: "SafePassword123" });
    expect(loginB.status).toBe(200);
    const cookiesB = extractCookies(loginB.headers["set-cookie"]);
    const sB = {
      csrfToken: loginB.body.data.csrfToken as string,
      refreshToken: cookiesB.map.socialsync_refresh,
      csrfCookie: cookiesB.map.socialsync_csrf,
    };

    // Signed `<nonce>.<mac>` format
    expect(sA.csrfToken).toMatch(/^[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/);
    expect(sB.csrfToken).toMatch(/^[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/);

    // Session A CSRF token rejected against Session B refresh cookie
    const crossSession = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set(
        "Cookie",
        `socialsync_refresh=${encodeURIComponent(sB.refreshToken)}; socialsync_csrf=${encodeURIComponent(sA.csrfToken)}`
      )
      .set("X-CSRF-Token", sA.csrfToken);
    expect(crossSession.status).toBe(403);
    expect(crossSession.body.code).toBe("CSRF_INVALID");

    // Unsigned random cookie + matching header (sibling-subdomain cookie injection simulation) rejected
    const fakeUnsigned = crypto.randomBytes(32).toString("base64url");
    const unsignedInjection = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set(
        "Cookie",
        `socialsync_refresh=${encodeURIComponent(sA.refreshToken)}; socialsync_csrf=${encodeURIComponent(fakeUnsigned)}`
      )
      .set("X-CSRF-Token", fakeUnsigned);
    expect(unsignedInjection.status).toBe(403);
    expect(unsignedInjection.body.code).toBe("CSRF_INVALID");

    // Tampered MAC rejected
    const [nonce, mac] = sA.csrfToken.split(".");
    const tamperedMac = `${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`;
    const tampered = `${nonce}.${tamperedMac}`;
    const tamperedRes = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set(
        "Cookie",
        `socialsync_refresh=${encodeURIComponent(sA.refreshToken)}; socialsync_csrf=${encodeURIComponent(tampered)}`
      )
      .set("X-CSRF-Token", tampered);
    expect(tamperedRes.status).toBe(403);
    expect(tamperedRes.body.code).toBe("CSRF_INVALID");

    // Missing/unknown refresh cookie rejected by session binding
    const unknownCookie = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set(
        "Cookie",
        `socialsync_refresh=unknown_token_value; socialsync_csrf=${encodeURIComponent(sA.csrfToken)}`
      )
      .set("X-CSRF-Token", sA.csrfToken);
    expect(unknownCookie.status).toBe(403);
    expect(unknownCookie.body.code).toBe("CSRF_INVALID");

    // Dedicated CSRF_SECRET produces independent valid HMAC binding
    const dedicatedEnv = {
      ...h.env,
      CSRF_SECRET: "dedicated_csrf_signing_secret_32_characters_xyz",
    };
    const tokDedicated = generateCsrfToken("session-123", dedicatedEnv);
    expect(
      verifySessionBoundCsrfToken(
        tokDedicated,
        tokDedicated,
        "session-123",
        dedicatedEnv
      )
    ).toBe(true);
    expect(
      verifySessionBoundCsrfToken(
        tokDedicated,
        tokDedicated,
        "session-999",
        dedicatedEnv
      )
    ).toBe(false);
    expect(
      verifySessionBoundCsrfToken(tokDedicated, tokDedicated, "session-123", h.env)
    ).toBe(false);
  });

  it("CSRF-01: enforces host-only cookies and __Host- / __Secure- prefixes when COOKIE_SECURE=true without COOKIE_DOMAIN", async () => {
    const h = makeTestHarness({ cookieSecure: true });
    await request(h.app).post("/api/v1/auth/register").send({
      fullName: "Secure Cookie User",
      email: "secure@example.org",
      password: "SafePassword123",
      acceptTerms: true,
    });
    const verifyToken = h.capturedVerifyTokens.at(-1)!;
    await request(h.app)
      .post("/api/v1/auth/verify-email")
      .send({ token: verifyToken });

    const login = await request(h.app)
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email: "secure@example.org", password: "SafePassword123" });
    expect(login.status).toBe(200);

    const rawCookies = login.headers["set-cookie"] as unknown as string[];
    const csrfCookie = rawCookies.find((c) =>
      c.startsWith("__Host-socialsync_csrf=")
    );
    const refreshCookie = rawCookies.find((c) =>
      c.startsWith("__Secure-socialsync_refresh=")
    );

    expect(csrfCookie).toBeTruthy();
    expect(csrfCookie).toMatch(/;\s*Secure/i);
    expect(csrfCookie).toMatch(/;\s*Path=\//i);
    expect(csrfCookie).not.toMatch(/;\s*Domain=/i);

    expect(refreshCookie).toBeTruthy();
    expect(refreshCookie).toMatch(/;\s*HttpOnly/i);
    expect(refreshCookie).toMatch(/;\s*Secure/i);
    expect(refreshCookie).toMatch(/;\s*Path=\/api\/v1\/auth/i);
    expect(refreshCookie).not.toMatch(/;\s*Domain=/i);

    expect(getEffectiveCsrfCookieName(h.env)).toBe("__Host-socialsync_csrf");
    expect(getEffectiveRefreshCookieName(h.env)).toBe(
      "__Secure-socialsync_refresh"
    );

    // Full refresh & logout flow works with __Host- / __Secure- prefixed cookies
    const parsed = extractCookies(rawCookies);
    const cookieHeader = `__Secure-socialsync_refresh=${encodeURIComponent(parsed.map["__Secure-socialsync_refresh"])}; __Host-socialsync_csrf=${encodeURIComponent(parsed.map["__Host-socialsync_csrf"])}`;
    const refOk = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader)
      .set("X-CSRF-Token", login.body.data.csrfToken);
    expect(refOk.status).toBe(200);

    // Env validation rejects unsafe __Host-, __Secure-, COOKIE_DOMAIN, and weak CSRF_SECRET
    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
        JWT_ACCESS_SECRET: "prod_jwt_secret_at_least_32_characters_long_000",
        CSRF_COOKIE_NAME: "__Host-socialsync_csrf",
        COOKIE_SECURE: "true",
        COOKIE_DOMAIN: ".socialsync.org",
      })
    ).toThrow(/__Host-/);

    expect(() =>
      loadEnv({
        NODE_ENV: "development",
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
        JWT_ACCESS_SECRET: "dev_jwt_secret_at_least_16_chars",
        CSRF_COOKIE_NAME: "__Host-socialsync_csrf",
        COOKIE_SECURE: "false",
      })
    ).toThrow(/__Host-/);

    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
        JWT_ACCESS_SECRET: "prod_jwt_secret_at_least_32_characters_long_000",
        CSRF_SECRET: "too_short",
        COOKIE_SECURE: "true",
      })
    ).toThrow(/CSRF_SECRET/);
  });

  it("CSRF-02: enforces explicit policy for Origin only, Referer only, both, and neither (browser vs non-browser)", async () => {
    const allowed = ["http://localhost:3000", "https://app.socialsync.org"];

    // 1. Origin only
    expect(
      evaluateCsrfOriginPolicy({ origin: "http://localhost:3000" }, allowed)
    ).toEqual({ allowed: true, reason: "origin_allowed" });
    expect(
      evaluateCsrfOriginPolicy({ origin: "https://evil.example" }, allowed)
    ).toEqual({ allowed: false, reason: "origin_denied" });
    expect(evaluateCsrfOriginPolicy({ origin: "null" }, allowed)).toEqual({
      allowed: false,
      reason: "origin_denied",
    });

    // 2. Referer only
    expect(
      evaluateCsrfOriginPolicy(
        { referer: "https://app.socialsync.org/dashboard?tab=1" },
        allowed
      )
    ).toEqual({ allowed: true, reason: "referer_allowed" });
    expect(
      evaluateCsrfOriginPolicy({ referer: "https://evil.example/pwn" }, allowed)
    ).toEqual({ allowed: false, reason: "referer_denied" });
    expect(
      evaluateCsrfOriginPolicy({ referer: "not-a-valid-url" }, allowed)
    ).toEqual({ allowed: false, reason: "referer_malformed" });

    // 3. Both Origin and Referer
    expect(
      evaluateCsrfOriginPolicy(
        {
          origin: "http://localhost:3000",
          referer: "http://localhost:3000/login",
        },
        allowed
      )
    ).toEqual({ allowed: true, reason: "origin_and_referer_match" });
    expect(
      evaluateCsrfOriginPolicy(
        {
          origin: "http://localhost:3000",
          referer: "https://app.socialsync.org/login",
        },
        allowed
      )
    ).toEqual({ allowed: false, reason: "origin_referer_mismatch" });
    expect(
      evaluateCsrfOriginPolicy(
        {
          origin: "http://localhost:3000",
          referer: "https://evil.example/page",
        },
        allowed
      )
    ).toEqual({ allowed: false, reason: "referer_denied" });
    expect(
      evaluateCsrfOriginPolicy(
        {
          origin: ["http://localhost:3000", "https://evil.example"],
        },
        allowed
      )
    ).toEqual({ allowed: false, reason: "ambiguous_header" });

    // 4. Neither Origin nor Referer
    expect(
      evaluateCsrfOriginPolicy({ secFetchSite: "same-origin" }, allowed)
    ).toEqual({ allowed: false, reason: "browser_missing_origin_referer" });
    expect(
      evaluateCsrfOriginPolicy(
        {
          userAgent:
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36",
        },
        allowed
      )
    ).toEqual({ allowed: false, reason: "browser_missing_origin_referer" });
    expect(
      evaluateCsrfOriginPolicy({ userAgent: "curl/8.7.1" }, allowed)
    ).toEqual({ allowed: true, reason: "non_browser_no_origin_referer" });

    // End-to-end middleware verification on /refresh
    const h = makeTestHarness({ corsAllowedOrigins: allowed });
    const s = await registerVerifyAndLogin(h, "origin@example.org");

    // Missing Origin/Referer WITH browser Sec-Fetch-Site -> 403
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set("Sec-Fetch-Site", "same-origin")
          .set("Cookie", s.cookieHeader)
          .set("X-CSRF-Token", s.csrfToken)
      ).status
    ).toBe(403);

    // Missing Origin/Referer WITH browser User-Agent -> 403
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/132.0"
          )
          .set("Cookie", s.cookieHeader)
          .set("X-CSRF-Token", s.csrfToken)
      ).status
    ).toBe(403);

    // Mismatched Origin + Referer -> 403
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set("Origin", "http://localhost:3000")
          .set("Referer", "https://app.socialsync.org/auth")
          .set("Cookie", s.cookieHeader)
          .set("X-CSRF-Token", s.csrfToken)
      ).status
    ).toBe(403);

    // Valid Referer only -> 200
    const refOnlyOk = await request(h.app)
      .post("/api/v1/auth/refresh")
      .set("Referer", "http://localhost:3000/dashboard")
      .set("Cookie", s.cookieHeader)
      .set("X-CSRF-Token", s.csrfToken);
    expect(refOnlyOk.status).toBe(200);

    // Non-browser client without Origin/Referer still MUST supply valid session-bound CSRF token
    const nextCookies = extractCookies(refOnlyOk.headers["set-cookie"]);
    const nextCookieHeader = `socialsync_refresh=${encodeURIComponent(nextCookies.map.socialsync_refresh)}; socialsync_csrf=${encodeURIComponent(nextCookies.map.socialsync_csrf)}`;
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set("User-Agent", "curl/8.7.1")
          .set("Cookie", nextCookieHeader)
      ).status
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .post("/api/v1/auth/refresh")
          .set("User-Agent", "curl/8.7.1")
          .set("Cookie", nextCookieHeader)
          .set("X-CSRF-Token", refOnlyOk.body.data.csrfToken)
      ).status
    ).toBe(200);
  });

  it("AUTH-MONGO-01: increments tokenVersion at most once under concurrent refresh reuse", async () => {
    const h = makeTestHarness();
    const s = await registerVerifyAndLogin(h, "idem@example.org");

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(h.app)
          .post("/api/v1/auth/refresh")
          .set("Origin", "http://localhost:3000")
          .set("Cookie", s.cookieHeader)
          .set("X-CSRF-Token", s.csrfToken)
      )
    );

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(
      results.filter(
        (r) => r.status === 401 && r.body.code === "TOKEN_REUSED"
      )
    ).toHaveLength(4);

    const updated = await h.repo.findByIdForAuth(s.user.id);
    expect(updated?.tokenVersion).toBe(1);
  });
});
