import request from "supertest";
import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createLogger } from "../../src/lib/logger";
import {
  createEmailService,
  DisabledEmailService,
  isValidRecipientEmail,
  SmtpEmailService,
  type SmtpMailMessage,
} from "../../src/services/email.service";
import type {
  AuthUserRepository,
  StoredAuthUser,
} from "../../src/services/auth.service";

const validSmtpEnvVars = {
  NODE_ENV: "development",
  MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db?replicaSet=rs0",
  JWT_ACCESS_SECRET: "smtp-test-jwt-secret-at-least-32-characters-long!",
  CLIENT_URL: "http://localhost:3000",
  EMAIL_PROVIDER: "smtp",
  SMTP_HOST: "smtp.gmail.com",
  SMTP_PORT: "465",
  SMTP_USER: "sender@example.org",
  SMTP_PASS: "xxxx-xxxx-xxxx-xxxx",
  EMAIL_FROM: "SOCIALSYNC <sender@example.org>",
};

function createStubRepo(): AuthUserRepository {
  const users = new Map<string, StoredAuthUser>();
  return {
    async findByEmailForAuth(email) {
      for (const u of users.values()) if (u.email === email) return { ...u };
      return null;
    },
    async findByIdForAuth(id) {
      return users.get(id) ?? null;
    },
    async findByRefreshTokenHash() {
      return null;
    },
    async findByPasswordResetTokenHash() {
      return null;
    },
    async findByEmailVerificationTokenHash() {
      return null;
    },
    async createUser(data) {
      const id = "000000000000000000000001";
      const u = {
        _id: { toString: () => id },
        fullName: data.fullName,
        email: data.email,
        passwordHash: data.passwordHash,
        role: "DONOR",
        accountStatus: "ACTIVE",
        emailVerified: false,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
      } as unknown as StoredAuthUser;
      users.set(id, u);
      return { ...u };
    },
    async addLoginSession() {},
    async rotateRefreshSessionAtomically() {
      return null;
    },
    async revokeSessionFamily() {},
    async revokeSessionByTokenHash() {},
    async revokeAllSessionsAndBumpTokenVersion() {},
    async setPasswordResetToken() {},
    async completePasswordResetAtomically() {
      return null;
    },
    async setEmailVerificationToken() {},
    async completeEmailVerificationAtomically() {
      return null;
    },
  };
}

describe("SMTP environment configuration validation", () => {
  it("rejects EMAIL_PROVIDER=smtp when required SMTP variables are missing", () => {
    expect(() =>
      loadEnv({
        NODE_ENV: "development",
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db?replicaSet=rs0",
        JWT_ACCESS_SECRET: "smtp-test-jwt-secret-at-least-32-characters-long!",
        EMAIL_PROVIDER: "smtp",
      })
    ).toThrow(/SMTP_HOST.*SMTP_PORT.*SMTP_USER.*SMTP_PASS.*EMAIL_FROM/);
  });

  it("rejects CR/LF header injection in EMAIL_FROM and whitespace in SMTP_HOST", () => {
    expect(() =>
      loadEnv({
        ...validSmtpEnvVars,
        EMAIL_FROM: "SOCIALSYNC <a@b.org>\r\nBcc: evil@attacker.com",
      })
    ).toThrow(/CR\/LF|control/i);

    expect(() =>
      loadEnv({
        ...validSmtpEnvVars,
        SMTP_HOST: "smtp.gmail.com bad",
      })
    ).toThrow(/whitespace/i);
  });

  it("parses valid Gmail SMTP configs for port 465 (TLS) and port 587 (STARTTLS)", () => {
    const tls = loadEnv(validSmtpEnvVars);
    expect(tls.EMAIL_PROVIDER).toBe("smtp");
    expect(tls.SMTP_PORT).toBe(465);
    expect(tls.SMTP_SECURE).toBe(true);

    const starttls = loadEnv({ ...validSmtpEnvVars, SMTP_PORT: "587" });
    expect(starttls.SMTP_PORT).toBe(587);
    expect(starttls.SMTP_SECURE).toBe(false);
  });
});

describe("EmailService factory & DisabledEmailService compatibility", () => {
  it("returns DisabledEmailService when disabled and SmtpEmailService when smtp", () => {
    const disabled = createEmailService({ EMAIL_PROVIDER: "disabled" });
    expect(disabled).toBeInstanceOf(DisabledEmailService);

    const smtp = createEmailService({
      EMAIL_PROVIDER: "smtp",
      CLIENT_URL: "http://localhost:3000",
      SMTP_HOST: "smtp.gmail.com",
      SMTP_PORT: 465,
      SMTP_SECURE: true,
      SMTP_USER: "sender@example.org",
      SMTP_PASS: "fake-app-password",
      EMAIL_FROM: "SOCIALSYNC <sender@example.org>",
    });
    expect(smtp).toBeInstanceOf(SmtpEmailService);
  });

  it("preserves DisabledEmailService response without sending", async () => {
    const svc = new DisabledEmailService();
    const res = await svc.sendVerificationEmail({
      to: "user@example.org",
      fullName: "Test",
      rawToken: "raw-token-value-1234567890",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    expect(res).toEqual({ delivered: false, provider: "disabled" });
  });
});

describe("SmtpEmailService templates, validation & error handling (mocked transport)", () => {
  const makeService = (sendMail: (m: SmtpMailMessage) => Promise<{ accepted?: unknown[] }>) =>
    new SmtpEmailService({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: "sender@example.org",
      pass: "super-secret-smtp-pass",
      from: "SOCIALSYNC <sender@example.org>",
      clientUrl: "http://localhost:3000",
      transport: { sendMail },
    });

  it("generates branded HTML and plain-text verification email and escapes user input", async () => {
    const sendMail = vi.fn().mockResolvedValue({ accepted: ["alice@example.org"] });
    const svc = makeService(sendMail);
    const expiresAt = new Date("2026-12-29T10:00:00.000Z");

    const res = await svc.sendVerificationEmail({
      to: "Alice@Example.ORG",
      fullName: "<script>alert(1)</script> Alice",
      rawToken: "verify-raw-token-abc+123",
      expiresAt,
    });

    expect(res).toEqual({ delivered: true, provider: "smtp" });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const sent = sendMail.mock.calls[0][0] as SmtpMailMessage;
    expect(sent.to).toBe("alice@example.org");
    expect(sent.subject).toMatch(/verify your socialsync email/i);
    expect(sent.html).toContain("SOCIALSYNC");
    expect(sent.html).toContain("Verify Email");
    expect(sent.html).toContain(
      "http://localhost:3000/verify-email?token=verify-raw-token-abc%2B123"
    );
    expect(sent.html).not.toContain("<script>");
    expect(sent.html).toContain("&lt;script&gt;");
    expect(sent.text).toContain("2026-12-29 10:00 UTC");
    expect(sent.text).toMatch(/did not create a socialsync account/i);
  });

  it("generates HTML and plain-text password reset email", async () => {
    const sendMail = vi.fn().mockResolvedValue({ accepted: ["bob@example.org"] });
    const svc = makeService(sendMail);

    const res = await svc.sendPasswordResetEmail({
      to: "bob@example.org",
      fullName: "Bob",
      rawToken: "reset-raw-token-xyz",
      expiresAt: new Date("2026-12-28T11:00:00.000Z"),
    });

    expect(res).toEqual({ delivered: true, provider: "smtp" });
    const sent = sendMail.mock.calls[0][0] as SmtpMailMessage;
    expect(sent.subject).toMatch(/reset your socialsync password/i);
    expect(sent.html).toContain("Reset Password");
    expect(sent.html).toContain(
      "http://localhost:3000/reset-password?token=reset-raw-token-xyz"
    );
    expect(sent.text).toMatch(/password will remain unchanged/i);
  });

  it("generates HTML and plain-text NGO invitation email with escaped org name", async () => {
    const sendMail = vi.fn().mockResolvedValue({ accepted: ["member@example.org"] });
    const svc = makeService(sendMail);

    const res = await svc.sendNgoInvitationEmail({
      to: "member@example.org",
      ngoName: "Hope <b>Trust</b>\r\nInjected",
      role: "COORDINATOR",
      rawToken: "invite-raw-token-789",
      expiresAt: new Date("2026-12-30T10:00:00.000Z"),
    });

    expect(res).toEqual({ delivered: true, provider: "smtp" });
    const sent = sendMail.mock.calls[0][0] as SmtpMailMessage;
    expect(sent.subject).not.toMatch(/[\r\n]/);
    expect(sent.html).not.toContain("<b>Trust</b>");
    expect(sent.html).toContain("COORDINATOR");
    expect(sent.html).toContain(
      "http://localhost:3000/invitations/accept?token=invite-raw-token-789"
    );
  });

  it("rejects malformed and header-injected recipient emails without calling sendMail", async () => {
    const sendMail = vi.fn();
    const svc = makeService(sendMail);

    const badRecipients = [
      "victim@example.org\r\nBcc: evil@attacker.com",
      "a@example.org, b@example.org",
      "Name <user@example.org>",
      "not-an-email",
      "",
    ];

    for (const addr of badRecipients) {
      expect(isValidRecipientEmail(addr)).toBe(false);
      const res = await svc.sendVerificationEmail({
        to: addr,
        fullName: "Test",
        rawToken: "token-123",
        expiresAt: new Date(Date.now() + 60_000),
      });
      expect(res).toEqual({ delivered: false, provider: "smtp_invalid_recipient" });
    }
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("handles SMTP connection errors and rejected recipients honestly without claiming delivery", async () => {
    const failing = makeService(
      vi.fn().mockRejectedValue(new Error("ECONNREFUSED super-secret-smtp-pass"))
    );
    const failRes = await failing.sendVerificationEmail({
      to: "alice@example.org",
      fullName: "Alice",
      rawToken: "raw-token-secret",
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(failRes).toEqual({ delivered: false, provider: "smtp_error" });

    const rejected = makeService(vi.fn().mockResolvedValue({ accepted: [] }));
    const rejRes = await rejected.sendPasswordResetEmail({
      to: "alice@example.org",
      fullName: "Alice",
      rawToken: "raw-token-secret",
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(rejRes).toEqual({ delivered: false, provider: "smtp_rejected" });
  });

  it("redacts SMTP_PASS and smtpPass in Pino logs", () => {
    let out = "";
    const sink = new Writable({
      write(chunk, _enc, cb) {
        out += chunk.toString();
        cb();
      },
    });
    const testLogger = createLogger({ level: "info", destination: sink });
    testLogger.info({
      event: "smtp.config_probe",
      SMTP_PASS: "app-pass-top-secret-1",
      nested: { smtpPass: "app-pass-top-secret-2" },
    });
    expect(out).not.toContain("app-pass-top-secret-1");
    expect(out).not.toContain("app-pass-top-secret-2");
    expect(out).toContain("[REDACTED]");
  });

  it("preserves POST /auth/register contract and leaks no raw token when SMTP fails or succeeds", async () => {
    const failSvc = makeService(vi.fn().mockRejectedValue(new Error("SMTP down")));
    const app = createApp({
      env: {
        NODE_ENV: "test",
        corsAllowedOrigins: ["http://localhost:3000"],
        LOG_LEVEL: "silent",
        RATE_LIMIT_WINDOW_MS: 60_000,
        RATE_LIMIT_MAX_REQUESTS: 500,
        JWT_ACCESS_SECRET: "smtp-reg-test-jwt-secret-at-least-32-chars!!",
        JWT_ACCESS_EXPIRES_IN: "15m",
        JWT_ISSUER: "socialsync-api",
        JWT_AUDIENCE: "socialsync-web",
        refreshTokenTtlMs: 7 * 24 * 3_600_000,
        BCRYPT_ROUNDS: 4,
        COOKIE_NAME: "socialsync_refresh",
        CSRF_COOKIE_NAME: "socialsync_csrf",
        CSRF_SECRET: "smtp-reg-test-csrf-secret-at-least-32-chars!",
        COOKIE_SECURE: false,
        COOKIE_SAME_SITE: "lax",
        REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
        passwordResetTtlMs: 20 * 60_000,
        emailVerificationTtlMs: 24 * 3_600_000,
        AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
        AUTH_RATE_LIMIT_MAX_REQUESTS: 100,
        EMAIL_PROVIDER: "smtp",
      },
      authDeps: {
        repo: createStubRepo(),
        emailService: failSvc,
        recordRegistrationConsent: async () => {},
      },
    });

    const res = await request(app).post("/api/v1/auth/register").send({
      fullName: "Reg Test",
      email: "regtest@example.org",
      password: "StrongPassword1!",
      acceptTerms: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.emailDelivery).toEqual({
      delivered: false,
      provider: "smtp_error",
    });
    expect(JSON.stringify(res.body)).not.toMatch(/SMTP down|super-secret-smtp-pass|verify-email\?token=/i);
  });

  it("verifies SMTP connectivity safely and surfaces sanitized EAUTH error codes", async () => {
    const okSvc = new SmtpEmailService({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: "sender@example.org",
      pass: "super-secret-smtp-pass",
      from: "SOCIALSYNC <sender@example.org>",
      clientUrl: "http://localhost:3000",
      transport: {
        sendMail: vi.fn(),
        verify: vi.fn().mockResolvedValue(true),
      },
    });
    expect(await okSvc.verifyConnection()).toEqual({ ok: true });

    const authFailErr = Object.assign(new Error("Invalid login: super-secret-smtp-pass"), {
      code: "EAUTH",
      responseCode: 535,
    });
    const failSvc = new SmtpEmailService({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: "sender@example.org",
      pass: "super-secret-smtp-pass",
      from: "SOCIALSYNC <sender@example.org>",
      clientUrl: "http://localhost:3000",
      transport: {
        sendMail: vi.fn(),
        verify: vi.fn().mockRejectedValue(authFailErr),
      },
    });
    const verifyRes = await failSvc.verifyConnection();
    expect(verifyRes).toEqual({ ok: false, errCode: "EAUTH", responseCode: 535 });
    expect(JSON.stringify(verifyRes)).not.toContain("super-secret-smtp-pass");
  });

  it("keeps development email outbox unmounted when EMAIL_PROVIDER=smtp", async () => {
    const app = createApp({
      env: {
        NODE_ENV: "development",
        corsAllowedOrigins: ["http://localhost:3000"],
        LOG_LEVEL: "silent",
        RATE_LIMIT_WINDOW_MS: 60_000,
        RATE_LIMIT_MAX_REQUESTS: 500,
        JWT_ACCESS_SECRET: "smtp-dev-test-jwt-secret-at-least-32-chars!!",
        JWT_ACCESS_EXPIRES_IN: "15m",
        JWT_ISSUER: "socialsync-api",
        JWT_AUDIENCE: "socialsync-web",
        refreshTokenTtlMs: 7 * 24 * 3_600_000,
        BCRYPT_ROUNDS: 4,
        COOKIE_NAME: "socialsync_refresh",
        CSRF_COOKIE_NAME: "socialsync_csrf",
        CSRF_SECRET: "smtp-dev-test-csrf-secret-at-least-32-chars!",
        COOKIE_SECURE: false,
        COOKIE_SAME_SITE: "lax",
        REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
        passwordResetTtlMs: 20 * 60_000,
        emailVerificationTtlMs: 24 * 3_600_000,
        AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
        AUTH_RATE_LIMIT_MAX_REQUESTS: 100,
        EMAIL_PROVIDER: "smtp",
        ENABLE_DEV_EMAIL_OUTBOX: true,
      },
      authDeps: {
        repo: createStubRepo(),
        emailService: makeService(vi.fn().mockResolvedValue({ accepted: ["a@b.org"] })),
      },
    });

    const res = await request(app).get(
      "/api/v1/dev/email-outbox?email=a@b.org&purpose=email_verification"
    );
    expect(res.status).toBe(404);
  });
});
