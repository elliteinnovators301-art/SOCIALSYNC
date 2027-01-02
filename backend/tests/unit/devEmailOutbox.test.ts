import express from "express";
import request from "supertest";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createLogger, sanitizeLogUrl } from "../../src/lib/logger";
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
import {
  buildNgoInvitationEmailContent,
  DisabledEmailService,
} from "../../src/services/email.service";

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
        recordRegistrationConsent: async () => {},
      },
    });

    // Register — response must remain token-free and honestly report disabled email delivery.
    const reg = await request(app).post("/api/v1/auth/register").send({
      fullName: "Dev Tester",
      email: "dev.tester@example.org",
      password: "StrongPassword1!",
      acceptTerms: true,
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

    // ngo_invitation is now supported (404 when no invitation exists yet).
    const inviteEmpty = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=ngo_invitation"
    );
    expect(inviteEmpty.status).toBe(404);
    expect(inviteEmpty.headers["cache-control"]).toBe("no-store");

    // Unsupported purposes must still be rejected.
    const unsupported = await request(app).get(
      "/api/v1/dev/email-outbox?email=dev.tester@example.org&purpose=unknown_purpose"
    );
    expect(unsupported.status).toBe(400);
    expect(unsupported.headers["cache-control"]).toBe("no-store");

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
      recordRegistrationConsent: async () => {},
    });

    await authService.register({
      fullName: "Log Check",
      email: "logcheck@example.org",
      password: "StrongPassword1!",
      acceptTerms: true,
    });
    const verifyEntry = outbox.getLatest(
      "logcheck@example.org",
      "email_verification"
    )!;
    testLogger.info({ event: "probe", token: verifyEntry.token });
    expect(loggedOutput).not.toContain(verifyEntry.token);

    // Additional invitation redaction checks: rawToken, tokenHash, invitationToken, URL query token
    const inviteSecret = "INVITE_RAW_SECRET_9876543210";
    const inviteHash = "f".repeat(64);
    testLogger.info({
      event: "invite_probe",
      rawToken: inviteSecret,
      tokenHash: inviteHash,
      invitationToken: inviteSecret,
    });
    expect(loggedOutput).not.toContain(inviteSecret);
    expect(loggedOutput).not.toContain(inviteHash);
    expect(
      sanitizeLogUrl(`/invitations/accept?token=${inviteSecret}&tab=details`)
    ).toBe("/invitations/accept?token=%5BREDACTED%5D&tab=details");
    expect(
      sanitizeLogUrl(`/api/v1/dev/email-outbox?email=a%40b.org&purpose=ngo_invitation`)
    ).toBe(`/api/v1/dev/email-outbox?email=a%40b.org&purpose=ngo_invitation`);
  });

  it("supports ngo_invitation outbox entries, scoped clear, trailing-slash normalization, and template metadata", async () => {
    const clock = new Date("2026-12-28T10:00:00.000Z");
    const outbox = createDevEmailOutbox({
      clientUrl: "http://localhost:3000///",
      now: () => clock,
    });

    outbox.record({
      purpose: "ngo_invitation",
      to: "Invitee@Example.org",
      rawToken: "invite-tok-v1",
      expiresAt: new Date(clock.getTime() + 72 * 3_600_000),
      ngoName: "Seva Care",
      role: "COORDINATOR",
      invitationId: "inv-aaa",
      tokenVersion: 1,
    });

    const app = express();
    app.use((req, _res, next) => {
      Object.defineProperty(req.socket, "remoteAddress", {
        value: "127.0.0.1",
        configurable: true,
      });
      next();
    });
    app.use("/api/v1/dev", createDevOutboxRouter({ outbox }));
    app.use(errorHandler);

    const res = await request(app).get(
      "/api/v1/dev/email-outbox?email=invitee@example.org&purpose=ngo_invitation"
    );
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.data.actionUrl).toBe(
      "http://localhost:3000/invitations/accept?token=invite-tok-v1"
    );
    expect(res.body.data.ngoName).toBe("Seva Care");
    expect(res.body.data.role).toBe("COORDINATOR");
    expect(res.body.data.invitationId).toBe("inv-aaa");
    expect(res.body.data.tokenVersion).toBe(1);

    // Mismatched invitationId / tokenVersion must NOT clear the active entry.
    expect(
      outbox.clear("invitee@example.org", "ngo_invitation", {
        invitationId: "inv-other",
      })
    ).toBe(false);
    expect(
      outbox.clear("invitee@example.org", "ngo_invitation", {
        invitationId: "inv-aaa",
        tokenVersion: 99,
      })
    ).toBe(false);
    expect(outbox.getLatest("invitee@example.org", "ngo_invitation")?.token).toBe(
      "invite-tok-v1"
    );

    // Matching invitationId + tokenVersion clears the entry cleanly.
    expect(
      outbox.clear("invitee@example.org", "ngo_invitation", {
        invitationId: "inv-aaa",
        tokenVersion: 1,
      })
    ).toBe(true);
    expect(outbox.getLatest("invitee@example.org", "ngo_invitation")).toBeNull();

    // Verify email template includes NGO name, inviter, role, canonical link, expiry, and notice.
    const content = buildNgoInvitationEmailContent({
      ngoName: "Seva Care",
      inviterName: "Asha Owner",
      role: "COORDINATOR",
      actionUrl: "http://localhost:3000/invitations/accept?token=invite-tok-v1",
      expiresAt: new Date(clock.getTime() + 72 * 3_600_000),
    });
    expect(content.subject).toContain("Seva Care");
    expect(content.text).toContain("Asha Owner");
    expect(content.text).toContain("COORDINATOR");
    expect(content.text).toContain(
      "http://localhost:3000/invitations/accept?token=invite-tok-v1"
    );
    expect(content.html).toContain("Asha Owner");
    expect(content.html).toContain("Security notice");
  });

  it("INV-01 & INV-04: isolates concurrent multi-NGO invitations to the same email and enforces monotonic version & tombstone guards", async () => {
    let clock = new Date("2027-01-01T10:00:00.000Z");
    const outbox = createDevEmailOutbox({
      clientUrl: "http://localhost:3000",
      now: () => clock,
    });

    // 1. Same email invited by NGO A and NGO B with different roles & expiries.
    expect(
      outbox.record({
        purpose: "ngo_invitation",
        to: "shared@example.org",
        rawToken: "token-ngo-a-v1",
        expiresAt: new Date(clock.getTime() + 60_000),
        ngoName: "NGO Alpha",
        role: "COORDINATOR",
        invitationId: "inv-alpha",
        tokenVersion: 1,
      })
    ).toBe(true);
    expect(
      outbox.record({
        purpose: "ngo_invitation",
        to: "shared@example.org",
        rawToken: "token-ngo-b-v1",
        expiresAt: new Date(clock.getTime() + 300_000),
        ngoName: "NGO Beta",
        role: "FINANCE_MANAGER",
        invitationId: "inv-beta",
        tokenVersion: 1,
      })
    ).toBe(true);

    expect(outbox.size()).toBe(2);

    const app = express();
    app.use((req, _res, next) => {
      Object.defineProperty(req.socket, "remoteAddress", {
        value: "127.0.0.1",
        configurable: true,
      });
      next();
    });
    app.use("/api/v1/dev", createDevOutboxRouter({ outbox }));
    app.use(errorHandler);

    // 2. Both entries are independently retrievable via invitationId and listed in entries[].
    const resA = await request(app).get(
      "/api/v1/dev/email-outbox?email=shared@example.org&purpose=ngo_invitation&invitationId=inv-alpha"
    );
    const resB = await request(app).get(
      "/api/v1/dev/email-outbox?email=shared@example.org&purpose=ngo_invitation&invitationId=inv-beta"
    );
    expect(resA.status).toBe(200);
    expect(resA.headers["cache-control"]).toBe("no-store");
    expect(resA.body.data.token).toBe("token-ngo-a-v1");
    expect(resA.body.data.ngoName).toBe("NGO Alpha");
    expect(resA.body.data.role).toBe("COORDINATOR");

    expect(resB.status).toBe(200);
    expect(resB.body.data.token).toBe("token-ngo-b-v1");
    expect(resB.body.data.ngoName).toBe("NGO Beta");
    expect(resB.body.data.role).toBe("FINANCE_MANAGER");

    // Wrong email cannot read inv-alpha.
    const wrongEmail = await request(app).get(
      "/api/v1/dev/email-outbox?email=other@example.org&purpose=ngo_invitation&invitationId=inv-alpha"
    );
    expect(wrongEmail.status).toBe(404);

    // invitationId rejected for non-invitation purposes.
    const badPurpose = await request(app).get(
      "/api/v1/dev/email-outbox?email=shared@example.org&purpose=email_verification&invitationId=inv-alpha"
    );
    expect(badPurpose.status).toBe(400);

    const listRes = await request(app).get(
      "/api/v1/dev/email-outbox?email=shared@example.org&purpose=ngo_invitation"
    );
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.entries).toHaveLength(2);
    expect(listRes.body.data.entries.map((e: { invitationId: string }) => e.invitationId)).toEqual([
      "inv-beta",
      "inv-alpha",
    ]);

    // 3. Reissuing NGO A updates ONLY NGO A; NGO B remains unchanged.
    expect(
      outbox.record({
        purpose: "ngo_invitation",
        to: "shared@example.org",
        rawToken: "token-ngo-a-v2",
        expiresAt: new Date(clock.getTime() + 120_000),
        ngoName: "NGO Alpha",
        role: "COORDINATOR",
        invitationId: "inv-alpha",
        tokenVersion: 2,
      })
    ).toBe(true);
    expect(outbox.getByInvitationId("inv-alpha")?.token).toBe("token-ngo-a-v2");
    expect(outbox.getByInvitationId("inv-beta")?.token).toBe("token-ngo-b-v1");

    // 4. Stale lower tokenVersion (v1) CANNOT overwrite v2.
    expect(
      outbox.record({
        purpose: "ngo_invitation",
        to: "shared@example.org",
        rawToken: "token-ngo-a-v1-stale",
        expiresAt: new Date(clock.getTime() + 120_000),
        ngoName: "NGO Alpha",
        role: "COORDINATOR",
        invitationId: "inv-alpha",
        tokenVersion: 1,
      })
    ).toBe(false);
    expect(outbox.getByInvitationId("inv-alpha")?.token).toBe("token-ngo-a-v2");

    // 5. Revoking/clearing NGO A clears ONLY NGO A and tombstones it against late writes.
    expect(
      outbox.clear("shared@example.org", "ngo_invitation", {
        invitationId: "inv-alpha",
        tombstone: true,
      })
    ).toBe(true);
    expect(outbox.getByInvitationId("inv-alpha")).toBeNull();
    expect(outbox.getByInvitationId("inv-beta")?.token).toBe("token-ngo-b-v1");

    // Delayed capture for tombstoned inv-alpha is strictly rejected.
    expect(
      outbox.record({
        purpose: "ngo_invitation",
        to: "shared@example.org",
        rawToken: "token-ngo-a-v3-late",
        expiresAt: new Date(clock.getTime() + 120_000),
        ngoName: "NGO Alpha",
        role: "COORDINATOR",
        invitationId: "inv-alpha",
        tokenVersion: 3,
      })
    ).toBe(false);
    expect(outbox.getByInvitationId("inv-alpha")).toBeNull();

    // 6. Expiry of one entry does not affect the other.
    expect(
      outbox.record({
        purpose: "ngo_invitation",
        to: "shared@example.org",
        rawToken: "token-ngo-c-short",
        expiresAt: new Date(clock.getTime() + 10_000),
        ngoName: "NGO Gamma",
        role: "CAMPAIGN_MANAGER",
        invitationId: "inv-gamma",
        tokenVersion: 1,
      })
    ).toBe(true);
    clock = new Date(clock.getTime() + 20_000);
    expect(outbox.getByInvitationId("inv-gamma")).toBeNull();
    expect(outbox.getByInvitationId("inv-beta")?.token).toBe("token-ngo-b-v1");
  });
});
