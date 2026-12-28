import express from "express";
import request from "supertest";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createLogger } from "../../src/lib/logger";
import { errorHandler } from "../../src/middleware/errorHandler";
import { createDevOutboxRouter } from "../../src/routes/devOutbox.routes";
import {
  createAuthService,
  type AuthUserRepository,
  type StoredAuthUser,
} from "../../src/services/auth.service";
import {
  createDevEmailOutbox,
  isDevEmailOutboxActive,
} from "../../src/services/devEmailOutbox";
import { DisabledEmailService } from "../../src/services/email.service";

const baseAuthEnv = {
  corsAllowedOrigins: ["http://localhost:3000"],
  CLIENT_URL: "http://localhost:3000",
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "dev-outbox-test-jwt-secret-at-least-32-chars!!!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-web",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "socialsync_refresh",
  CSRF_COOKIE_NAME: "socialsync_csrf",
  CSRF_SECRET: "dev-outbox-test-csrf-secret-at-least-32-chars!!",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
  passwordResetTtlMs: 20 * 60_000,
  emailVerificationTtlMs: 24 * 3_600_000,
  AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
  AUTH_RATE_LIMIT_MAX_REQUESTS: 200,
  EMAIL_PROVIDER: "disabled" as const,
};

function createFakeAuthRepo(): AuthUserRepository {
  const users = new Map<string, StoredAuthUser>();
  let seq = 1;

  return {
    async findByEmailForAuth(email) {
      for (const u of users.values()) {
        if (u.email === email && !u.isDeleted) return { ...u };
      }
      return null;
    },
    async findByIdForAuth(id) {
      const u = users.get(id);
      return u ? { ...u } : null;
    },
    async findByRefreshTokenHash() {
      return null;
    },
    async findByPasswordResetTokenHash(tokenHash) {
      for (const u of users.values()) {
        if (u.passwordResetTokenHash === tokenHash) return { ...u };
      }
      return null;
    },
    async findByEmailVerificationTokenHash(tokenHash) {
      for (const u of users.values()) {
        if (u.emailVerificationTokenHash === tokenHash) return { ...u };
      }
      return null;
    },
    async createUser(data) {
      const id = String(seq++).padStart(24, "0");
      const user = {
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
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
        createdAt: new Date(),
      } as unknown as StoredAuthUser;
      users.set(id, user);
      return { ...user };
    },
    async addLoginSession() {},
    async rotateRefreshSessionAtomically() {
      return null;
    },
    async revokeSessionFamily() {},
    async revokeSessionByTokenHash() {},
    async revokeAllSessionsAndBumpTokenVersion() {},
    async setPasswordResetToken(userId, tokenHash, expiresAt) {
      const u = users.get(userId);
      if (u) {
        u.passwordResetTokenHash = tokenHash;
        u.passwordResetExpiresAt = expiresAt;
      }
    },
    async completePasswordResetAtomically(tokenHash, newPasswordHash, now) {
      for (const u of users.values()) {
        if (
          u.passwordResetTokenHash === tokenHash &&
          u.passwordResetExpiresAt &&
          u.passwordResetExpiresAt > now
        ) {
          u.passwordHash = newPasswordHash;
          u.passwordResetTokenHash = undefined;
          u.passwordResetExpiresAt = undefined;
          u.refreshSessions = [];
          u.tokenVersion += 1;
          return { ...u };
        }
      }
      return null;
    },
    async setEmailVerificationToken(userId, tokenHash, expiresAt) {
      const u = users.get(userId);
      if (u) {
        u.emailVerificationTokenHash = tokenHash;
        u.emailVerificationExpiresAt = expiresAt;
      }
    },
    async completeEmailVerificationAtomically(tokenHash, now) {
      for (const u of users.values()) {
        if (
          u.emailVerificationTokenHash === tokenHash &&
          u.emailVerificationExpiresAt &&
          u.emailVerificationExpiresAt > now
        ) {
          u.emailVerified = true;
          u.emailVerificationTokenHash = undefined;
          u.emailVerificationExpiresAt = undefined;
          return { ...u };
        }
      }
      return null;
    },
  };
}

describe("Development email outbox env gating", () => {
  it("fails fast in production when ENABLE_DEV_EMAIL_OUTBOX=true", () => {
    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db?replicaSet=rs0",
        JWT_ACCESS_SECRET: "a-very-secure-production-secret-at-least-32-chars",
        COOKIE_SECURE: "true",
        ENABLE_DEV_EMAIL_OUTBOX: "true",
      })
    ).toThrow(/ENABLE_DEV_EMAIL_OUTBOX cannot be enabled in production/i);
  });

  it("activates strictly when NODE_ENV=development, flag=true, and EMAIL_PROVIDER=disabled", () => {
    expect(
      isDevEmailOutboxActive({
        NODE_ENV: "development",
        ENABLE_DEV_EMAIL_OUTBOX: true,
        EMAIL_PROVIDER: "disabled",
      })
    ).toBe(true);
    expect(
      isDevEmailOutboxActive({
        NODE_ENV: "development",
        ENABLE_DEV_EMAIL_OUTBOX: false,
        EMAIL_PROVIDER: "disabled",
      })
    ).toBe(false);
    expect(
      isDevEmailOutboxActive({
        NODE_ENV: "production",
        ENABLE_DEV_EMAIL_OUTBOX: true,
        EMAIL_PROVIDER: "disabled",
      })
    ).toBe(false);
    expect(
      isDevEmailOutboxActive({
        NODE_ENV: "test",
        ENABLE_DEV_EMAIL_OUTBOX: true,
        EMAIL_PROVIDER: "disabled",
      })
    ).toBe(false);
    expect(
      isDevEmailOutboxActive({
        NODE_ENV: "development",
        ENABLE_DEV_EMAIL_OUTBOX: true,
        EMAIL_PROVIDER: "smtp",
      })
    ).toBe(false);
  });

  it("does NOT mount /api/v1/dev/email-outbox when disabled, in test, or in production", async () => {
    const devDisabled = createApp({
      env: {
        ...baseAuthEnv,
        NODE_ENV: "development",
        ENABLE_DEV_EMAIL_OUTBOX: false,
      },
    });
    const prodApp = createApp({
      env: {
        ...baseAuthEnv,
        NODE_ENV: "production",
        ENABLE_DEV_EMAIL_OUTBOX: true,
        COOKIE_SECURE: true,
      },
    });
    const testApp = createApp({
      env: {
        ...baseAuthEnv,
        NODE_ENV: "test",
        ENABLE_DEV_EMAIL_OUTBOX: true,
      },
    });

    for (const app of [devDisabled, prodApp, testApp]) {
      const res = await request(app).get(
        "/api/v1/dev/email-outbox?email=a@example.org&purpose=email_verification"
      );
      expect(res.status).toBe(404);
    }
  });
});

describe("Development email outbox behavior & security", () => {
  it("supports email verification and password reset end-to-end without changing auth responses or DisabledEmailService", async () => {
    let clock = new Date("2026-12-28T10:00:00.000Z");
    const outbox = createDevEmailOutbox({
      clientUrl: "http://localhost:3000",
      now: () => clock,
    });
    const repo = createFakeAuthRepo();
    const app = createApp({
      env: {
        ...baseAuthEnv,
        NODE_ENV: "development",
        ENABLE_DEV_EMAIL_OUTBOX: true,
      },
      authDeps: {
        repo,
        devOutbox: outbox,
        emailService: new DisabledEmailService(),
        now: () => clock,
      },
    });

    // Register — response must remain token-free and honestly report disabled email delivery.
    const reg = await request(app).post("/api/v1/auth/register").send({
      fullName: "Dev Tester",
      email: "dev.tester@example.org",
      password: "StrongPassword1!",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.emailDelivery).toEqual({
      delivered: false,
      provider: "disabled",
    });
    expect(JSON.stringify(reg.body)).not.toMatch(/actionUrl|rawToken|verify-email/i);

    // Retrieve verification token via loopback dev outbox (with Cache-Control: no-store).
    const verifyOutbox = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=email_verification"
    );
    expect(verifyOutbox.status).toBe(200);
    expect(verifyOutbox.headers["cache-control"]).toBe("no-store");
    expect(verifyOutbox.headers["pragma"]).toBe("no-cache");
    const verifyToken = verifyOutbox.body.data.token as string;
    expect(verifyOutbox.body.data.actionUrl).toContain(
      "http://localhost:3000/verify-email?token="
    );

    // Wrong purpose must not return verification token.
    const wrongPurpose = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=password_reset"
    );
    expect(wrongPurpose.status).toBe(404);
    expect(wrongPurpose.headers["cache-control"]).toBe("no-store");

    // Excluded purpose (ngo_invitation) must be rejected.
    const inviteAttempt = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=ngo_invitation"
    );
    expect(inviteAttempt.status).toBe(400);
    expect(inviteAttempt.headers["cache-control"]).toBe("no-store");

    // Consume verification token -> outbox entry cleared and single-use preserved.
    const verifyRes = await request(app)
      .post("/api/v1/auth/verify-email")
      .send({ token: verifyToken });
    expect(verifyRes.status).toBe(200);

    const afterVerify = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=email_verification"
    );
    expect(afterVerify.status).toBe(404);

    const replayVerify = await request(app)
      .post("/api/v1/auth/verify-email")
      .send({ token: verifyToken });
    expect(replayVerify.status).toBe(400);

    // Forgot password -> neutral response (no token in body), retrieve from dev outbox.
    const forgot = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "dev.tester@example.org" });
    expect(forgot.status).toBe(200);
    expect(forgot.body.data).toBeUndefined();

    const resetOutbox = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=password_reset"
    );
    expect(resetOutbox.status).toBe(200);
    expect(resetOutbox.headers["cache-control"]).toBe("no-store");
    const resetToken = resetOutbox.body.data.token as string;
    expect(resetOutbox.body.data.actionUrl).toContain(
      "http://localhost:3000/reset-password?token="
    );

    // Reset password clears outbox entry and preserves single-use consumption.
    const resetRes = await request(app)
      .post("/api/v1/auth/reset-password")
      .send({ token: resetToken, newPassword: "NewStrongPassword2!" });
    expect(resetRes.status).toBe(200);

    const afterReset = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=password_reset"
    );
    expect(afterReset.status).toBe(404);
  });

  it("prunes expired entries automatically and bounds memory capacity", () => {
    let clock = new Date("2026-12-28T10:00:00.000Z");
    const outbox = createDevEmailOutbox({
      clientUrl: "http://localhost:3000",
      maxEntries: 2,
      now: () => clock,
    });

    outbox.record({
      purpose: "email_verification",
      to: "one@example.org",
      rawToken: "tok-one",
      expiresAt: new Date(clock.getTime() + 60_000),
    });
    outbox.record({
      purpose: "email_verification",
      to: "two@example.org",
      rawToken: "tok-two",
      expiresAt: new Date(clock.getTime() + 60_000),
    });
    outbox.record({
      purpose: "email_verification",
      to: "three@example.org",
      rawToken: "tok-three",
      expiresAt: new Date(clock.getTime() + 60_000),
    });

    expect(outbox.size()).toBe(2);
    expect(outbox.getLatest("one@example.org", "email_verification")).toBeNull();
    expect(outbox.getLatest("three@example.org", "email_verification")?.token).toBe(
      "tok-three"
    );

    // Advance clock past expiry -> automatically purged.
    clock = new Date(clock.getTime() + 120_000);
    expect(outbox.getLatest("three@example.org", "email_verification")).toBeNull();
    expect(outbox.size()).toBe(0);
  });

  it("rejects non-loopback socket remoteAddress even with spoofed X-Forwarded-For", async () => {
    const outbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
    outbox.record({
      purpose: "email_verification",
      to: "victim@example.org",
      rawToken: "secret-dev-token-value-12345",
      expiresAt: new Date(Date.now() + 60_000),
    });

    const app = express();
    app.use((req, _res, next) => {
      Object.defineProperty(req.socket, "remoteAddress", {
        value: "203.0.113.10",
        configurable: true,
      });
      next();
    });
    app.use("/api/v1/dev", createDevOutboxRouter({ outbox }));
    app.use(errorHandler);

    const res = await request(app)
      .get("/api/v1/dev/email-outbox?email=victim@example.org&purpose=email_verification")
      .set("X-Forwarded-For", "127.0.0.1")
      .set("X-Real-IP", "127.0.0.1");

    expect(res.status).toBe(403);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(res.body)).not.toContain("secret-dev-token-value-12345");
  });

  it("never leaks raw verification or reset tokens into Pino log output", async () => {
    let loggedOutput = "";
    const sink = new Writable({
      write(chunk, _enc, cb) {
        loggedOutput += chunk.toString();
        cb();
      },
    });
    const testLogger = createLogger({ level: "debug", destination: sink });
    const outbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
    const repo = createFakeAuthRepo();
    const authService = createAuthService({
      env: baseAuthEnv,
      repo,
      devOutbox: outbox,
      emailService: new DisabledEmailService(),
    });

    await authService.register({
      fullName: "Log Check",
      email: "logcheck@example.org",
      password: "StrongPassword1!",
    });
    const verifyEntry = outbox.getLatest(
      "logcheck@example.org",
      "email_verification"
    )!;
    testLogger.info({ event: "probe", token: verifyEntry.token });
    expect(loggedOutput).not.toContain(verifyEntry.token);
  });
});
