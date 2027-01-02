import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import {
  ALL_MODELS,
  AuditLog,
  NGOInvitation,
  NGOMembership,
  NGOProfile,
  User,
} from "../../src/models";
import { createDevEmailOutbox } from "../../src/services/devEmailOutbox";
import { DisabledEmailService } from "../../src/services/email.service";
import { createMembershipService } from "../../src/services/membership.service";
import { hashOpaqueToken, signAccessToken } from "../../src/services/token.service";

const RUN_LIVE = process.env.RUN_MONGO_INTEGRATION === "true";

describe.skipIf(!RUN_LIVE)(
  "Stage 3 — Module 4: NGO Member Directory Enrichment & Invitations HTTP (isolated MongoDB rs0)",
  () => {
    const dbName = `socialsync_stage3_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const uri = `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0`;

    const env = {
      NODE_ENV: "test" as const,
      corsAllowedOrigins: ["http://localhost:3000"],
      LOG_LEVEL: "silent" as const,
      RATE_LIMIT_WINDOW_MS: 60_000,
      RATE_LIMIT_MAX_REQUESTS: 1000,
      JWT_ACCESS_SECRET: "stage3-it-jwt-secret-at-least-32-chars-long!!!!!!!!",
      JWT_ACCESS_EXPIRES_IN: "1h",
      JWT_ISSUER: "socialsync-api",
      JWT_AUDIENCE: "socialsync-web",
      refreshTokenTtlMs: 7 * 24 * 3_600_000,
      BCRYPT_ROUNDS: 4,
      COOKIE_NAME: "ss_refresh",
      CSRF_COOKIE_NAME: "ss_csrf",
      CSRF_SECRET: "stage3-it-csrf-secret-at-least-32-chars-long!!!!!!!",
      COOKIE_SECURE: false,
      COOKIE_SAME_SITE: "lax" as const,
      REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
      passwordResetTtlMs: 3_600_000,
      emailVerificationTtlMs: 86_400_000,
      AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
      AUTH_RATE_LIMIT_MAX_REQUESTS: 1000,
      EMAIL_PROVIDER: "disabled" as const,
    };

    const app = createApp({ env });

    async function makeUser(fullName: string, emailPrefix: string, role = "DONOR") {
      const user = await User.create({
        fullName,
        email: `${emailPrefix}.${crypto.randomBytes(3).toString("hex")}@example.org`,
        passwordHash: "$2b$04$abcdefghijklmnopqrstuv12345678901234567890123456789012",
        role,
        accountStatus: "ACTIVE",
        emailVerified: true,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
      });
      const signed = signAccessToken(
        { userId: user._id.toHexString(), tokenVersion: user.tokenVersion },
        env
      );
      return { user, auth: `Bearer ${signed.token}` };
    }

    async function makeNgo(owner: { user: { _id: mongoose.Types.ObjectId } }, regNo: string, name: string) {
      const ngo = await NGOProfile.create({
        adminUserId: owner.user._id,
        organizationName: name,
        registrationNumber: regNo,
        description: `${name} description`,
        focusAreas: ["education"],
        address: { line1: "1 Main", city: "Pune", state: "MH", country: "India" },
        contactEmail: `${regNo.toLowerCase()}@example.org`,
        verificationStatus: "VERIFIED",
        isDeleted: false,
      });
      await NGOMembership.create({
        userId: owner.user._id,
        ngoProfileId: ngo._id,
        role: "NGO_OWNER",
        status: "ACTIVE",
        membershipVersion: 1,
        joinedAt: new Date(Date.now() - 10_000),
      });
      return ngo;
    }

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

    it("enriches members via a single batched User query, enforces MEMBER_READ, tenant isolation, pagination, deleted fallback, and concurrency", async () => {
      const ownerA = await makeUser("Asha Owner", "ownera", "NGO_ADMIN");
      const adminA = await makeUser("Rohan Admin", "admina");
      const coordA = await makeUser("Meera Coord", "coorda");
      const deletedUser = await makeUser("Deleted Person", "deluser");
      const ownerB = await makeUser("Bharat Owner", "ownerb", "NGO_ADMIN");

      const ngoA = await makeNgo(ownerA, "STG3-A-01", "Asha Foundation");
      const ngoB = await makeNgo(ownerB, "STG3-B-01", "Bharat Foundation");
      const ngoAId = ngoA._id.toHexString();

      const adminMem = await NGOMembership.create({
        userId: adminA.user._id,
        ngoProfileId: ngoA._id,
        role: "NGO_ADMIN",
        status: "ACTIVE",
        membershipVersion: 1,
        joinedAt: new Date(Date.now() - 8_000),
      });
      const coordMem = await NGOMembership.create({
        userId: coordA.user._id,
        ngoProfileId: ngoA._id,
        role: "COORDINATOR",
        status: "ACTIVE",
        membershipVersion: 1,
        joinedAt: new Date(Date.now() - 6_000),
      });
      await NGOMembership.create({
        userId: deletedUser.user._id,
        ngoProfileId: ngoA._id,
        role: "CAMPAIGN_MANAGER",
        status: "ACTIVE",
        membershipVersion: 1,
        joinedAt: new Date(Date.now() - 4_000),
      });
      await User.updateOne({ _id: deletedUser.user._id }, { $set: { isDeleted: true } });

      // 1. Batched single User.find call (no N+1) + no sensitive fields + deleted fallback
      const findSpy = vi.spyOn(User, "find");
      const listRes = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/members?page=1&limit=10`)
        .set("Authorization", ownerA.auth);
      expect(listRes.status).toBe(200);
      expect(findSpy).toHaveBeenCalledTimes(1);
      findSpy.mockRestore();

      const items = listRes.body.data.items as Array<Record<string, unknown>>;
      expect(items).toHaveLength(4);
      const ownerItem = items.find((i) => i.userId === ownerA.user._id.toHexString())!;
      expect(ownerItem.memberName).toBe("Asha Owner");
      expect(ownerItem.memberEmail).toBe(ownerA.user.email);
      expect(ownerItem.passwordHash).toBeUndefined();
      expect(ownerItem.refreshSessions).toBeUndefined();

      const deletedItem = items.find((i) => i.userId === deletedUser.user._id.toHexString())!;
      expect(deletedItem.memberName).toBeUndefined();
      expect(deletedItem.memberEmail).toBeUndefined();

      // 2. Pagination preserved
      const page1 = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/members?page=1&limit=2`)
        .set("Authorization", ownerA.auth);
      expect(page1.status).toBe(200);
      expect(page1.body.data.items).toHaveLength(2);
      expect(page1.body.data.pagination.total).toBe(4);
      expect(page1.body.data.pagination.totalPages).toBe(2);

      // 3. Specialist role denied MEMBER_READ (403)
      const coordDenied = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/members`)
        .set("Authorization", coordA.auth);
      expect(coordDenied.status).toBe(403);

      // 4. Cross-tenant NGO B denied (404 anti-enumeration)
      const crossMembers = await request(app)
        .get(`/api/v1/ngos/${ngoAId}/members`)
        .set("Authorization", ownerB.auth);
      expect(crossMembers.status).toBe(404);
      expect(ngoB._id).not.toEqual(ngoA._id);

      // 5. Role update succeeds with expectedVersion, stale version rejected (409)
      const roleOk = await request(app)
        .patch(`/api/v1/ngos/${ngoAId}/members/${coordMem._id.toHexString()}/role`)
        .set("Authorization", ownerA.auth)
        .send({ newRole: "FINANCE_MANAGER", expectedVersion: 1 });
      expect(roleOk.status).toBe(200);
      expect(roleOk.body.data.membership.role).toBe("FINANCE_MANAGER");
      expect(roleOk.body.data.membership.membershipVersion).toBe(2);

      const staleRole = await request(app)
        .patch(`/api/v1/ngos/${ngoAId}/members/${coordMem._id.toHexString()}/role`)
        .set("Authorization", ownerA.auth)
        .send({ newRole: "COORDINATOR", expectedVersion: 1 });
      expect(staleRole.status).toBe(409);

      // 6. Unauthorized role change (NGO_ADMIN cannot promote to NGO_OWNER or modify NGO_ADMIN)
      const badEscalate = await request(app)
        .patch(`/api/v1/ngos/${ngoAId}/members/${coordMem._id.toHexString()}/role`)
        .set("Authorization", adminA.auth)
        .send({ newRole: "NGO_OWNER", expectedVersion: 2 });
      expect(badEscalate.status).toBe(400);

      const badAdminEdit = await request(app)
        .patch(`/api/v1/ngos/${ngoAId}/members/${adminMem._id.toHexString()}/role`)
        .set("Authorization", adminA.auth)
        .send({ newRole: "COORDINATOR", expectedVersion: 1 });
      expect(badAdminEdit.status).toBe(403);
    });

    it("handles HTTP invitation lifecycle with disabled email, non-disclosed tokens, reissue/revoke, and error codes", async () => {
      const owner = await makeUser("Inv Owner", "invowner", "NGO_ADMIN");
      const invitee = await makeUser("Inv Target", "invtarget");
      const expiredTarget = await makeUser("Exp Target", "exptarget");
      const ngo = await makeNgo(owner, "STG3-I-01", "Invite Foundation");
      const ngoId = ngo._id.toHexString();

      // 1. Create invitation with EMAIL_PROVIDER=disabled -> honest DISABLED status, zero raw token in JSON
      const createRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/invitations`)
        .set("Authorization", owner.auth)
        .send({ email: invitee.user.email, role: "COORDINATOR" });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.emailDelivery).toEqual({
        delivered: false,
        provider: "disabled",
      });
      expect(createRes.body.data.invitation.emailDeliveryStatus).toBe("DISABLED");
      expect(createRes.body.data.invitation.tokenHash).toBeUndefined();
      expect(createRes.body.data.rawToken).toBeUndefined();
      const invId = createRes.body.data.invitation.id as string;

      // 2. List invitations hides tokenHash
      const listInv = await request(app)
        .get(`/api/v1/ngos/${ngoId}/invitations?page=1&limit=10`)
        .set("Authorization", owner.auth);
      expect(listInv.status).toBe(200);
      expect(listInv.body.data.items).toHaveLength(1);
      expect(listInv.body.data.items[0].tokenHash).toBeUndefined();

      // 3. Reissue rotates tokenVersion & keeps DISABLED status
      const reissueRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/invitations/${invId}/reissue`)
        .set("Authorization", owner.auth);
      expect(reissueRes.status).toBe(200);
      expect(reissueRes.body.data.invitation.tokenVersion).toBe(2);
      expect(reissueRes.body.data.invitation.emailDeliveryStatus).toBe("DISABLED");

      // 4. Revoke -> subsequent accept returns INVITATION_REVOKED
      const revokeToken = "r".repeat(48);
      await NGOInvitation.updateOne(
        { _id: invId },
        { $set: { tokenHash: hashOpaqueToken(revokeToken) } }
      );
      const revokeRes = await request(app)
        .post(`/api/v1/ngos/${ngoId}/invitations/${invId}/revoke`)
        .set("Authorization", owner.auth)
        .send({ reason: "No longer needed" });
      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.data.invitation.status).toBe("REVOKED");

      const acceptRevoked = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Authorization", invitee.auth)
        .send({ token: revokeToken });
      expect(acceptRevoked.status).toBe(400);
      expect(acceptRevoked.body.code).toBe("INVITATION_REVOKED");

      // 5. Invalid token returns INVITATION_INVALID
      const acceptInvalid = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Authorization", invitee.auth)
        .send({ token: "x".repeat(48) });
      expect(acceptInvalid.status).toBe(400);
      expect(acceptInvalid.body.code).toBe("INVITATION_INVALID");

      // 6. Expired token returns INVITATION_EXPIRED
      const expiredToken = "e".repeat(48);
      await NGOInvitation.create({
        ngoProfileId: ngo._id,
        invitedByUserId: owner.user._id,
        email: expiredTarget.user.email,
        role: "COORDINATOR",
        tokenHash: hashOpaqueToken(expiredToken),
        tokenVersion: 1,
        status: "PENDING",
        expiresAt: new Date(Date.now() - 60_000),
      });
      const acceptExpired = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Authorization", expiredTarget.auth)
        .send({ token: expiredToken });
      expect(acceptExpired.status).toBe(400);
      expect(acceptExpired.body.code).toBe("INVITATION_EXPIRED");

      // 7. Valid acceptance & double-accept returns INVITATION_ALREADY_ACCEPTED
      const svc = createMembershipService({ emailService: new DisabledEmailService() });
      expect(svc).toBeDefined();
      const validToken = "v".repeat(48);
      await NGOInvitation.create({
        ngoProfileId: ngo._id,
        invitedByUserId: owner.user._id,
        email: invitee.user.email,
        role: "FINANCE_MANAGER",
        tokenHash: hashOpaqueToken(validToken),
        tokenVersion: 1,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 3_600_000),
      });
      const acceptOk = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Authorization", invitee.auth)
        .send({ token: validToken });
      expect(acceptOk.status).toBe(200);
      expect(acceptOk.body.data.membership.role).toBe("FINANCE_MANAGER");

      const acceptAgain = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Authorization", invitee.auth)
        .send({ token: validToken });
      expect(acceptAgain.status).toBe(409);
      expect(acceptAgain.body.code).toBe("INVITATION_ALREADY_ACCEPTED");
    });

    it("captures ngo_invitation in devEmailOutbox post-commit, rotates on reissue, clears on accept/revoke, and keeps API/DB/audit token-free", async () => {
      const devOutbox = createDevEmailOutbox({
        clientUrl: "http://localhost:3000",
      });
      const devApp = createApp({
        env: {
          ...env,
          NODE_ENV: "development" as const,
          ENABLE_DEV_EMAIL_OUTBOX: true,
          EMAIL_PROVIDER: "disabled" as const,
          CLIENT_URL: "http://localhost:3000",
        },
        authDeps: { devOutbox },
      });

      const owner = await makeUser("DevOutbox Owner", "doowner", "NGO_ADMIN");
      const invitee = await makeUser("DevOutbox Target", "dotarget");
      const wrongUser = await makeUser("Wrong User", "dowrong");
      const unverifiedUser = await User.create({
        fullName: "Unverified Target",
        email: `dounver.${crypto.randomBytes(3).toString("hex")}@example.org`,
        passwordHash: "$2b$04$abcdefghijklmnopqrstuv12345678901234567890123456789012",
        role: "DONOR",
        accountStatus: "ACTIVE",
        emailVerified: false,
        tokenVersion: 1,
        refreshSessions: [],
        isDeleted: false,
      });
      const unverifiedAuth = `Bearer ${signAccessToken({ userId: unverifiedUser._id.toHexString(), tokenVersion: 1 }, env).token}`;
      const ngo = await makeNgo(owner, "STG3-DO-01", "Outbox Foundation");
      const ngoId = ngo._id.toHexString();

      // 1. Create invitation -> captured in devOutbox, NOT returned in API, NOT stored raw in DB.
      const createRes = await request(devApp)
        .post(`/api/v1/ngos/${ngoId}/invitations`)
        .set("Authorization", owner.auth)
        .send({ email: invitee.user.email, role: "CAMPAIGN_MANAGER" });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.emailDelivery).toEqual({
        delivered: false,
        provider: "dev_outbox",
      });
      expect(createRes.body.data.invitation.emailDeliveryStatus).toBe("DISABLED");
      expect(createRes.body.data.invitation.emailDeliveryProvider).toBe("dev_outbox");
      const invId = createRes.body.data.invitation.id as string;

      const outboxV1 = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(invitee.user.email)}&purpose=ngo_invitation`
      );
      expect(outboxV1.status).toBe(200);
      expect(outboxV1.headers["cache-control"]).toBe("no-store");
      const tokenV1 = outboxV1.body.data.token as string;
      expect(outboxV1.body.data.actionUrl).toBe(
        `http://localhost:3000/invitations/accept?token=${encodeURIComponent(tokenV1)}`
      );
      expect(outboxV1.body.data.ngoName).toBe("Outbox Foundation");
      expect(outboxV1.body.data.role).toBe("CAMPAIGN_MANAGER");
      expect(outboxV1.body.data.tokenVersion).toBe(1);
      expect(JSON.stringify(createRes.body)).not.toContain(tokenV1);

      const rawDoc = await NGOInvitation.findById(invId).select("+tokenHash").lean();
      expect(rawDoc?.tokenHash).toBe(hashOpaqueToken(tokenV1));
      expect(JSON.stringify(rawDoc)).not.toContain(tokenV1);

      // 2. Reissue -> replaces outbox entry with v2, old v1 token rejected.
      const reissueRes = await request(devApp)
        .post(`/api/v1/ngos/${ngoId}/invitations/${invId}/reissue`)
        .set("Authorization", owner.auth);
      expect(reissueRes.status).toBe(200);
      expect(reissueRes.body.data.emailDelivery).toEqual({
        delivered: false,
        provider: "dev_outbox",
      });
      expect(reissueRes.body.data.invitation.tokenVersion).toBe(2);

      const outboxV2 = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(invitee.user.email)}&purpose=ngo_invitation`
      );
      expect(outboxV2.status).toBe(200);
      const tokenV2 = outboxV2.body.data.token as string;
      expect(tokenV2).not.toBe(tokenV1);
      expect(outboxV2.body.data.tokenVersion).toBe(2);

      const oldAccept = await request(devApp)
        .post("/api/v1/invitations/accept")
        .set("Authorization", invitee.auth)
        .send({ token: tokenV1 });
      expect(oldAccept.status).toBe(400);
      expect(oldAccept.body.code).toBe("INVITATION_INVALID");

      // 3. Mismatched email & unverified email rejected without clearing outbox.
      const wrongEmailAccept = await request(devApp)
        .post("/api/v1/invitations/accept")
        .set("Authorization", wrongUser.auth)
        .send({ token: tokenV2 });
      expect(wrongEmailAccept.status).toBe(403);

      const unverifiedAccept = await request(devApp)
        .post("/api/v1/invitations/accept")
        .set("Authorization", unverifiedAuth)
        .send({ token: tokenV2 });
      expect(unverifiedAccept.status).toBe(403);
      expect(unverifiedAccept.body.code).toBe("EMAIL_NOT_VERIFIED");

      // 4. Concurrent acceptance: exactly 1 succeeds, 1 conflicts; outbox cleared.
      const [acc1, acc2] = await Promise.all([
        request(devApp)
          .post("/api/v1/invitations/accept")
          .set("Authorization", invitee.auth)
          .send({ token: tokenV2 }),
        request(devApp)
          .post("/api/v1/invitations/accept")
          .set("Authorization", invitee.auth)
          .send({ token: tokenV2 }),
      ]);
      const statuses = [acc1.status, acc2.status].sort();
      expect(statuses).toEqual([200, 409]);

      const afterAcceptOutbox = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(invitee.user.email)}&purpose=ngo_invitation`
      );
      expect(afterAcceptOutbox.status).toBe(404);

      // 5. Revocation clears outbox and blocks acceptance.
      const create2 = await request(devApp)
        .post(`/api/v1/ngos/${ngoId}/invitations`)
        .set("Authorization", owner.auth)
        .send({ email: wrongUser.user.email, role: "COORDINATOR" });
      expect(create2.status).toBe(201);
      const inv2Id = create2.body.data.invitation.id as string;
      const outboxRev = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(wrongUser.user.email)}&purpose=ngo_invitation`
      );
      expect(outboxRev.status).toBe(200);
      const tokenRev = outboxRev.body.data.token as string;

      const revRes = await request(devApp)
        .post(`/api/v1/ngos/${ngoId}/invitations/${inv2Id}/revoke`)
        .set("Authorization", owner.auth)
        .send({ reason: "Testing revoke cleanup" });
      expect(revRes.status).toBe(200);

      const afterRevOutbox = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(wrongUser.user.email)}&purpose=ngo_invitation`
      );
      expect(afterRevOutbox.status).toBe(404);

      const acceptRev = await request(devApp)
        .post("/api/v1/invitations/accept")
        .set("Authorization", wrongUser.auth)
        .send({ token: tokenRev });
      expect(acceptRev.status).toBe(400);
      expect(acceptRev.body.code).toBe("INVITATION_REVOKED");

      // 6. Audit logs must never contain raw tokens, hashes, or invitee emails.
      const audits = await AuditLog.find({ "metadata.ngoProfileId": ngoId }).lean();
      const auditJson = JSON.stringify(audits);
      for (const secret of [tokenV1, tokenV2, tokenRev, hashOpaqueToken(tokenV2), invitee.user.email]) {
        expect(auditJson).not.toContain(secret);
      }

      // 7. SMTP success/failure paths never populate devOutbox.
      const smtpUser = await makeUser("SMTP Target", "dosmtp");
      const smtpOutbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
      let smtpShouldFail = false;
      const smtpSvc = createMembershipService({
        devOutbox: smtpOutbox,
        emailService: {
          sendVerificationEmail: async () => ({ delivered: true, provider: "smtp" }),
          sendPasswordResetEmail: async () => ({ delivered: true, provider: "smtp" }),
          sendNgoInvitationEmail: async () =>
            smtpShouldFail
              ? { delivered: false, provider: "smtp_error" }
              : { delivered: true, provider: "smtp" },
        },
      });
      const smtpActor = {
        id: owner.user._id.toHexString(),
        email: owner.user.email,
        fullName: owner.user.fullName,
        role: "NGO_ADMIN" as const,
        accountStatus: "ACTIVE" as const,
        emailVerified: true,
        tokenVersion: owner.user.tokenVersion,
        tokenId: "jti-smtp",
      };
      const smtpOk = await smtpSvc.createInvitation({
        actor: smtpActor,
        ngoProfileId: ngoId,
        email: smtpUser.user.email,
        role: "COORDINATOR",
      });
      expect(smtpOk.invitation.emailDeliveryStatus).toBe("SENT");
      expect(smtpOutbox.getLatest(smtpUser.user.email, "ngo_invitation")).toBeNull();

      smtpShouldFail = true;
      const smtpFail = await smtpSvc.reissueInvitation({
        actor: smtpActor,
        ngoProfileId: ngoId,
        invitationId: smtpOk.invitation.id,
      });
      expect(smtpFail.invitation.emailDeliveryStatus).toBe("FAILED");
      expect(smtpFail.invitation.status).toBe("PENDING");
      expect(smtpOutbox.getLatest(smtpUser.user.email, "ngo_invitation")).toBeNull();
    });

    it("INV-01: keeps multiple invitations to the same email across NGO A and NGO B completely independent", async () => {
      const devOutbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
      const devApp = createApp({
        env: {
          ...env,
          NODE_ENV: "development" as const,
          ENABLE_DEV_EMAIL_OUTBOX: true,
          EMAIL_PROVIDER: "disabled" as const,
          CLIENT_URL: "http://localhost:3000",
        },
        authDeps: { devOutbox },
      });

      const ownerA = await makeUser("Alpha Owner", "alphao", "NGO_ADMIN");
      const ownerB = await makeUser("Beta Owner", "betao", "NGO_ADMIN");
      const shared = await makeUser("Shared Recipient", "sharedr");
      const ngoA = await makeNgo(ownerA, "INV01-A", "Alpha NGO");
      const ngoB = await makeNgo(ownerB, "INV01-B", "Beta NGO");

      const createA = await request(devApp)
        .post(`/api/v1/ngos/${ngoA._id.toHexString()}/invitations`)
        .set("Authorization", ownerA.auth)
        .send({ email: shared.user.email, role: "COORDINATOR" });
      const createB = await request(devApp)
        .post(`/api/v1/ngos/${ngoB._id.toHexString()}/invitations`)
        .set("Authorization", ownerB.auth)
        .send({ email: shared.user.email, role: "FINANCE_MANAGER" });
      expect(createA.status).toBe(201);
      expect(createB.status).toBe(201);
      const invAId = createA.body.data.invitation.id as string;
      const invBId = createB.body.data.invitation.id as string;

      // Both exist independently in outbox list and by invitationId.
      const listRes = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation`
      );
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.entries).toHaveLength(2);

      const getA1 = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invAId}`
      );
      const getB1 = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invBId}`
      );
      expect(getA1.status).toBe(200);
      expect(getB1.status).toBe(200);
      const tokA1 = getA1.body.data.token as string;
      const tokB1 = getB1.body.data.token as string;
      expect(tokA1).not.toBe(tokB1);
      expect(getA1.body.data.role).toBe("COORDINATOR");
      expect(getB1.body.data.role).toBe("FINANCE_MANAGER");
      expect(JSON.stringify(createA.body)).not.toContain(tokA1);
      expect(JSON.stringify(createB.body)).not.toContain(tokB1);

      // Reissue A updates ONLY A.
      const reissueA = await request(devApp)
        .post(`/api/v1/ngos/${ngoA._id.toHexString()}/invitations/${invAId}/reissue`)
        .set("Authorization", ownerA.auth);
      expect(reissueA.status).toBe(200);
      const getA2 = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invAId}`
      );
      const getBAfterReissue = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invBId}`
      );
      expect(getA2.body.data.token).not.toBe(tokA1);
      expect(getA2.body.data.tokenVersion).toBe(2);
      expect(getBAfterReissue.body.data.token).toBe(tokB1);

      // Revoke A clears ONLY A.
      const revokeA = await request(devApp)
        .post(`/api/v1/ngos/${ngoA._id.toHexString()}/invitations/${invAId}/revoke`)
        .set("Authorization", ownerA.auth)
        .send({ reason: "Close A" });
      expect(revokeA.status).toBe(200);
      const getAAfterRevoke = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invAId}`
      );
      const getBAfterRevoke = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invBId}`
      );
      expect(getAAfterRevoke.status).toBe(404);
      expect(getBAfterRevoke.status).toBe(200);
      expect(getBAfterRevoke.body.data.token).toBe(tokB1);

      // Accept B clears ONLY B and grants FINANCE_MANAGER in NGO B.
      const acceptB = await request(devApp)
        .post("/api/v1/invitations/accept")
        .set("Authorization", shared.auth)
        .send({ token: tokB1 });
      expect(acceptB.status).toBe(200);
      expect(acceptB.body.data.membership.ngoProfileId).toBe(ngoB._id.toHexString());
      expect(acceptB.body.data.membership.role).toBe("FINANCE_MANAGER");
      const getBAfterAccept = await request(devApp).get(
        `/api/v1/dev/email-outbox?email=${encodeURIComponent(shared.user.email)}&purpose=ngo_invitation&invitationId=${invBId}`
      );
      expect(getBAfterAccept.status).toBe(404);
    });

    it("INV-03: deterministically fences concurrent disabled reissues, stale captures, accept/revoke races", async () => {
      const makeDeferred = () => {
        let resolve!: () => void;
        const promise = new Promise<void>((r) => {
          resolve = r;
        });
        return { promise, resolve };
      };

      const owner = await makeUser("Race Owner", "raceo", "NGO_ADMIN");
      const targetA = await makeUser("Race Target A", "racea");
      const targetB = await makeUser("Race Target B", "raceb");
      const targetC = await makeUser("Race Target C", "racec");
      const ngo = await makeNgo(owner, "INV03-RACE", "Race Foundation");
      const ngoId = ngo._id.toHexString();
      const actor = {
        id: owner.user._id.toHexString(),
        email: owner.user.email,
        fullName: owner.user.fullName,
        role: "NGO_ADMIN" as const,
        accountStatus: "ACTIVE" as const,
        emailVerified: true,
        tokenVersion: owner.user.tokenVersion,
        tokenId: "jti-race",
      };

      const makeTargetActor = (u: Awaited<ReturnType<typeof makeUser>>) => ({
        id: u.user._id.toHexString(),
        email: u.user.email,
        fullName: u.user.fullName,
        role: "DONOR" as const,
        accountStatus: "ACTIVE" as const,
        emailVerified: true,
        tokenVersion: u.user.tokenVersion,
        tokenId: `jti-${u.user._id.toHexString()}`,
      });

      // --- Scenarios A, B, C, D: Delayed v1 disabled delivery resolves AFTER v2 reissue ---
      const outbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
      const v1Started = makeDeferred();
      const releaseV1 = makeDeferred();
      const capturedTokens: string[] = [];
      let callCount = 0;

      const svc = createMembershipService({
        devOutbox: outbox,
        emailService: {
          sendVerificationEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendPasswordResetEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendNgoInvitationEmail: async (inp) => {
            callCount += 1;
            capturedTokens.push(inp.rawToken);
            if (callCount === 2) {
              // First reissue (tokenVersion 2) pauses in-flight!
              v1Started.resolve();
              await releaseV1.promise;
            }
            return { delivered: false, provider: "disabled" };
          },
        },
      });

      const initial = await svc.createInvitation({
        actor,
        ngoProfileId: ngoId,
        email: targetA.user.email,
        role: "COORDINATOR",
      });
      const invId = initial.invitation.id;
      const tokV1 = capturedTokens[0];

      // Start reissue v2 (will pause after DB commit, before outbox capture).
      const reissueV2Promise = svc.reissueInvitation({
        actor,
        ngoProfileId: ngoId,
        invitationId: invId,
      });
      await v1Started.promise;
      const tokV2 = capturedTokens[1];

      // While v2's delivery is paused, v3 commits AND finishes capturing into outbox!
      const reissueV3 = await svc.reissueInvitation({
        actor,
        ngoProfileId: ngoId,
        invitationId: invId,
      });
      const tokV3 = capturedTokens[2];
      expect(reissueV3.invitation.tokenVersion).toBe(3);
      expect(outbox.getByInvitationId(invId)?.token).toBe(tokV3);

      // Now release stalled v2 -> MUST be fenced out (staleResultIgnored: true) and NOT overwrite v3!
      releaseV1.resolve();
      const reissueV2Done = await reissueV2Promise;
      expect(reissueV2Done.staleResultIgnored).toBe(true);
      expect(outbox.getByInvitationId(invId)?.token).toBe(tokV3);
      expect(outbox.getByInvitationId(invId)?.tokenVersion).toBe(3);
      const dbAfter = await NGOInvitation.findById(invId).lean();
      expect(dbAfter?.tokenVersion).toBe(3);

      // Only v3 is accepted; v1 and v2 strictly rejected.
      for (const stale of [tokV1, tokV2]) {
        await expect(
          svc.acceptInvitation({ actor: makeTargetActor(targetA), rawToken: stale })
        ).rejects.toMatchObject({ statusCode: 400, code: "INVITATION_INVALID" });
      }
      const accV3 = await svc.acceptInvitation({
        actor: makeTargetActor(targetA),
        rawToken: tokV3,
      });
      expect(accV3.invitation.status).toBe("ACCEPTED");
      expect(outbox.getByInvitationId(invId)).toBeNull();

      // --- Scenario E: Acceptance occurs while a disabled outbox capture is pending ---
      const acceptOutbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
      const accStarted = makeDeferred();
      const releaseAccSend = makeDeferred();
      let accTok = "";
      let accSendIdx = 0;
      const accSvc = createMembershipService({
        devOutbox: acceptOutbox,
        emailService: {
          sendVerificationEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendPasswordResetEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendNgoInvitationEmail: async (inp) => {
            accSendIdx += 1;
            accTok = inp.rawToken;
            if (accSendIdx === 1) {
              accStarted.resolve();
              await releaseAccSend.promise;
            }
            return { delivered: false, provider: "disabled" };
          },
        },
      });
      const createAccPromise = accSvc.createInvitation({
        actor,
        ngoProfileId: ngoId,
        email: targetB.user.email,
        role: "COORDINATOR",
      });
      await accStarted.promise;
      // Accept BEFORE create's post-commit outbox capture resolves!
      const acceptedB = await accSvc.acceptInvitation({
        actor: makeTargetActor(targetB),
        rawToken: accTok,
      });
      expect(acceptedB.invitation.status).toBe("ACCEPTED");
      releaseAccSend.resolve();
      const createAccDone = await createAccPromise;
      expect(createAccDone.staleResultIgnored).toBe(true);
      expect(acceptOutbox.getByInvitationId(acceptedB.invitation.id)).toBeNull();

      // --- Scenario F & G: Revocation occurs while a disabled outbox capture is pending; reissue vs accept race ---
      const revOutbox = createDevEmailOutbox({ clientUrl: "http://localhost:3000" });
      const revStarted = makeDeferred();
      const releaseRevSend = makeDeferred();
      let revTok = "";
      let revSendIdx = 0;
      const revSvc = createMembershipService({
        devOutbox: revOutbox,
        emailService: {
          sendVerificationEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendPasswordResetEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendNgoInvitationEmail: async (inp) => {
            revSendIdx += 1;
            revTok = inp.rawToken;
            if (revSendIdx === 1) {
              revStarted.resolve();
              await releaseRevSend.promise;
            }
            return { delivered: false, provider: "disabled" };
          },
        },
      });
      const createRevPromise = revSvc.createInvitation({
        actor,
        ngoProfileId: ngoId,
        email: targetC.user.email,
        role: "COORDINATOR",
      });
      await revStarted.promise;
      const invC = await NGOInvitation.findOne({ email: targetC.user.email }).lean();
      await revSvc.revokeInvitation({
        actor,
        ngoProfileId: ngoId,
        invitationId: invC!._id.toHexString(),
        reason: "Race revoke",
      });
      releaseRevSend.resolve();
      const createRevDone = await createRevPromise;
      expect(createRevDone.staleResultIgnored).toBe(true);
      expect(revOutbox.getByInvitationId(invC!._id.toHexString())).toBeNull();
      await expect(
        revSvc.acceptInvitation({ actor: makeTargetActor(targetC), rawToken: revTok })
      ).rejects.toMatchObject({ statusCode: 400, code: "INVITATION_REVOKED" });

      // Concurrent reissue vs accept on a fresh invite cannot leave invalid double state.
      const targetD = await makeUser("Race Target D", "raced");
      let tokD = "";
      const raceSvc = createMembershipService({
        devOutbox: revOutbox,
        emailService: {
          sendVerificationEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendPasswordResetEmail: async () => ({ delivered: false, provider: "disabled" }),
          sendNgoInvitationEmail: async (inp) => {
            tokD = inp.rawToken;
            return { delivered: false, provider: "disabled" };
          },
        },
      });
      const createdD = await raceSvc.createInvitation({
        actor,
        ngoProfileId: ngoId,
        email: targetD.user.email,
        role: "COORDINATOR",
      });
      const [resReissue, resAccept] = await Promise.allSettled([
        raceSvc.reissueInvitation({
          actor,
          ngoProfileId: ngoId,
          invitationId: createdD.invitation.id,
        }),
        raceSvc.acceptInvitation({
          actor: makeTargetActor(targetD),
          rawToken: tokD,
        }),
      ]);
      // Either accept won (reissue rejected with conflict) OR reissue won (accept rejected with invalid token).
      const fulfilledCount = [resReissue, resAccept].filter((r) => r.status === "fulfilled").length;
      expect(fulfilledCount).toBe(1);
    });
  }
);
