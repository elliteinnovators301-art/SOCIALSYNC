import request from "supertest";
import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { createApp } from "../../src/app";
import { parsePagination, paginationQuerySchema } from "../../src/utils/pagination";
import { buildUniqueSlug } from "../../src/utils/slug";
import {
  createCampaignSchema,
  createCampaignUpdateSchema,
} from "../../src/validators/campaign.validators";
import {
  createContributionSchema,
  createSandboxDonationSchema,
} from "../../src/validators/donation.validators";
import {
  createBeneficiaryConsentSchema,
  createConsentSchema,
  createExpenseSchema,
  createImpactReportSchema,
} from "../../src/validators/finance.validators";
import {
  createNgoSchema,
  updateNgoSchema,
} from "../../src/validators/ngo.validators";
import {
  createFulfillmentSchema,
  createRequirementSchema,
} from "../../src/validators/resource.validators";
import { upsertVolunteerProfileSchema } from "../../src/validators/volunteer.validators";

const oid = () => new Types.ObjectId().toHexString();

const fullEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 500,
  JWT_ACCESS_SECRET: "test-jwt-access-secret-at-least-32-chars-long!!",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_ISSUER: "socialsync-api",
  JWT_AUDIENCE: "socialsync-client",
  refreshTokenTtlMs: 7 * 24 * 3_600_000,
  BCRYPT_ROUNDS: 4,
  COOKIE_NAME: "ss_refresh",
  CSRF_COOKIE_NAME: "ss_csrf",
  CSRF_SECRET: "test-csrf-secret-at-least-32-characters-long!!",
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: "lax" as const,
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
  passwordResetTtlMs: 3_600_000,
  emailVerificationTtlMs: 86_400_000,
  AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
  AUTH_RATE_LIMIT_MAX_REQUESTS: 200,
};

describe("shared pagination and slug helpers", () => {
  it("caps pagination limit and ignores non-allowlisted sort fields", () => {
    expect(paginationQuerySchema.safeParse({ limit: 500 }).success).toBe(false);
    const parsed = parsePagination(
      { page: 2, limit: 25, sortBy: "$where", sortOrder: "asc" },
      ["createdAt", "title"],
      "createdAt",
      "desc"
    );
    expect(parsed.skip).toBe(25);
    expect(parsed.sort).toEqual({ createdAt: 1, _id: -1 });
  });

  it("generates unique URL-safe slugs", () => {
    const a = buildUniqueSlug("Clean Water Drive 2026!");
    const b = buildUniqueSlug("Clean Water Drive 2026!");
    expect(a).toMatch(/^clean-water-drive-2026-[0-9a-f]{8}$/);
    expect(a).not.toBe(b);
  });
});

describe("domain validator security boundaries", () => {
  it("rejects privileged and dangerous fields on createNgoSchema / updateNgoSchema", () => {
    const bad = createNgoSchema.safeParse({
      organizationName: "Hope Trust",
      registrationNumber: "REG-001",
      description: "Supporting communities across India.",
      address: { line1: "1 Main St", city: "Pune", state: "MH", country: "IN" },
      contactEmail: "info@hope.org",
      verificationStatus: "VERIFIED",
    });
    expect(bad.success).toBe(false);

    const xss = updateNgoSchema.safeParse({ websiteUrl: "javascript:alert(1)" });
    expect(xss.success).toBe(false);

    const empty = updateNgoSchema.safeParse({});
    expect(empty.success).toBe(false);
  });

  it("enforces campaign dates, amounts, and strict fields", () => {
    const now = new Date();
    const earlier = new Date(now.getTime() - 86_400_000);
    const bad = createCampaignSchema.safeParse({
      title: "Winter Blankets",
      summary: "Warm blankets for families in need.",
      description: "Detailed campaign description exceeding twenty characters.",
      category: "SHELTER",
      goalAmountMinor: 10000,
      location: { city: "Delhi", state: "DL", country: "IN" },
      startDate: now.toISOString(),
      endDate: earlier.toISOString(),
    });
    expect(bad.success).toBe(false);

    const badUpdate = createCampaignUpdateSchema.safeParse({
      title: "Update",
      description: "Progress update text",
      mediaUrls: ["file:///etc/passwd"],
    });
    expect(badUpdate.success).toBe(false);
  });

  it("rejects payment card data on sandbox donation schema and enforces donationId on MONETARY_SANDBOX", () => {
    const withCard = createSandboxDonationSchema.safeParse({
      amountMinor: 5000,
      cardNumber: "4111111111111111",
    });
    expect(withCard.success).toBe(false);

    const ok = createSandboxDonationSchema.safeParse({
      amountMinor: 5000,
      currency: "inr",
      isAnonymous: true,
    });
    expect(ok.success).toBe(true);

    const missingDonationId = createContributionSchema.safeParse({
      requirementId: oid(),
      contributionType: "MONETARY_SANDBOX",
      quantity: 1,
      unit: "units",
    });
    expect(missingDonationId.success).toBe(false);
  });

  it("validates volunteer availability windows", () => {
    const bad = upsertVolunteerProfileSchema.safeParse({
      skills: ["teaching"],
      availability: [{ dayOfWeek: 1, startTime: "15:00", endTime: "14:00" }],
      preferredLocation: { city: "Pune", state: "MH", country: "IN" },
    });
    expect(bad.success).toBe(false);
  });

  it("enforces requirement quantities and mutually exclusive fulfillment sources", () => {
    const badReq = createRequirementSchema.safeParse({
      category: "FOOD_KITS",
      resourceName: "Dry Ration Kits",
      unit: "kits",
      requiredQuantity: 10,
      onHandQuantity: 12,
      location: { city: "Mumbai", state: "MH", country: "IN" },
      requiredByDate: new Date().toISOString(),
    });
    expect(badReq.success).toBe(false);

    const bothSources = createFulfillmentSchema.safeParse({
      contributionId: oid(),
      resourceTransferId: oid(),
      fulfilledQuantity: 5,
      unit: "kits",
    });
    expect(bothSources.success).toBe(false);

    const noSources = createFulfillmentSchema.safeParse({
      fulfilledQuantity: 5,
      unit: "kits",
    });
    expect(noSources.success).toBe(false);
  });

  it("validates expense receipt URLs, impact report periods, and consent records", () => {
    expect(
      createExpenseSchema.safeParse({
        category: "SUPPLIES",
        amountMinor: 1000,
        description: "Purchased rations",
        expenseDate: new Date().toISOString(),
        receiptUrl: "javascript:alert(1)",
      }).success
    ).toBe(false);

    const start = new Date("2026-02-01");
    const end = new Date("2026-01-01");
    expect(
      createImpactReportSchema.safeParse({
        campaignId: oid(),
        title: "Q1 Impact",
        outcomesAchieved: "Reached 50 families with kits.",
        reportingPeriodStart: start.toISOString(),
        reportingPeriodEnd: end.toISOString(),
      }).success
    ).toBe(false);

    expect(
      createConsentSchema.safeParse({
        consentType: "DATA_PROCESSING_TERMS",
        status: "GRANTED",
      }).success
    ).toBe(true);

    expect(
      createBeneficiaryConsentSchema.safeParse({
        subjectUserId: oid(),
        consentType: "BENEFICIARY_STORY_PUBLICATION",
        status: "GRANTED",
      }).success
    ).toBe(true);
  });
});

describe("app route mounting and fail-closed defaults", () => {
  it("protects all newly wired private routes with 401 when unauthenticated", async () => {
    const app = createApp({ env: fullEnv });
    const fakeId = oid();

    const checks = [
      ["post", "/api/v1/ngos"],
      ["get", `/api/v1/ngos/${fakeId}`],
      ["get", "/api/v1/me/memberships"],
      ["post", "/api/v1/invitations/accept"],
      ["get", "/api/v1/moderation/ngos"],
      ["get", "/api/v1/admin/users"],
      ["get", "/api/v1/admin/audit-logs"],
      ["post", `/api/v1/ngos/${fakeId}/campaigns`],
      ["post", `/api/v1/campaigns/${fakeId}/donations`],
      ["get", "/api/v1/donations/me"],
      ["post", `/api/v1/moderation/donations/${fakeId}/reverse`],
      ["get", "/api/v1/volunteers/me/profile"],
      ["post", `/api/v1/ngos/${fakeId}/requirements`],
      ["get", `/api/v1/ngos/${fakeId}/expenses`],
      ["get", "/api/v1/notifications"],
      ["get", "/api/v1/consents/me"],
    ] as const;

    for (const [method, url] of checks) {
      const res = await request(app)[method](url);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(401);
    }
  });
});
