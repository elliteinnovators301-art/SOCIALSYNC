import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { ALL_MODELS, AuditLog, User } from "../../src/models";
import { getEffectiveCsrfCookieName } from "../../src/services/csrf.service";
import { hashPassword, verifyPassword } from "../../src/services/password.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 2 — Profile update & change password (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_auth_acct_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "stage2-auth-it-jwt-secret-at-least-32-chars-long!!!",
      JWT_ACCESS_EXPIRES_IN: "15m",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "stage2-auth-it-csrf-secret-at-least-32-chars-long!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
    };

    const app = createApp({ env });

    beforeAll(async () => {
      await mongoose.connect(uri);
      await Promise.all(ALL_MODELS.map((m) => m.init()));
    });

    afterAll(async () => {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) {
        await mongoose.connection.dropDatabase();
      }
      await mongoose.disconnect();
    });

    it("persists profile updates, atomically changes password, revokes sessions, bumps tokenVersion, and writes AuditLog entries", async () => {
      const oldPassword = "OldMongoPassword1!";
      const newPassword = "NewMongoPassword2@";
      const user = await User.create({
        fullName: "Meera Nair",
        email: `meera.${crypto.randomBytes(3).toString("hex")}@example.org`,
        passwordHash: await hashPassword(oldPassword, 4),
        role: "DONOR",
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
      });

      const login = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: user.email, password: oldPassword });
      expect(login.status).toBe(200);
      const token = login.body.data.accessToken as string;
      const loginCookies = login.headers["set-cookie"] as unknown as string[];
      const csrfCookie = loginCookies.find((c) =>
        c.startsWith(`${getEffectiveCsrfCookieName(env)}=`)
      )!;
      const csrfToken = decodeURIComponent(csrfCookie.split(";")[0].split("=")[1]);

      // Profile update persists in MongoDB
      const patch = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .send({
          fullName: "Meera S. Nair",
          phone: "+91 9999988888",
          avatarUrl: "https://example.org/meera.png",
          location: { city: "Kochi", state: "Kerala", country: "India" },
        });
      expect(patch.status).toBe(200);
      expect(patch.body.data.user.fullName).toBe("Meera S. Nair");

      const afterProfile = await User.findById(user._id).lean();
      expect(afterProfile?.fullName).toBe("Meera S. Nair");
      expect(afterProfile?.location?.city).toBe("Kochi");

      // Nested location partial update preserves state/country; empty string clears city & avatarUrl.
      const partialLoc = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .send({ location: { city: "Thrissur" } });
      expect(partialLoc.status).toBe(200);
      expect(partialLoc.body.data.user.location).toMatchObject({
        city: "Thrissur",
        state: "Kerala",
        country: "India",
      });

      const clearFields = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .send({ avatarUrl: "", location: { city: "" } });
      expect(clearFields.status).toBe(200);
      expect(clearFields.body.data.user.avatarUrl).toBeUndefined();
      expect(clearFields.body.data.user.location?.city).toBeUndefined();
      expect(clearFields.body.data.user.location?.state).toBe("Kerala");
      expect(clearFields.body.data.user.location?.country).toBe("India");

      const afterClear = await User.findById(user._id).lean();
      expect(afterClear?.avatarUrl).toBeUndefined();
      expect(afterClear?.location?.city).toBeUndefined();
      expect(afterClear?.location?.state).toBe("Kerala");

      // Protected field attempt blocked
      const badPatch = await request(app)
        .patch("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .send({ role: "PLATFORM_ADMIN" });
      expect(badPatch.status).toBe(400);

      // Change password persists atomically & clears sessions + bumps tokenVersion
      const change = await request(app)
        .post("/api/v1/auth/change-password")
        .set("Authorization", `Bearer ${token}`)
        .send({ currentPassword: oldPassword, newPassword });
      expect(change.status).toBe(200);

      const afterPw = await User.findById(user._id)
        .select("+passwordHash +refreshSessions")
        .lean();
      expect(afterPw?.tokenVersion).toBe(2);
      expect(afterPw?.refreshSessions).toHaveLength(0);
      expect(await verifyPassword(newPassword, afterPw!.passwordHash)).toBe(true);

      // Old access token rejected
      const staleMe = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`);
      expect(staleMe.status).toBe(401);

      // Old refresh cookie rejected on real MongoDB (403 CSRF session revoked or 401)
      const staleRefresh = await request(app)
        .post("/api/v1/auth/refresh")
        .set("Origin", "http://localhost:3000")
        .set("Cookie", loginCookies.map((c) => c.split(";")[0]))
        .set("X-CSRF-Token", csrfToken);
      expect([401, 403]).toContain(staleRefresh.status);

      // Real AuditLog documents persisted without secrets
      const audits = await AuditLog.find({ actorUserId: user._id }).lean();
      const actions = audits.map((a) => a.action);
      expect(actions).toContain("USER_PROFILE_UPDATED");
      expect(actions).toContain("USER_PASSWORD_CHANGED");
      expect(JSON.stringify(audits)).not.toContain(oldPassword);
      expect(JSON.stringify(audits)).not.toContain(newPassword);
    });

    it("enforces CAS on concurrent password changes in real MongoDB", async () => {
      const basePassword = "RaceBasePassword1!";
      const raceA = "RaceWinnerPassA1@";
      const raceB = "RaceWinnerPassB2@";

      const user = await User.create({
        fullName: "Race Tester",
        email: `race.${crypto.randomBytes(3).toString("hex")}@example.org`,
        passwordHash: await hashPassword(basePassword, 4),
        role: "DONOR",
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
      });

      const login = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: user.email, password: basePassword });
      expect(login.status).toBe(200);
      const token = login.body.data.accessToken as string;

      const [resA, resB] = await Promise.all([
        request(app)
          .post("/api/v1/auth/change-password")
          .set("Authorization", `Bearer ${token}`)
          .send({ currentPassword: basePassword, newPassword: raceA }),
        request(app)
          .post("/api/v1/auth/change-password")
          .set("Authorization", `Bearer ${token}`)
          .send({ currentPassword: basePassword, newPassword: raceB }),
      ]);

      const sorted = [resA.status, resB.status].sort((a, b) => a - b);
      expect(sorted[0]).toBe(200);
      expect([400, 409]).toContain(sorted[1]);

      const after = await User.findById(user._id)
        .select("+passwordHash +refreshSessions")
        .lean();
      expect(after?.tokenVersion).toBe(2);
      expect(after?.refreshSessions).toHaveLength(0);

      const loginA = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: user.email, password: raceA });
      const loginB = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: user.email, password: raceB });
      expect([loginA.status, loginB.status].sort((a, b) => a - b)).toEqual([200, 401]);
    });
  }
);
