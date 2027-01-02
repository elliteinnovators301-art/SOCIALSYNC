import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  createBeneficiaryConsentSchema,
  createConsentSchema,
  listCampaignConsentsQuerySchema,
} from "../../src/validators/finance.validators";

const testEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 1000,
  JWT_ACCESS_SECRET: "stage3-consent-unit-jwt-secret-at-least-32-chars!!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-web",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "ss_refresh",
  CSRF_COOKIE_NAME: "ss_csrf",
  CSRF_SECRET: "stage3-consent-unit-csrf-secret-at-least-32-chars!",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
  passwordResetTtlMs: 3_600_000,
  emailVerificationTtlMs: 86_400_000,
  AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
  AUTH_RATE_LIMIT_MAX_REQUESTS: 100,
  EMAIL_PROVIDER: "disabled" as const,
};

describe("Module 6 Stage 3 — Consent Validators & Route Auth Unit Tests", () => {
  it("validates listCampaignConsentsQuerySchema strictly", () => {
    expect(
      listCampaignConsentsQuerySchema.safeParse({
        page: "1",
        limit: "10",
        consentType: "BENEFICIARY_STORY_PUBLICATION",
        status: "GRANTED",
      }).success
    ).toBe(true);

    expect(
      listCampaignConsentsQuerySchema.safeParse({
        consentType: "NOT_A_CONSENT_TYPE",
      }).success
    ).toBe(false);

    expect(
      listCampaignConsentsQuerySchema.safeParse({
        status: "REVOKED",
      }).success
    ).toBe(false);

    expect(
      listCampaignConsentsQuerySchema.safeParse({
        extraKey: "unexpected",
      }).success
    ).toBe(false);
  });

  it("rejects invalid consent categories, statuses, and unknown fields on write schemas", () => {
    expect(
      createConsentSchema.safeParse({
        consentType: "INVALID_TYPE",
        status: "GRANTED",
      }).success
    ).toBe(false);

    expect(
      createConsentSchema.safeParse({
        consentType: "COMMUNICATIONS",
        status: "GRANTED",
        userId: "507f1f77bcf86cd799439011",
      }).success
    ).toBe(false);

    expect(
      createBeneficiaryConsentSchema.safeParse({
        consentType: "BENEFICIARY_STORY_PUBLICATION",
        status: "GRANTED",
      }).success
    ).toBe(false);
  });

  it("requires authentication on GET /api/v1/consents/campaign/:campaignId", async () => {
    const app = createApp({ env: testEnv });
    const res = await request(app).get(
      "/api/v1/consents/campaign/507f1f77bcf86cd799439011"
    );
    expect(res.status).toBe(401);
  });
});
