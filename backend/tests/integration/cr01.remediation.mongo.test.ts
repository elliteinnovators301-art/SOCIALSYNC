import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  Attendance,
  NGOMembership,
  NGOProfile,
  NGORequirement,
  RequirementFulfillment,
  User,
  VolunteerOpportunity,
  VolunteerProfile,
  VolunteerRegistration,
} from "../../src/models";
import { signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "CR-01 Consolidated Remediation — Targeted Live MongoDB rs0 Regression Suite",
  () => {
    const dbName = `socialsync_cr01_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "cr01-remediation-jwt-secret-at-least-32-chars!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "cr01-remediation-csrf-secret-at-least-32-chars!!!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
    };

    const app = createApp({ env });
    let dbVerifiedFresh = false;

    async function mkUser(role: string, fullName: string, emailOverride?: string) {
      const tag = crypto.randomBytes(3).toString("hex");
      const user = await User.create({
        fullName,
        email: emailOverride ?? `${role.toLowerCase()}.${tag}@cr01.test`,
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

    async function mkNgo(ownerAuth: string, regNo: string, name: string, modAuth?: string) {
      const res = await request(app)
        .post("/api/v1/ngos")
        .set("Authorization", ownerAuth)
        .send({
          organizationName: name,
          registrationNumber: regNo,
          description: `${name} CR-01 verified organization.`,
          focusAreas: ["HEALTHCARE"],
          address: { line1: "1 Main St", city: "Pune", state: "MH", country: "India" },
          contactEmail: `${regNo.toLowerCase()}@cr01.test`,
        });
      expect(res.status).toBe(201);
      const ngoId = res.body.data.ngo.id as string;
      if (modAuth) {
        const v = await request(app)
          .post(`/api/v1/moderation/ngos/${ngoId}/verify`)
          .set("Authorization", modAuth)
          .send({ decision: "VERIFIED", notes: "Initial verification" });
        expect(v.status).toBe(200);
      }
      return ngoId;
    }

    beforeAll(async () => {
      await mongoose.connect(uri, { autoCreate: false, autoIndex: false });
      const dbs = await mongoose.connection.db!.admin().listDatabases({ nameOnly: true });
      if (dbs.databases.some((d) => d.name === dbName)) {
        throw new Error(`Refusing to touch pre-existing DB ${dbName}`);
      }
      dbVerifiedFresh = true;
      for (const M of ALL_MODELS) {
        await M.createCollection();
        await M.createIndexes();
      }
    }, 30_000);

    afterAll(async () => {
      if (
        dbVerifiedFresh &&
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === dbName
      ) {
        await mongoose.connection.dropDatabase();
      }
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    }, 30_000);

    it("M2-01/02/03: enforces full idempotency mismatch checks, requirement checks, urgency severity sort, and excludes zero shortages", async () => {
      const mod = await mkUser("MODERATOR", "CR01 Mod");
      const owner = await mkUser("NGO_ADMIN", "CR01 Owner M2");
      const donor = await mkUser("DONOR", "CR01 Donor");
      const ngoId = await mkNgo(owner.auth, "CR01-M2-1", "M2 Relief Org", mod.auth);

      // Two active campaigns
      const mkCamp = async (title: string) => {
        const c = await request(app)
          .post(`/api/v1/ngos/${ngoId}/campaigns`)
          .set("Authorization", owner.auth)
          .send({
            title,
            summary: `${title} summary description`,
            description: `${title} detailed description for CR-01 tests.`,
            category: "HEALTHCARE",
            currency: "INR",
            goalAmountMinor: 500000,
            location: { city: "Pune", state: "MH", country: "India" },
            startDate: "2027-01-01T00:00:00.000Z",
            endDate: "2027-12-31T00:00:00.000Z",
          });
        expect(c.status).toBe(201);
        const cid = c.body.data.campaign.id as string;
        await request(app).post(`/api/v1/ngos/${ngoId}/campaigns/${cid}/submit`).set("Authorization", owner.auth);
        await request(app).post(`/api/v1/moderation/campaigns/${cid}/decide`).set("Authorization", mod.auth).send({ decision: "APPROVED", notes: "Approved" });
        await request(app).post(`/api/v1/ngos/${ngoId}/campaigns/${cid}/publish`).set("Authorization", owner.auth);
        return cid;
      };
      const camp1 = await mkCamp("Camp One M2");
      const camp2 = await mkCamp("Camp Two M2");

      const mkReq = async (name: string, urgency: string, requiredQty: number, onHandQty = 0, campaignId?: string) => {
        const r = await request(app)
          .post(`/api/v1/ngos/${ngoId}/requirements`)
          .set("Authorization", owner.auth)
          .send({
            ...(campaignId ? { campaignId } : {}),
            category: "FOOD_KITS",
            resourceName: name,
            unit: "kits",
            requiredQuantity: requiredQty,
            onHandQuantity: onHandQty,
            urgency,
            location: { city: "Pune", state: "MH", country: "India" },
            requiredByDate: "2027-10-01T00:00:00.000Z",
          });
        expect(r.status).toBe(201);
        return r.body.data.requirement._id as string;
      };

      const reqCrit = await mkReq("Req Critical", "CRITICAL", 10, 0, camp1);
      await mkReq("Req High", "HIGH", 10, 0, camp1);
      await mkReq("Req Medium", "MEDIUM", 10, 0, camp1);
      await mkReq("Req Low", "LOW", 10, 0, camp1);
      const reqZeroShortage = await mkReq("Req Full OnHand", "HIGH", 10, 10, camp1);
      const reqCamp2 = await mkReq("Req Camp2", "MEDIUM", 10, 0, camp2);

      // Urgency severity sort & exclude zero shortage
      const pubReqs = await request(app).get("/api/v1/requirements?sortBy=urgency&sortOrder=desc&limit=20");
      expect(pubReqs.status).toBe(200);
      const names = pubReqs.body.data.items.map((x: { resourceName: string }) => x.resourceName);
      expect(names).not.toContain("Req Full OnHand");
      expect(names.indexOf("Req Critical")).toBeLessThan(names.indexOf("Req High"));
      expect(names.indexOf("Req High")).toBeLessThan(names.indexOf("Req Medium"));
      expect(names.indexOf("Req Medium")).toBeLessThan(names.indexOf("Req Low"));

      // Donation linked to zero-shortage/fulfilled req -> 409; wrong-campaign req -> 400
      const dZero = await request(app)
        .post(`/api/v1/campaigns/${camp1}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-idem-zero-1")
        .send({ amountMinor: 10000, currency: "INR", requirementId: reqZeroShortage });
      expect(dZero.status).toBe(409);

      const dWrongCamp = await request(app)
        .post(`/api/v1/campaigns/${camp1}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-idem-wrong-1")
        .send({ amountMinor: 10000, currency: "INR", requirementId: reqCamp2 });
      expect(dWrongCamp.status).toBe(400);

      // Valid donation + idempotent replay + parameter mismatches
      const dOk = await request(app)
        .post(`/api/v1/campaigns/${camp1}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-idem-match-1")
        .send({
          amountMinor: 20000,
          currency: "INR",
          requirementId: reqCrit,
          isAnonymous: false,
          donorMessage: "First msg",
          simulateOutcome: "SUCCEEDED",
        });
      expect(dOk.status).toBe(201);

      const dReplay = await request(app)
        .post(`/api/v1/campaigns/${camp1}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-idem-match-1")
        .send({
          amountMinor: 20000,
          currency: "INR",
          requirementId: reqCrit,
          isAnonymous: false,
          donorMessage: "First msg",
          simulateOutcome: "SUCCEEDED",
        });
      expect(dReplay.status).toBe(200);

      const dMismatchAnon = await request(app)
        .post(`/api/v1/campaigns/${camp1}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-idem-match-1")
        .send({
          amountMinor: 20000,
          currency: "INR",
          requirementId: reqCrit,
          isAnonymous: true,
          donorMessage: "First msg",
          simulateOutcome: "SUCCEEDED",
        });
      expect(dMismatchAnon.status).toBe(409);

      const dMismatchOutcome = await request(app)
        .post(`/api/v1/campaigns/${camp1}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-idem-match-1")
        .send({
          amountMinor: 20000,
          currency: "INR",
          requirementId: reqCrit,
          isAnonymous: false,
          donorMessage: "First msg",
          simulateOutcome: "FAILED",
        });
      expect(dMismatchOutcome.status).toBe(409);
    }, 30_000);

    it("M3-01..06: guards NO_SHOW attendance, prevents attendance-vs-withdraw race, enforces transition allowlist, tenant shifts, pre-profile hours & verified public filter", async () => {
      const mod = await mkUser("MODERATOR", "CR01 Mod M3");
      const ownerV = await mkUser("NGO_ADMIN", "Verified Owner M3");
      const ownerP = await mkUser("NGO_ADMIN", "Pending Owner M3");
      const vol1 = await mkUser("VOLUNTEER", "Vol One M3");
      const vol2 = await mkUser("VOLUNTEER", "Vol Two M3");
      const ngoV = await mkNgo(ownerV.auth, "CR01-M3-V", "Verified Vol Org", mod.auth);
      const ngoP = await mkNgo(ownerP.auth, "CR01-M3-P", "Pending Vol Org");

      // Unverified NGO creates OPEN opportunity -> excluded from public discovery
      const pendingOpp = await request(app)
        .post(`/api/v1/ngos/${ngoP}/opportunities`)
        .set("Authorization", ownerP.auth)
        .send({
          title: "Hidden Pending Opp",
          description: "Should not appear publicly because NGO is pending.",
          requiredSkills: ["logistics"],
          location: { city: "Pune", state: "MH", country: "India" },
          requiredVolunteers: 5,
          status: "OPEN",
        });
      expect(pendingOpp.status).toBe(201);
      const pubOpps = await request(app).get("/api/v1/opportunities?limit=20");
      expect(pubOpps.status).toBe(200);
      expect(pubOpps.body.data.items.some((o: { title: string }) => o.title === "Hidden Pending Opp")).toBe(false);
      const pubPendingDetail = await request(app).get(`/api/v1/opportunities/${pendingOpp.body.data.opportunity._id}`);
      expect(pubPendingDetail.status).toBe(404);

      // DRAFT opportunity shift visible on tenant endpoint
      const draftOpp = await request(app)
        .post(`/api/v1/ngos/${ngoV}/opportunities`)
        .set("Authorization", ownerV.auth)
        .send({
          title: "Draft Shift Opp",
          description: "Draft opportunity for testing tenant shift list.",
          requiredSkills: ["aid"],
          location: { city: "Pune", state: "MH", country: "India" },
          requiredVolunteers: 4,
          status: "DRAFT",
        });
      expect(draftOpp.status).toBe(201);
      const draftOppId = draftOpp.body.data.opportunity._id as string;
      const draftShift = await request(app)
        .post(`/api/v1/ngos/${ngoV}/opportunities/${draftOppId}/shifts`)
        .set("Authorization", ownerV.auth)
        .send({
          title: "Draft Shift 1",
          startTime: "2027-07-01T09:00:00.000Z",
          endTime: "2027-07-01T12:00:00.000Z",
          location: "Pune Center",
          maxCapacity: 5,
        });
      expect(draftShift.status).toBe(201);
      const tenantShifts = await request(app)
        .get(`/api/v1/ngos/${ngoV}/opportunities/${draftOppId}/shifts`)
        .set("Authorization", ownerV.auth);
      expect(tenantShifts.status).toBe(200);
      expect(tenantShifts.body.data.items).toHaveLength(1);

      // OPEN NGO_APPROVAL_REQUIRED opp for lifecycle/attendance/race checks
      const oppRes = await request(app)
        .post(`/api/v1/ngos/${ngoV}/opportunities`)
        .set("Authorization", ownerV.auth)
        .send({
          title: "Approval Opp M3",
          description: "Approval-mode opportunity for CR-01 checks.",
          requiredSkills: ["relief"],
          location: { city: "Pune", state: "MH", country: "India" },
          requiredVolunteers: 5,
          status: "OPEN",
          registrationMode: "NGO_APPROVAL_REQUIRED",
        });
      expect(oppRes.status).toBe(201);
      const oppId = oppRes.body.data.opportunity._id as string;
      const shRes = await request(app)
        .post(`/api/v1/ngos/${ngoV}/opportunities/${oppId}/shifts`)
        .set("Authorization", ownerV.auth)
        .send({
          title: "Shift M3",
          startTime: "2027-08-01T09:00:00.000Z",
          endTime: "2027-08-01T13:00:00.000Z",
          location: "Pune Hub",
          maxCapacity: 10,
        });
      expect(shRes.status).toBe(201);
      const shiftId = shRes.body.data.shift._id as string;

      // vol1 registers (PENDING) -> cannot jump directly to COMPLETED or NO_SHOW
      const r1 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol1.auth)
        .send({});
      expect(r1.status).toBe(201);
      const reg1Id = r1.body.data.registration._id as string;

      const badJump1 = await request(app)
        .patch(`/api/v1/ngos/${ngoV}/registrations/${reg1Id}`)
        .set("Authorization", ownerV.auth)
        .send({ status: "COMPLETED" });
      expect(badJump1.status).toBe(409);
      const badJump2 = await request(app)
        .patch(`/api/v1/ngos/${ngoV}/registrations/${reg1Id}`)
        .set("Authorization", ownerV.auth)
        .send({ status: "NO_SHOW" });
      expect(badJump2.status).toBe(409);

      // Approve -> APPROVED -> cannot transition to REJECTED; mark NO_SHOW -> attendance blocked
      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoV}/registrations/${reg1Id}`)
            .set("Authorization", ownerV.auth)
            .send({ status: "APPROVED" })
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoV}/registrations/${reg1Id}`)
            .set("Authorization", ownerV.auth)
            .send({ status: "REJECTED" })
        ).status
      ).toBe(409);
      expect(
        (
          await request(app)
            .patch(`/api/v1/ngos/${ngoV}/registrations/${reg1Id}`)
            .set("Authorization", ownerV.auth)
            .send({ status: "NO_SHOW" })
        ).status
      ).toBe(200);
      const attNoShow = await request(app)
        .post(`/api/v1/ngos/${ngoV}/registrations/${reg1Id}/attendance`)
        .set("Authorization", ownerV.auth)
        .send({ status: "PRESENT", hoursLogged: 4 });
      expect(attNoShow.status).toBe(409);

      // Pre-profile verified hours preserved when profile is created later (vol2)
      const r2 = await request(app)
        .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
        .set("Authorization", vol2.auth)
        .send({});
      const reg2Id = r2.body.data.registration._id as string;
      await request(app)
        .patch(`/api/v1/ngos/${ngoV}/registrations/${reg2Id}`)
        .set("Authorization", ownerV.auth)
        .send({ status: "APPROVED" });
      const att2 = await request(app)
        .post(`/api/v1/ngos/${ngoV}/registrations/${reg2Id}/attendance`)
        .set("Authorization", ownerV.auth)
        .send({ status: "PRESENT", hoursLogged: 3 });
      expect(att2.status).toBe(201);
      const profRes = await request(app)
        .put("/api/v1/volunteers/me/profile")
        .set("Authorization", vol2.auth)
        .send({
          skills: ["relief"],
          interests: ["community"],
          availability: [{ dayOfWeek: 6, startTime: "09:00", endTime: "13:00" }],
          preferredLocation: { city: "Pune", state: "MH", country: "India" },
          experienceYears: 1,
        });
      expect(profRes.status).toBe(200);
      const persistedProf = await VolunteerProfile.findOne({ userId: vol2.user._id }).lean();
      expect(persistedProf?.totalVerifiedHours).toBe(3);

      // Concurrent recordAttendance vs withdrawMyRegistration (5 rounds) — zero WITHDRAWN+Attendance invariant violation
      for (let i = 0; i < 5; i++) {
        const vr = await mkUser("VOLUNTEER", `Race Vol ${i}`);
        const rr = await request(app)
          .post(`/api/v1/opportunities/${oppId}/shifts/${shiftId}/register`)
          .set("Authorization", vr.auth)
          .send({});
        const rid = rr.body.data.registration._id as string;
        await request(app)
          .patch(`/api/v1/ngos/${ngoV}/registrations/${rid}`)
          .set("Authorization", ownerV.auth)
          .send({ status: "APPROVED" });

        const [aRes, wRes] = await Promise.all([
          request(app)
            .post(`/api/v1/ngos/${ngoV}/registrations/${rid}/attendance`)
            .set("Authorization", ownerV.auth)
            .send({ status: "PRESENT", hoursLogged: 2 }),
          request(app)
            .post(`/api/v1/volunteers/me/registrations/${rid}/withdraw`)
            .set("Authorization", vr.auth)
            .send({}),
        ]);
        expect([201, 409]).toContain(aRes.status);
        expect([200, 409]).toContain(wRes.status);
        const pReg = await VolunteerRegistration.findById(rid).lean();
        const pAtt = await Attendance.findOne({ registrationId: rid }).lean();
        expect(pReg?.status === "WITHDRAWN" && Boolean(pAtt)).toBe(false);
      }
    }, 30_000);

    it("M4-02/06 & M5-01/05/06/07: enforces NGO verification transitions, coordinator donation picker, disputed fulfillment resolution, audit redaction/filters/actorName & user search", async () => {
      const admin = await mkUser("PLATFORM_ADMIN", "CR01 Super Admin");
      const mod = await mkUser("MODERATOR", "CR01 Mod M5");
      const ownerA = await mkUser("NGO_ADMIN", "Owner M4M5");
      const ownerB = await mkUser("NGO_ADMIN", "Owner B M4M5");
      const coordA = await mkUser("NGO_ADMIN", "Coord M4M5");
      const campMgrA = await mkUser("NGO_ADMIN", "CampMgr M4M5");
      const donor = await mkUser("DONOR", "Secret Donor Name");
      const searchableUser = await mkUser("DONOR", "Aarav (Special)+Search", "aarav.search+1@cr01.test");

      const ngoA = await mkNgo(ownerA.auth, "CR01-M4-A", "M4M5 NGO A");
      await mkNgo(ownerB.auth, "CR01-M4-B", "M4M5 NGO B", mod.auth);

      await NGOMembership.insertMany([
        { userId: coordA.user._id, ngoProfileId: ngoA, role: "COORDINATOR", status: "ACTIVE", membershipVersion: 1 },
        { userId: campMgrA.user._id, ngoProfileId: ngoA, role: "CAMPAIGN_MANAGER", status: "ACTIVE", membershipVersion: 1 },
      ]);

      // M4-02: PENDING -> VERIFIED, VERIFIED -> VERIFIED (409), VERIFIED -> REJECTED (409), VERIFIED -> SUSPENDED (200), SUSPENDED -> VERIFIED (200)
      expect((await request(app).post(`/api/v1/moderation/ngos/${ngoA}/verify`).set("Authorization", mod.auth).send({ decision: "VERIFIED", notes: "Verify A" })).status).toBe(200);
      expect((await request(app).post(`/api/v1/moderation/ngos/${ngoA}/verify`).set("Authorization", mod.auth).send({ decision: "VERIFIED", notes: "Repeat" })).status).toBe(409);
      expect((await request(app).post(`/api/v1/moderation/ngos/${ngoA}/verify`).set("Authorization", mod.auth).send({ decision: "REJECTED", notes: "Bad exit" })).status).toBe(409);
      expect((await request(app).post(`/api/v1/moderation/ngos/${ngoA}/verify`).set("Authorization", mod.auth).send({ decision: "SUSPENDED", notes: "Suspend A" })).status).toBe(200);
      expect((await request(app).post(`/api/v1/moderation/ngos/${ngoA}/verify`).set("Authorization", mod.auth).send({ decision: "VERIFIED", notes: "Reinstate A" })).status).toBe(200);

      // SoD against active NGO_OWNER who is NOT legacy creator
      const modOwnerNgo = await mkNgo(ownerB.auth, "CR01-SOD-1", "SoD Transfer Org");
      await NGOMembership.create({ userId: mod.user._id, ngoProfileId: modOwnerNgo, role: "NGO_OWNER", status: "ACTIVE", membershipVersion: 1 });
      const sodRes = await request(app).post(`/api/v1/moderation/ngos/${modOwnerNgo}/verify`).set("Authorization", mod.auth).send({ decision: "VERIFIED", notes: "Self owner verify" });
      expect(sodRes.status).toBe(403);

      // M4-06: Coordinator donation eligible-options (strictly non-PII)
      const cRes = await request(app)
        .post(`/api/v1/ngos/${ngoA}/campaigns`)
        .set("Authorization", ownerA.auth)
        .send({
          title: "Picker Camp",
          summary: "Picker campaign summary",
          description: "Picker campaign full description text.",
          category: "HEALTHCARE",
          currency: "INR",
          goalAmountMinor: 100000,
          location: { city: "Pune", state: "MH", country: "India" },
          startDate: "2027-01-01T00:00:00.000Z",
          endDate: "2027-12-31T00:00:00.000Z",
        });
      const cid = cRes.body.data.campaign.id as string;
      await request(app).post(`/api/v1/ngos/${ngoA}/campaigns/${cid}/submit`).set("Authorization", ownerA.auth);
      await request(app).post(`/api/v1/moderation/campaigns/${cid}/decide`).set("Authorization", mod.auth).send({ decision: "APPROVED", notes: "Approved" });
      await request(app).post(`/api/v1/ngos/${ngoA}/campaigns/${cid}/publish`).set("Authorization", ownerA.auth);
      const dRes = await request(app)
        .post(`/api/v1/campaigns/${cid}/donations`)
        .set("Authorization", donor.auth)
        .set("Idempotency-Key", "cr01-picker-don-1")
        .send({ amountMinor: 50000, currency: "INR", isAnonymous: true });
      expect(dRes.status).toBe(201);

      const pickerCoord = await request(app).get(`/api/v1/ngos/${ngoA}/donations/eligible-options`).set("Authorization", coordA.auth);
      expect(pickerCoord.status).toBe(200);
      expect(pickerCoord.body.data.items).toHaveLength(1);
      expect(JSON.stringify(pickerCoord.body)).not.toContain("Secret Donor Name");
      expect(Object.keys(pickerCoord.body.data.items[0]).sort()).toEqual([
        "amountMinor",
        "campaignTitle",
        "currency",
        "donationDate",
        "id",
        "sandboxTransactionRef",
      ]);
      expect((await request(app).get(`/api/v1/ngos/${ngoA}/donations/eligible-options`).set("Authorization", campMgrA.auth)).status).toBe(403);
      expect((await request(app).get(`/api/v1/ngos/${ngoA}/donations/eligible-options`).set("Authorization", ownerB.auth)).status).toBe(404);
      expect((await request(app).get(`/api/v1/ngos/${ngoA}/donations/eligible-options`)).status).toBe(401);

      // M5-01a/b: DISPUTED fulfillment resolution + separate verificationNotes + normalized DTO
      const reqDoc = await NGORequirement.create({
        ngoProfileId: ngoA,
        campaignId: cid,
        category: "FOOD_KITS",
        resourceName: "M5 Fulfill Req",
        unit: "kits",
        requiredQuantity: 20,
        onHandQuantity: 0,
        fulfilledQuantity: 0,
        shortageQuantity: 20,
        urgency: "HIGH",
        location: { city: "Pune", state: "MH", country: "India" },
        requiredByDate: new Date("2027-09-01T00:00:00Z"),
        status: "OPEN",
      });
      const ful = await RequirementFulfillment.create({
        requirementId: reqDoc._id,
        ngoProfileId: ngoA,
        fulfilledQuantity: 5,
        unit: "kits",
        verificationStatus: "PENDING",
        recordedBy: ownerA.user._id,
        notes: "Original NGO note",
      });
      const dispRes = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful._id}/verify`)
        .set("Authorization", mod.auth)
        .send({ decision: "DISPUTED", notes: "Check invoice" });
      expect(dispRes.status).toBe(200);
      expect(dispRes.body.data.fulfillment.notes).toBe("Original NGO note");
      expect(dispRes.body.data.fulfillment.verificationNotes).toBe("Check invoice");
      expect(dispRes.body.data.fulfillment.recordedBy).toBeUndefined();
      expect(dispRes.body.data.fulfillment.__v).toBeUndefined();

      const resVer = await request(app)
        .post(`/api/v1/moderation/fulfillments/${ful._id}/verify`)
        .set("Authorization", mod.auth)
        .send({ decision: "VERIFIED", notes: "Invoice verified" });
      expect(resVer.status).toBe(200);
      expect(resVer.body.data.fulfillment.verificationStatus).toBe("VERIFIED");
      expect(resVer.body.data.fulfillment.notes).toBe("Original NGO note");
      expect(resVer.body.data.fulfillment.verificationNotes).toBe("Invoice verified");
      expect(resVer.body.data.requirement.fulfilledQuantity).toBe(5);

      // XM-03: no-op role/status guard + M5-01c/05/07 audit reason redaction, actorName & filters
      const statusNoOp = await request(app)
        .patch(`/api/v1/admin/users/${searchableUser.user._id}/status`)
        .set("Authorization", admin.auth)
        .send({ accountStatus: "ACTIVE" });
      expect(statusNoOp.status).toBe(409);

      const statusChg = await request(app)
        .patch(`/api/v1/admin/users/${searchableUser.user._id}/status`)
        .set("Authorization", admin.auth)
        .send({ accountStatus: "SUSPENDED", reason: "Sensitive internal moderation rationale" });
      expect(statusChg.status).toBe(200);

      const auditRes = await request(app)
        .get(`/api/v1/admin/audit-logs?actorUserId=${admin.user._id}&entityId=${searchableUser.user._id}`)
        .set("Authorization", admin.auth);
      expect(auditRes.status).toBe(200);
      expect(auditRes.body.data.items).toHaveLength(1);
      expect(auditRes.body.data.items[0].actorName).toBe("CR01 Super Admin");
      expect(auditRes.body.data.items[0].metadata.hasReason).toBe(true);
      expect(auditRes.body.data.items[0].metadata.reason).toBe("[REDACTED]");
      expect(auditRes.text).not.toContain("Sensitive internal moderation rationale");

      // M5-06: free-text user search escaping regex metacharacters safely
      const searchRes = await request(app)
        .get("/api/v1/admin/users?search=" + encodeURIComponent("(Special)+Search"))
        .set("Authorization", admin.auth);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.items).toHaveLength(1);
      expect(searchRes.body.data.items[0].email).toBe("aarav.search+1@cr01.test");
    }, 30_000);
  }
);
