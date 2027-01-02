import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  AuditLog,
  NGOProfile,
  User,
  VolunteerOpportunity,
  VolunteerProfile,
  VolunteerRegistration,
  VolunteerShift,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 2 — Volunteer Registration Mode (Option C, isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_vol_mode_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "vol-mode-it-jwt-secret-at-least-32-chars-long!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "vol-mode-it-csrf-secret-at-least-32-chars-long!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
    };

    const app = createApp({ env });

    async function createTestUser(role: string, tag: string) {
      const user = await User.create({
        fullName: `Test ${tag}`,
        email: `${tag.toLowerCase()}.${crypto.randomBytes(3).toString("hex")}@example.com`,
        passwordHash: "$2b$04$abcdefghijklmnopqrstuv12345678901234567890123456789012",
        role,
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        isDeleted: false,
      });
      const signed = signAccessToken(
        { userId: user._id.toHexString(), tokenVersion: user.tokenVersion },
        env
      );
      return { user, auth: `Bearer ${signed.token}` };
    }

    async function createVerifiedNgo(ownerAuth: string, modAuth: string, regNo: string, name: string) {
      const ngoRes = await request(app)
        .post("/api/v1/ngos")
        .set("Authorization", ownerAuth)
        .send({
          organizationName: name,
          registrationNumber: regNo,
          description: `${name} providing verified community services.`,
          focusAreas: ["HEALTHCARE"],
          address: { line1: "1 Main St", city: "Pune", state: "MH", country: "India" },
          contactEmail: `${regNo.toLowerCase()}@example.org`,
        });
      expect(ngoRes.status).toBe(201);
      const ngoId = ngoRes.body.data.ngo.id as string;

      const verifyRes = await request(app)
        .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
        .set("Authorization", modAuth)
        .send({ decision: "VERIFIED", notes: "Documents verified." });
      expect(verifyRes.status).toBe(200);
      return ngoId;
    }

    async function createOpportunityWithShift(
      ownerAuth: string,
      ngoId: string,
      opts: {
        title: string;
        registrationMode?: "INSTANT_CONFIRMATION" | "NGO_APPROVAL_REQUIRED";
        maxCapacity?: number;
      }
    ) {
      const oppRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/opportunities`)
        .set("Authorization", ownerAuth)
        .send({
          title: opts.title,
          description: "Help coordinate field logistics and beneficiary support.",
          requiredSkills: ["logistics"],
          location: { city: "Pune", state: "MH", country: "India", isRemote: false },
          requiredVolunteers: 5,
          status: "OPEN",
          ...(opts.registrationMode ? { registrationMode: opts.registrationMode } : {}),
        });
      expect(oppRes.status).toBe(201);
      const opp = oppRes.body.data.opportunity as { _id: string; registrationMode: string };

      const shiftRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/opportunities/${opp._id}/shifts`)
        .set("Authorization", ownerAuth)
        .send({
          title: `${opts.title} Shift`,
          startTime: new Date(Date.now() + 86_400_000).toISOString(),
          endTime: new Date(Date.now() + 90_000_000).toISOString(),
          location: "Community Center",
          maxCapacity: opts.maxCapacity ?? 2,
        });
      expect(shiftRes.status).toBe(201);
      const shiftId = shiftRes.body.data.shift._id as string;

      return { oppId: opp._id, shiftId, registrationMode: opp.registrationMode };
    }

    let dbVerifiedFresh = false;
    beforeAll(async () => {
      await mongoose.connect(uri, { autoCreate: false, autoIndex: false });
      const dbs = await mongoose.connection.db!.admin().listDatabases({ nameOnly: true });
      if (dbs.databases.some((d) => d.name === dbName)) {
        throw new Error(`Refusing to touch pre-existing database ${dbName}`);
      }
      dbVerifiedFresh = true;
      for (const Model of ALL_MODELS) {
        await Model.createCollection();
        await Model.createIndexes();
      }
    }, 30_000);

    afterAll(async () => {
      if (
        dbVerifiedFresh &&
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === dbName
      ) {
        await mongoose.connection.db?.dropDatabase();
      }
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    }, 30_000);

    it("A. INSTANT_CONFIRMATION: auto-approves, increments confirmedCount, records audit without approvedBy, handles duplicates, attendance, and withdrawal", async () => {
      const owner = await createTestUser("NGO_ADMIN", "ownerInst");
      const mod = await createTestUser("MODERATOR", "modInst");
      const vol = await createTestUser("VOLUNTEER", "volInst");

      await VolunteerProfile.create({
        userId: vol.user._id,
        skills: ["logistics"],
        interests: ["relief"],
        availability: [{ dayOfWeek: 1, startTime: "09:00", endTime: "13:00" }],
        preferredLocation: { city: "Pune", state: "MH", country: "India", remoteAvailable: false },
        experienceYears: 1,
        isProfileComplete: true,
        isPublicDirectoryVisible: false,
        totalVerifiedHours: 0,
      });

      const ngoId = await createVerifiedNgo(owner.auth, mod.auth, "REG-INST-001", "Instant Aid NGO");
      const { oppId, shiftId, registrationMode } = await createOpportunityWithShift(
        owner.auth,
        ngoId,
        { title: "Food Kit Packing", registrationMode: "INSTANT_CONFIRMATION", maxCapacity: 2 }
      );
      expect(registrationMode).toBe("INSTANT_CONFIRMATION");

      const regRes = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol.auth);
      expect(regRes.status).toBe(201);
      const reg = regRes.body.data.registration;
      expect(reg.status).toBe("APPROVED");
      expect(reg.approvedAt).toBeTruthy();
      expect(reg.approvedBy).toBeUndefined();

      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(1);

      const audit = await AuditLog.findOne({
        action: "VOLUNTEER_REGISTERED",
        entityId: new mongoose.Types.ObjectId(reg._id),
      }).lean();
      expect(audit?.metadata).toMatchObject({
        shiftId,
        registrationMode: "INSTANT_CONFIRMATION",
        status: "APPROVED",
      });

      // Duplicate registration rejected without changing confirmedCount
      const dupRes = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol.auth);
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.code).toBe("DUPLICATE_KEY");
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(1);

      // Attendance eligible & leaves confirmedCount unchanged
      const attRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/registrations/${reg._id}/attendance`)
        .set("Authorization", owner.auth)
        .send({ status: "PRESENT", hoursLogged: 3 });
      expect(attRes.status).toBe(201);
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(1);
      expect((await VolunteerProfile.findOne({ userId: vol.user._id }).lean())?.totalVerifiedHours).toBe(3);

      // Withdrawal decrements confirmedCount
      const withdrawRes = await request(app)
        .post(`/api/v1/volunteers/me/registrations/${reg._id}/withdraw`)
        .set("Authorization", vol.auth);
      expect(withdrawRes.status).toBe(200);
      expect(withdrawRes.body.data.registration.status).toBe("WITHDRAWN");
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(0);
    });

    it("B. NGO_APPROVAL_REQUIRED: creates PENDING without taking capacity, blocks duplicates & premature attendance, supports human approve/reject & withdrawals", async () => {
      const owner = await createTestUser("NGO_ADMIN", "ownerAppr");
      const mod = await createTestUser("MODERATOR", "modAppr");
      const vol1 = await createTestUser("VOLUNTEER", "volAppr1");
      const vol2 = await createTestUser("VOLUNTEER", "volAppr2");
      const vol3 = await createTestUser("VOLUNTEER", "volAppr3");

      const ngoId = await createVerifiedNgo(owner.auth, mod.auth, "REG-APPR-001", "Medical Aid NGO");
      const { oppId, shiftId, registrationMode } = await createOpportunityWithShift(
        owner.auth,
        ngoId,
        { title: "Field Triage Camp", registrationMode: "NGO_APPROVAL_REQUIRED", maxCapacity: 2 }
      );
      expect(registrationMode).toBe("NGO_APPROVAL_REQUIRED");

      // Register vol1 -> PENDING, no capacity taken, no approvedAt/approvedBy
      const r1 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol1.auth);
      expect(r1.status).toBe(201);
      const reg1 = r1.body.data.registration;
      expect(reg1.status).toBe("PENDING");
      expect(reg1.approvedAt).toBeUndefined();
      expect(reg1.approvedBy).toBeUndefined();
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(0);

      const audit = await AuditLog.findOne({
        action: "VOLUNTEER_REGISTERED",
        entityId: new mongoose.Types.ObjectId(reg1._id),
      }).lean();
      expect(audit?.metadata).toMatchObject({
        shiftId,
        registrationMode: "NGO_APPROVAL_REQUIRED",
        status: "PENDING",
      });

      // Duplicate PENDING blocked
      const dup = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol1.auth);
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe("DUPLICATE_KEY");

      // Attendance on PENDING blocked
      const prematureAtt = await request(app)
        .post(`/api/v1/ngos/${ngoId}/registrations/${reg1._id}/attendance`)
        .set("Authorization", owner.auth)
        .send({ status: "PRESENT", hoursLogged: 2 });
      expect(prematureAtt.status).toBe(409);

      // Approve vol1 -> APPROVED, confirmedCount = 1, approvedBy & approvedAt set
      const approveRes = await request(app)
        .patch(`/api/v1/ngos/${ngoId}/registrations/${reg1._id}`)
        .set("Authorization", owner.auth)
        .send({ status: "APPROVED" });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.registration.status).toBe("APPROVED");
      expect(approveRes.body.data.registration.approvedBy).toBe(owner.user._id.toHexString());
      expect(approveRes.body.data.registration.approvedAt).toBeTruthy();
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(1);

      // Approve withdrawal decrements confirmedCount back to 0
      const w1 = await request(app)
        .post(`/api/v1/volunteers/me/registrations/${reg1._id}/withdraw`)
        .set("Authorization", vol1.auth);
      expect(w1.status).toBe(200);
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(0);

      // vol2 registers PENDING, gets REJECTED -> confirmedCount stays 0, can re-apply
      const r2 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol2.auth);
      expect(r2.status).toBe(201);
      const reg2Id = r2.body.data.registration._id as string;

      const rej2 = await request(app)
        .patch(`/api/v1/ngos/${ngoId}/registrations/${reg2Id}`)
        .set("Authorization", owner.auth)
        .send({ status: "REJECTED", reason: "Schedule mismatch" });
      expect(rej2.status).toBe(200);
      expect(rej2.body.data.registration.status).toBe("REJECTED");
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(0);

      const reapply2 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol2.auth);
      expect(reapply2.status).toBe(201);
      expect(reapply2.body.data.registration.status).toBe("PENDING");

      // vol3 registers PENDING and withdraws while PENDING -> confirmedCount stays 0
      const r3 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol3.auth);
      expect(r3.status).toBe(201);
      const w3 = await request(app)
        .post(`/api/v1/volunteers/me/registrations/${r3.body.data.registration._id}/withdraw`)
        .set("Authorization", vol3.auth);
      expect(w3.status).toBe(200);
      expect((await VolunteerShift.findById(shiftId).lean())?.confirmedCount).toBe(0);
    });

    it("C. Concurrency & capacity: enforces maxCapacity strictly for both instant registrations and concurrent NGO approvals", async () => {
      const owner = await createTestUser("NGO_ADMIN", "ownerRace");
      const mod = await createTestUser("MODERATOR", "modRace");
      const v1 = await createTestUser("VOLUNTEER", "volRace1");
      const v2 = await createTestUser("VOLUNTEER", "volRace2");
      const v3 = await createTestUser("VOLUNTEER", "volRace3");
      const v4 = await createTestUser("VOLUNTEER", "volRace4");

      const ngoId = await createVerifiedNgo(owner.auth, mod.auth, "REG-RACE-001", "Race Test NGO");

      // Concurrent instant registrations on maxCapacity: 1
      const inst = await createOpportunityWithShift(owner.auth, ngoId, {
        title: "Instant Race Drive",
        registrationMode: "INSTANT_CONFIRMATION",
        maxCapacity: 1,
      });
      const [ir1, ir2] = await Promise.all([
        request(app)
          .post(`/api/v1/opportunities/${inst.oppId}/shifts/${inst.shiftId}/register`)
          .set("Authorization", v1.auth),
        request(app)
          .post(`/api/v1/opportunities/${inst.oppId}/shifts/${inst.shiftId}/register`)
          .set("Authorization", v2.auth),
      ]);
      expect([ir1.status, ir2.status].sort()).toEqual([201, 409]);
      expect((await VolunteerShift.findById(inst.shiftId).lean())?.confirmedCount).toBe(1);
      expect(await VolunteerRegistration.countDocuments({ shiftId: inst.shiftId, status: "APPROVED" })).toBe(1);

      // Concurrent approvals of two PENDING applicants on maxCapacity: 1
      const appr = await createOpportunityWithShift(owner.auth, ngoId, {
        title: "Approval Race Drive",
        registrationMode: "NGO_APPROVAL_REQUIRED",
        maxCapacity: 1,
      });
      const pr1 = await request(app)
        .post(`/api/v1/opportunities/${appr.oppId}/shifts/${appr.shiftId}/register`)
        .set("Authorization", v3.auth);
      const pr2 = await request(app)
        .post(`/api/v1/opportunities/${appr.oppId}/shifts/${appr.shiftId}/register`)
        .set("Authorization", v4.auth);
      expect(pr1.status).toBe(201);
      expect(pr2.status).toBe(201);
      expect((await VolunteerShift.findById(appr.shiftId).lean())?.confirmedCount).toBe(0);

      const [ar1, ar2] = await Promise.all([
        request(app)
          .patch(`/api/v1/ngos/${ngoId}/registrations/${pr1.body.data.registration._id}`)
          .set("Authorization", owner.auth)
          .send({ status: "APPROVED" }),
        request(app)
          .patch(`/api/v1/ngos/${ngoId}/registrations/${pr2.body.data.registration._id}`)
          .set("Authorization", owner.auth)
          .send({ status: "APPROVED" }),
      ]);
      expect([ar1.status, ar2.status].sort()).toEqual([200, 409]);
      expect((await VolunteerShift.findById(appr.shiftId).lean())?.confirmedCount).toBe(1);
      expect(await VolunteerRegistration.countDocuments({ shiftId: appr.shiftId, status: "APPROVED" })).toBe(1);
      expect(await VolunteerRegistration.countDocuments({ shiftId: appr.shiftId, status: "PENDING" })).toBe(1);
    });

    it("D. NGO verification: rejects PENDING, REJECTED, SUSPENDED, and deleted NGOs; accepts VERIFIED non-deleted NGO", async () => {
      const vol = await createTestUser("VOLUNTEER", "volVer");
      const owner = await createTestUser("NGO_ADMIN", "ownerVer");

      const statuses: Array<{ verificationStatus: "PENDING" | "REJECTED" | "SUSPENDED" | "VERIFIED"; isDeleted: boolean; expectedStatus: number; expectedCode?: string }> = [
        { verificationStatus: "PENDING", isDeleted: false, expectedStatus: 403, expectedCode: "NGO_NOT_VERIFIED" },
        { verificationStatus: "REJECTED", isDeleted: false, expectedStatus: 403, expectedCode: "NGO_NOT_VERIFIED" },
        { verificationStatus: "SUSPENDED", isDeleted: false, expectedStatus: 403, expectedCode: "NGO_NOT_VERIFIED" },
        { verificationStatus: "VERIFIED", isDeleted: true, expectedStatus: 404, expectedCode: "NOT_FOUND" },
        { verificationStatus: "VERIFIED", isDeleted: false, expectedStatus: 201 },
      ];

      for (let i = 0; i < statuses.length; i += 1) {
        const scenario = statuses[i];
        const ngo = await NGOProfile.create({
          adminUserId: owner.user._id,
          organizationName: `Verification Test NGO ${i}`,
          registrationNumber: `REG-VER-${i}`,
          description: "Testing verification gating on volunteer registrations.",
          focusAreas: ["EDUCATION"],
          address: { line1: "1 St", city: "Pune", state: "MH", country: "India" },
          contactEmail: `ver${i}@example.org`,
          verificationStatus: scenario.verificationStatus,
          isDeleted: scenario.isDeleted,
        });
        const opp = await VolunteerOpportunity.create({
          ngoProfileId: ngo._id,
          title: `Opportunity ${i}`,
          description: "Open role for verification test scenario.",
          requiredSkills: [],
          location: { city: "Pune", state: "MH", country: "India", isRemote: false },
          requiredVolunteers: 5,
          status: "OPEN",
          registrationMode: "INSTANT_CONFIRMATION",
        });
        const shift = await VolunteerShift.create({
          opportunityId: opp._id,
          ngoProfileId: ngo._id,
          title: `Shift ${i}`,
          startTime: new Date(Date.now() + 86_400_000),
          endTime: new Date(Date.now() + 90_000_000),
          location: "Hall",
          maxCapacity: 5,
          confirmedCount: 0,
          status: "SCHEDULED",
        });

        const res = await request(app)
          .post(`/api/v1/opportunities/${opp._id}/shifts/${shift._id}/register`)
          .set("Authorization", vol.auth);

        expect(res.status).toBe(scenario.expectedStatus);
        if (scenario.expectedCode) {
          expect(res.body.code).toBe(scenario.expectedCode);
        }
        if (scenario.expectedStatus !== 201) {
          expect((await VolunteerShift.findById(shift._id).lean())?.confirmedCount).toBe(0);
          expect(await VolunteerRegistration.countDocuments({ shiftId: shift._id })).toBe(0);
        }
      }
    });

    it("E. Legacy compatibility: opportunity without registrationMode defaults to INSTANT_CONFIRMATION and existing explicit statuses remain readable", async () => {
      const owner = await createTestUser("NGO_ADMIN", "ownerLeg");
      const mod = await createTestUser("MODERATOR", "modLeg");
      const vol = await createTestUser("VOLUNTEER", "volLeg");

      const ngoId = await createVerifiedNgo(owner.auth, mod.auth, "REG-LEG-001", "Legacy NGO");
      const ngoObjId = new mongoose.Types.ObjectId(ngoId);

      // Insert raw opportunity document WITHOUT registrationMode field
      const rawInsert = await VolunteerOpportunity.collection.insertOne({
        ngoProfileId: ngoObjId,
        title: "Legacy Opportunity",
        description: "Legacy record created before registrationMode existed.",
        requiredSkills: [],
        location: { city: "Pune", state: "MH", country: "India", isRemote: false },
        requiredVolunteers: 5,
        status: "OPEN",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const oppId = rawInsert.insertedId.toString();

      const shift = await VolunteerShift.create({
        opportunityId: rawInsert.insertedId,
        ngoProfileId: ngoObjId,
        title: "Legacy Shift",
        startTime: new Date(Date.now() + 86_400_000),
        endTime: new Date(Date.now() + 90_000_000),
        location: "Legacy Hall",
        maxCapacity: 3,
        confirmedCount: 0,
        status: "SCHEDULED",
      });

      const res = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shift._id}/register`)
        .set("Authorization", vol.auth);
      expect(res.status).toBe(201);
      expect(res.body.data.registration.status).toBe("APPROVED");
      expect((await VolunteerShift.findById(shift._id).lean())?.confirmedCount).toBe(1);

      // Read back explicit legacy statuses
      await VolunteerRegistration.collection.insertMany([
        {
          volunteerUserId: vol.user._id,
          opportunityId: rawInsert.insertedId,
          shiftId: new mongoose.Types.ObjectId(),
          ngoProfileId: ngoObjId,
          applicationDate: new Date(),
          status: "COMPLETED",
        },
        {
          volunteerUserId: vol.user._id,
          opportunityId: rawInsert.insertedId,
          shiftId: new mongoose.Types.ObjectId(),
          ngoProfileId: ngoObjId,
          applicationDate: new Date(),
          status: "NO_SHOW",
        },
      ]);

      const myRegs = await request(app)
        .get("/api/v1/volunteers/me/registrations")
        .set("Authorization", vol.auth);
      expect(myRegs.status).toBe(200);
      const statuses = (myRegs.body.data.items as Array<{ status: string }>).map((r) => r.status);
      expect(statuses).toContain("APPROVED");
      expect(statuses).toContain("COMPLETED");
      expect(statuses).toContain("NO_SHOW");
    });

    it("F. Security & terminal states: rejects initialStatus, blocks cross-NGO/unauthorized management, and blocks transitions out of COMPLETED and NO_SHOW", async () => {
      const ownerA = await createTestUser("NGO_ADMIN", "ownerSecA");
      const ownerB = await createTestUser("NGO_ADMIN", "ownerSecB");
      const mod = await createTestUser("MODERATOR", "modSec");
      const donor = await createTestUser("DONOR", "donorSec");
      const vol1 = await createTestUser("VOLUNTEER", "volSec1");
      const vol2 = await createTestUser("VOLUNTEER", "volSec2");

      const ngoA = await createVerifiedNgo(ownerA.auth, mod.auth, "REG-SECA-001", "Sec NGO A");
      await createVerifiedNgo(ownerB.auth, mod.auth, "REG-SECB-001", "Sec NGO B");
      const ngoB = (await NGOProfile.findOne({ registrationNumber: "REG-SECB-001" }).lean())!._id.toHexString();

      const { oppId, shiftId } = await createOpportunityWithShift(ownerA.auth, ngoA, {
        title: "Security Camp",
        registrationMode: "NGO_APPROVAL_REQUIRED",
        maxCapacity: 5,
      });

      // Client-supplied initialStatus rejected
      for (const badBody of [{ initialStatus: "APPROVED" }, { initialStatus: "PENDING" }]) {
        const res = await request(app)
          .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
          .set("Authorization", vol1.auth)
          .send(badBody);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe("VALIDATION_ERROR");
      }

      // Donor cannot register as volunteer
      const donorReg = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", donor.auth);
      expect(donorReg.status).toBe(403);

      // Valid PENDING registration for vol1 & vol2
      const r1 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol1.auth);
      const r2 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol2.auth);
      const reg1Id = r1.body.data.registration._id as string;
      const reg2Id = r2.body.data.registration._id as string;

      // Volunteer cannot approve own registration
      const volSelf = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
        .set("Authorization", vol1.auth)
        .send({ status: "APPROVED" });
      expect(volSelf.status).toBe(404);

      // Donor cannot manage registrations
      const donorManage = await request(app)
        .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
        .set("Authorization", donor.auth)
        .send({ status: "APPROVED" });
      expect(donorManage.status).toBe(404);

      // NGO-B cannot approve NGO-A registration
      const crossNgo = await request(app)
        .patch(`/api/v1/ngos/${ngoB}/registrations/${reg1Id}`)
        .set("Authorization", ownerB.auth)
        .send({ status: "APPROVED" });
      expect(crossNgo.status).toBe(404);

      // Approve both, transition reg1 -> COMPLETED and reg2 -> NO_SHOW
      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
            .set("Authorization", ownerA.auth)
            .send({ status: "APPROVED" })
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoA}/registrations/${reg2Id}`)
            .set("Authorization", ownerA.auth)
            .send({ status: "APPROVED" })
        ).status
      ).toBe(200);

      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoA}/registrations/${reg1Id}`)
            .set("Authorization", ownerA.auth)
            .send({ status: "COMPLETED" })
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoA}/registrations/${reg2Id}`)
            .set("Authorization", ownerA.auth)
            .send({ status: "NO_SHOW" })
        ).status
      ).toBe(200);

      // Transitions out of COMPLETED and NO_SHOW must fail with 409 CONFLICT
      for (const [regId, badNext] of [
        [reg1Id, "APPROVED"],
        [reg1Id, "REJECTED"],
        [reg2Id, "APPROVED"],
        [reg2Id, "REJECTED"],
      ] as const) {
        const res = await request(app)
          .patch(`/api/v1/ngos/${ngoA}/registrations/${regId}`)
          .set("Authorization", ownerA.auth)
          .send({ status: badNext });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("CONFLICT");
      }
    });
  }
);
