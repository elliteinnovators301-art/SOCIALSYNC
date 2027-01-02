import mongoose from "mongoose";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { VOLUNTEER_REGISTRATION_MODES } from "../../src/constants/enums";
import { VolunteerOpportunity } from "../../src/models/VolunteerOpportunity";
import { VolunteerRegistration } from "../../src/models/VolunteerRegistration";
import { signAccessToken } from "../../src/services/token.service";
import {
  createOpportunitySchema,
  registerShiftSchema,
  updateOpportunitySchema,
} from "../../src/validators/volunteer.validators";

const baseOpportunityInput = {
  title: "Community Food Drive",
  description: "Assist with sorting and distributing food kits across local centers.",
  requiredSkills: ["logistics"],
  location: {
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    isRemote: false,
  },
  requiredVolunteers: 10,
};

describe("Stage 2 — Volunteer registrationMode validators & model defaults", () => {
  it("exports the exact approved VOLUNTEER_REGISTRATION_MODES values", () => {
    expect(VOLUNTEER_REGISTRATION_MODES).toEqual([
      "INSTANT_CONFIRMATION",
      "NGO_APPROVAL_REQUIRED",
    ]);
  });

  describe("createOpportunitySchema", () => {
    it("accepts INSTANT_CONFIRMATION", () => {
      const res = createOpportunitySchema.safeParse({
        ...baseOpportunityInput,
        registrationMode: "INSTANT_CONFIRMATION",
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.registrationMode).toBe("INSTANT_CONFIRMATION");
      }
    });

    it("accepts NGO_APPROVAL_REQUIRED", () => {
      const res = createOpportunitySchema.safeParse({
        ...baseOpportunityInput,
        registrationMode: "NGO_APPROVAL_REQUIRED",
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.registrationMode).toBe("NGO_APPROVAL_REQUIRED");
      }
    });

    it("defaults registrationMode to INSTANT_CONFIRMATION when omitted", () => {
      const res = createOpportunitySchema.safeParse(baseOpportunityInput);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.registrationMode).toBe("INSTANT_CONFIRMATION");
      }
    });

    it("rejects unsupported registrationMode values", () => {
      for (const badMode of ["AUTO", "APPROVED", "PENDING", "MANUAL", ""]) {
        const res = createOpportunitySchema.safeParse({
          ...baseOpportunityInput,
          registrationMode: badMode,
        });
        expect(res.success).toBe(false);
      }
    });
  });

  describe("updateOpportunitySchema", () => {
    it("accepts INSTANT_CONFIRMATION and NGO_APPROVAL_REQUIRED", () => {
      for (const mode of VOLUNTEER_REGISTRATION_MODES) {
        const res = updateOpportunitySchema.safeParse({
          registrationMode: mode,
        });
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.data.registrationMode).toBe(mode);
        }
      }
    });

    it("allows omitting registrationMode when updating another field", () => {
      const res = updateOpportunitySchema.safeParse({ status: "CLOSED" });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.registrationMode).toBeUndefined();
      }
    });

    it("rejects unsupported registrationMode values", () => {
      for (const badMode of ["AUTO", "APPROVED", "PENDING", ""]) {
        const res = updateOpportunitySchema.safeParse({
          registrationMode: badMode,
        });
        expect(res.success).toBe(false);
      }
    });
  });

  describe("registerShiftSchema", () => {
    it("accepts an empty object or undefined body", () => {
      expect(registerShiftSchema.safeParse(undefined).success).toBe(true);
      expect(registerShiftSchema.safeParse({}).success).toBe(true);
    });

    it("rejects client-supplied initialStatus: APPROVED", () => {
      const res = registerShiftSchema.safeParse({ initialStatus: "APPROVED" });
      expect(res.success).toBe(false);
    });

    it("rejects client-supplied initialStatus: PENDING", () => {
      const res = registerShiftSchema.safeParse({ initialStatus: "PENDING" });
      expect(res.success).toBe(false);
    });

    it("rejects unexpected fields strictly", () => {
      const res = registerShiftSchema.safeParse({
        status: "APPROVED",
        approvedBy: new mongoose.Types.ObjectId().toHexString(),
      });
      expect(res.success).toBe(false);
    });
  });

  describe("Mongoose model schema defaults & enum enforcement", () => {
    it("defaults VolunteerOpportunity.registrationMode to INSTANT_CONFIRMATION and validates enum", async () => {
      const opp = new VolunteerOpportunity({
        ngoProfileId: new mongoose.Types.ObjectId(),
        title: "Medical Relief Camp",
        description: "Support field triage and patient registration.",
        requiredSkills: ["first aid"],
        location: {
          city: "Kochi",
          state: "Kerala",
          country: "India",
          isRemote: false,
        },
        requiredVolunteers: 5,
      });

      expect(opp.registrationMode).toBe("INSTANT_CONFIRMATION");
      await expect(opp.validate()).resolves.toBeUndefined();

      opp.set("registrationMode", "INVALID_MODE");
      await expect(opp.validate()).rejects.toThrow();
    });

    it("defaults VolunteerRegistration.status to PENDING", async () => {
      const reg = new VolunteerRegistration({
        volunteerUserId: new mongoose.Types.ObjectId(),
        opportunityId: new mongoose.Types.ObjectId(),
        shiftId: new mongoose.Types.ObjectId(),
        ngoProfileId: new mongoose.Types.ObjectId(),
      });

      expect(reg.status).toBe("PENDING");
      await expect(reg.validate()).resolves.toBeUndefined();
    });
  });

  describe("HTTP route validation guard (no DB)", () => {
    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 500,
      JWT_ACCESS_SECRET: "vol-mode-unit-jwt-secret-at-least-32-chars-long!",
      JWT_ACCESS_EXPIRES_IN: "15m",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 86_400_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "socialsync_refresh",
      CSRF_COOKIE_NAME: "socialsync_csrf",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 500,
    };

    const userId = new mongoose.Types.ObjectId();
    const app = createApp({
      env,
      authDeps: {
        repo: {
          findByEmailForAuth: async () => null,
          findByIdForAuth: async (id: string) =>
            id === userId.toHexString()
              ? ({
                  _id: userId,
                  fullName: "Unit Volunteer",
                  email: "vol@example.org",
                  passwordHash: "x",
                  role: "VOLUNTEER",
                  accountStatus: "ACTIVE",
                  emailVerified: true,
                  tokenVersion: 0,
                  isDeleted: false,
                } as never)
              : null,
          findByRefreshTokenHash: async () => null,
          findByPasswordResetTokenHash: async () => null,
          findByEmailVerificationTokenHash: async () => null,
          createUser: async () => {
            throw new Error("unused");
          },
          addLoginSession: async () => {},
          rotateRefreshSessionAtomically: async () => null,
          revokeSessionFamily: async () => {},
          revokeAllSessions: async () => {},
          setPasswordResetToken: async () => {},
          consumePasswordResetToken: async () => null,
          setEmailVerificationToken: async () => {},
          consumeEmailVerificationToken: async () => null,
          updateLastLogin: async () => {},
        },
      },
    });

    it("rejects client-supplied initialStatus with 400 VALIDATION_ERROR on POST .../register", async () => {
      const oppId = new mongoose.Types.ObjectId().toHexString();
      const shiftId = new mongoose.Types.ObjectId().toHexString();
      const token = signAccessToken(
        { userId: userId.toHexString(), tokenVersion: 0 },
        env
      ).token;

      for (const payload of [
        { initialStatus: "APPROVED" },
        { initialStatus: "PENDING" },
        { unexpected: true },
      ]) {
        const res = await request(app)
          .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
          .set("Authorization", `Bearer ${token}`)
          .send(payload);

        expect(res.status).toBe(400);
        expect(res.body.code).toBe("VALIDATION_ERROR");
      }
    });
  });
});
