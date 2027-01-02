import crypto from "node:crypto";
import { Writable } from "node:stream";
import mongoose from "mongoose";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { logger } from "../../src/lib/logger";
import {
  ALL_MODELS,
  NGOInvitation,
  NGOMembership,
  NGOProfile,
  User,
} from "../../src/models";
import { DisabledEmailService, type EmailService } from "../../src/services/email.service";
import { bootstrapInitialOwnerMembership } from "../../src/services/internal/ngoOwnerBootstrap";
import { createMembershipService } from "../../src/services/membership.service";
import { hashOpaqueToken } from "../../src/services/token.service";
import type { AuthenticatedUser } from "../../src/types/auth.types";
import { runInTransaction } from "../../src/utils/transaction";

const RUN_LIVE_MONGO = process.env.RUN_MONGO_INTEGRATION === "true";
const BASE_URI = "mongodb://127.0.0.1:27017";
const TMP_DB = `socialsync_p44b_it_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

function asActor(user: {
  _id: { toString(): string };
  email: string;
  fullName: string;
  role: string;
  accountStatus?: string;
  emailVerified?: boolean;
}): AuthenticatedUser {
  return {
    id: user._id.toString(),
    email: user.email,
    fullName: user.fullName,
    role: user.role as AuthenticatedUser["role"],
    accountStatus: (user.accountStatus ?? "ACTIVE") as AuthenticatedUser["accountStatus"],
    emailVerified: user.emailVerified ?? true,
    tokenVersion: 0,
    tokenId: "jti-p44b-it",
  };
}

async function makeUser(
  email: string,
  role = "DONOR",
  accountStatus = "ACTIVE",
  emailVerified = true
) {
  return User.create({
    fullName: email.split("@")[0],
    email,
    passwordHash: "$2b$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyhash",
    role,
    accountStatus,
    emailVerified,
    tokenVersion: 0,
    refreshSessions: [],
    isDeleted: false,
  });
}

async function makeNgo(adminUserId: unknown, regNo: string, name: string) {
  return NGOProfile.create({
    adminUserId,
    organizationName: name,
    registrationNumber: regNo,
    description: `${name} description`,
    focusAreas: ["education"],
    address: {
      line1: "1 Main Rd",
      city: "Kochi",
      state: "Kerala",
      country: "India",
    },
    contactEmail: `contact-${regNo.toLowerCase()}@example.org`,
    verificationStatus: "VERIFIED",
    isDeleted: false,
  });
}

describe.skipIf(!RUN_LIVE_MONGO)(
  "Phase 4.4B Hardening — Live MongoDB rs0 Integration & Concurrency",
  () => {
    let dbVerifiedFresh = false;
    beforeAll(async () => {
      await mongoose.connect(`${BASE_URI}/${TMP_DB}?replicaSet=rs0`, {
        autoCreate: false,
        autoIndex: false,
      });

      const dbs = await mongoose.connection.db!
        .admin()
        .listDatabases({ nameOnly: true });
      if (dbs.databases.some((d) => d.name === TMP_DB)) {
        throw new Error(`Refusing to touch pre-existing database ${TMP_DB}`);
      }
      dbVerifiedFresh = true;

      if (ALL_MODELS.length !== 23) {
        throw new Error(`Expected 23 registered models, got ${ALL_MODELS.length}`);
      }
      for (const M of [User, NGOProfile, NGOMembership, NGOInvitation]) {
        await M.createCollection();
        await M.createIndexes();
      }
    }, 30_000);

    afterAll(async () => {
      if (
        dbVerifiedFresh &&
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === TMP_DB
      ) {
        await mongoose.connection.dropDatabase();
      }
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    }, 30_000);

    function createCapturingEmailService() {
      const captured: Array<{ to: string; rawToken: string }> = [];
      let mode: "send" | "fail-result" | "throw" | "disabled" = "send";
      const emailService: EmailService = {
        async sendVerificationEmail() {
          return { delivered: false, provider: "test" };
        },
        async sendPasswordResetEmail() {
          return { delivered: false, provider: "test" };
        },
        async sendNgoInvitationEmail({ to, rawToken }) {
          captured.push({ to, rawToken });
          if (mode === "throw") {
            throw new Error("Simulated SMTP outage");
          }
          if (mode === "fail-result") {
            return { delivered: false, provider: "smtp-mock" };
          }
          if (mode === "disabled") {
            return new DisabledEmailService().sendNgoInvitationEmail({
              to,
              ngoName: "Test NGO",
              role: "COORDINATOR",
              rawToken,
              expiresAt: new Date(Date.now() + 3600_000),
            });
          }
          return { delivered: true, provider: "smtp-mock" };
        },
      };
      return {
        emailService,
        captured,
        setMode(next: typeof mode) {
          mode = next;
        },
      };
    }

    it("covers ACTIVE/SUSPENDED member invites, non-member & specialist denials, and bootstrap owner guard", async () => {
      const { emailService, captured } = createCapturingEmailService();
      const svc = createMembershipService({ emailService });

      const owner = await makeUser("h-owner1@example.org", "NGO_ADMIN");
      const admin = await makeUser("h-admin1@example.org", "DONOR");
      const coord = await makeUser("h-coord1@example.org", "VOLUNTEER");
      const fin = await makeUser("h-fin1@example.org", "DONOR");
      const camp = await makeUser("h-camp1@example.org", "DONOR");
      const outsider = await makeUser("h-outsider1@example.org", "NGO_ADMIN");
      const suspendedMember = await makeUser("h-susp1@example.org", "DONOR");

      const ngo = await makeNgo(owner._id, "HARD-001", "Hardening NGO 1");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });

      // Duplicate initial owner bootstrap rejected
      await expect(
        bootstrapInitialOwnerMembership({
          userId: admin._id.toString(),
          ngoProfileId: ngo._id.toString(),
          bootstrapSource: "NGO_CREATION",
        })
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

      // Invite & accept admin, coord, fin, camp, suspendedMember
      for (const [u, role] of [
        [admin, "NGO_ADMIN"],
        [coord, "COORDINATOR"],
        [fin, "FINANCE_MANAGER"],
        [camp, "CAMPAIGN_MANAGER"],
        [suspendedMember, "COORDINATOR"],
      ] as const) {
        await svc.createInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          email: u.email,
          role,
        });
        await svc.acceptInvitation({
          actor: asActor(u),
          rawToken: captured.at(-1)!.rawToken,
        });
      }

      // Suspend suspendedMember
      const suspDoc = await NGOMembership.findOne({
        userId: suspendedMember._id,
        ngoProfileId: ngo._id,
      }).lean();
      await svc.suspendMember({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        targetMembershipId: suspDoc!._id.toString(),
        reason: "policy review",
        expectedVersion: suspDoc!.membershipVersion,
      });

      // 1. Invite ACTIVE existing member rejected
      await expect(
        svc.createInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          email: coord.email,
          role: "COORDINATOR",
        })
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

      // 2. Invite SUSPENDED existing member rejected
      await expect(
        svc.createInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          email: suspendedMember.email,
          role: "COORDINATOR",
        })
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

      // 9. Non-member (even with global NGO_ADMIN role) cannot list members
      await expect(
        svc.listMembersForNgo({
          actor: asActor(outsider),
          ngoProfileId: ngo._id.toString(),
        })
      ).rejects.toMatchObject({ statusCode: 403, code: "TENANT_ACCESS_DENIED" });

      // 10. Specialist roles cannot manage memberships or invitations
      for (const specialist of [coord, fin, camp]) {
        await expect(
          svc.listMembersForNgo({
            actor: asActor(specialist),
            ngoProfileId: ngo._id.toString(),
          })
        ).rejects.toMatchObject({
          statusCode: 403,
          code: "INSUFFICIENT_PERMISSION",
        });
        await expect(
          svc.createInvitation({
            actor: asActor(specialist),
            ngoProfileId: ngo._id.toString(),
            email: "new@example.org",
            role: "COORDINATOR",
          })
        ).rejects.toMatchObject({
          statusCode: 403,
          code: "INSUFFICIENT_PERMISSION",
        });
        await expect(
          svc.listInvitationsForNgo({
            actor: asActor(specialist),
            ngoProfileId: ngo._id.toString(),
          })
        ).rejects.toMatchObject({
          statusCode: 403,
          code: "INSUFFICIENT_PERMISSION",
        });
      }

      // 8. Ownership transfer preserves immutable NGOProfile.adminUserId
      const xfer = await svc.transferOwnership({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        targetMemberUserId: admin._id.toString(),
      });
      expect(xfer.newOwner.role).toBe("NGO_OWNER");
      expect(xfer.previousOwner.role).toBe("NGO_ADMIN");
      expect(xfer.previousOwner.status).toBe("ACTIVE");
      const ngoAfter = await NGOProfile.findById(ngo._id).lean();
      expect(ngoAfter!.adminUserId.toString()).toBe(owner._id.toString());

      // Active owner count must remain >= 1
      expect(
        await NGOMembership.countDocuments({
          ngoProfileId: ngo._id,
          role: "NGO_OWNER",
          status: "ACTIVE",
        })
      ).toBe(1);
    });

    it("4.4B-01: serializes concurrent membership revocation vs invitation creation", async () => {
      const { emailService } = createCapturingEmailService();
      const svc = createMembershipService({ emailService });

      const owner = await makeUser("race-owner@example.org", "NGO_ADMIN");
      const admin = await makeUser("race-admin@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-002", "Hardening NGO 2");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });
      const adminMem = await NGOMembership.create({
        userId: admin._id,
        ngoProfileId: ngo._id,
        role: "NGO_ADMIN",
        status: "ACTIVE",
        membershipVersion: 1,
      });

      const [revokeRes, inviteRes] = await Promise.allSettled([
        svc.revokeMember({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          targetMembershipId: adminMem._id.toString(),
          expectedVersion: 1,
          reason: "immediate offboard",
        }),
        svc.createInvitation({
          actor: asActor(admin),
          ngoProfileId: ngo._id.toString(),
          email: "raced-invitee@example.org",
          role: "COORDINATOR",
        }),
      ]);

      expect(revokeRes.status).toBe("fulfilled");
      const createdInvites = await NGOInvitation.find({
        ngoProfileId: ngo._id,
        email: "raced-invitee@example.org",
      }).lean();
      // If revoke ran first, invite MUST be rejected with no row created.
      // If invite ran strictly BEFORE revoke committed, invite is valid pre-revocation.
      if (inviteRes.status === "rejected") {
        expect(createdInvites).toHaveLength(0);
      } else {
        expect(createdInvites).toHaveLength(1);
        const revokeAt = (revokeRes as PromiseFulfilledResult<{ revokedAt?: Date }>).value.revokedAt!;
        expect(createdInvites[0].createdAt!.getTime()).toBeLessThanOrEqual(
          revokeAt.getTime()
        );
      }
      // Subsequent invite by revoked admin MUST always fail.
      await expect(
        svc.createInvitation({
          actor: asActor(admin),
          ngoProfileId: ngo._id.toString(),
          email: "after-revoke@example.org",
          role: "COORDINATOR",
        })
      ).rejects.toMatchObject({ statusCode: 403, code: "TENANT_ACCESS_DENIED" });
    });

    it("4.4B-02: rejects inactive users and archived/deleted NGOs on acceptance", async () => {
      const { emailService, captured } = createCapturingEmailService();
      const svc = createMembershipService({ emailService });

      const owner = await makeUser("def-owner@example.org", "NGO_ADMIN");
      const userInactive = await makeUser("def-inactive@example.org", "DONOR", "ACTIVE");
      const userArchived = await makeUser("def-arch@example.org", "DONOR", "ACTIVE");
      const ngo = await makeNgo(owner._id, "HARD-003", "Hardening NGO 3");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });

      await svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: userInactive.email,
        role: "COORDINATOR",
      });
      const inactiveTok = captured.at(-1)!.rawToken;

      // Suspend user in DB while caller still presents stale ACTIVE actor snapshot
      await User.updateOne(
        { _id: userInactive._id },
        { $set: { accountStatus: "SUSPENDED" } }
      );
      await expect(
        svc.acceptInvitation({
          actor: asActor(userInactive), // stale ACTIVE snapshot
          rawToken: inactiveTok,
        })
      ).rejects.toMatchObject({ statusCode: 403, code: "ACCOUNT_INACTIVE" });

      // Archived/deleted NGO cannot accept invitations
      await svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: userArchived.email,
        role: "COORDINATOR",
      });
      const archTok = captured.at(-1)!.rawToken;
      await NGOProfile.updateOne({ _id: ngo._id }, { $set: { isDeleted: true } });

      await expect(
        svc.acceptInvitation({
          actor: asActor(userArchived),
          rawToken: archTok,
        })
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

      expect(
        await NGOMembership.findOne({
          userId: userArchived._id,
          ngoProfileId: ngo._id,
        }).lean()
      ).toBeNull();
    });

    it("4.4B-06: allows only ONE winner under concurrent acceptInvitation vs revokeInvitation", async () => {
      const { emailService, captured } = createCapturingEmailService();
      const svc = createMembershipService({ emailService });

      const owner = await makeUser("ar-owner@example.org", "NGO_ADMIN");
      const invitee = await makeUser("ar-invitee@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-004", "Hardening NGO 4");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });

      const inv = await svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: invitee.email,
        role: "COORDINATOR",
      });
      const tok = captured.at(-1)!.rawToken;

      const [acceptRes, revokeRes] = await Promise.allSettled([
        svc.acceptInvitation({ actor: asActor(invitee), rawToken: tok }),
        svc.revokeInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          invitationId: inv.invitation.id,
          reason: "cancelled",
        }),
      ]);

      const fulfilled = [acceptRes, revokeRes].filter(
        (r) => r.status === "fulfilled"
      ).length;
      const rejected = [acceptRes, revokeRes].filter(
        (r) => r.status === "rejected"
      ).length;
      expect(fulfilled).toBe(1);
      expect(rejected).toBe(1);

      const finalInvite = await NGOInvitation.findById(inv.invitation.id).lean();
      const finalMem = await NGOMembership.findOne({
        userId: invitee._id,
        ngoProfileId: ngo._id,
      }).lean();

      if (acceptRes.status === "fulfilled") {
        expect(finalInvite!.status).toBe("ACCEPTED");
        expect(finalMem?.status).toBe("ACTIVE");
      } else {
        expect(finalInvite!.status).toBe("REVOKED");
        expect(finalMem).toBeNull();
      }
    });

    it("FIN-05: protects last active NGO_OWNER with LAST_OWNER_PROTECTED and blocks peer/self removal when >1 owner", async () => {
      const { emailService } = createCapturingEmailService();
      const svc = createMembershipService({ emailService });

      const owner = await makeUser("lo-owner@example.org", "NGO_ADMIN");
      const admin = await makeUser("lo-admin@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-005", "Hardening NGO 5");
      const ownerMem = await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });

      // Sole active NGO_OWNER directly reaches LAST_OWNER_PROTECTED (not masked by self-guard)
      await expect(
        svc.suspendMember({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          targetMembershipId: ownerMem.id,
          expectedVersion: 1,
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "LAST_OWNER_PROTECTED",
      });
      await expect(
        svc.revokeMember({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          targetMembershipId: ownerMem.id,
          expectedVersion: 1,
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "LAST_OWNER_PROTECTED",
      });

      // Non-owner NGO_ADMIN still gets 403 PRIVILEGE_ESCALATION_DENIED (no owner-count leak)
      const adminMem = await NGOMembership.create({
        userId: admin._id,
        ngoProfileId: ngo._id,
        role: "NGO_ADMIN",
        status: "ACTIVE",
        membershipVersion: 1,
      });
      await expect(
        svc.revokeMember({
          actor: asActor(admin),
          ngoProfileId: ngo._id.toString(),
          targetMembershipId: ownerMem.id,
          expectedVersion: 1,
        })
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "PRIVILEGE_ESCALATION_DENIED",
      });
      void adminMem;

      // With 2 active owners (simulated co-owner), self-revoke still hits 403 PRIVILEGE_ESCALATION_DENIED
      await NGOMembership.create({
        userId: (await makeUser("lo-owner2@example.org", "NGO_ADMIN"))._id,
        ngoProfileId: ngo._id,
        role: "NGO_OWNER",
        status: "ACTIVE",
        membershipVersion: 1,
      });
      await expect(
        svc.revokeMember({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          targetMembershipId: ownerMem.id,
          expectedVersion: 1,
        })
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "PRIVILEGE_ESCALATION_DENIED",
      });

      expect(
        await NGOMembership.countDocuments({
          ngoProfileId: ngo._id,
          role: "NGO_OWNER",
          status: "ACTIVE",
        })
      ).toBe(2);
    });

    it("4.4B-04: records FAILED/DISABLED delivery state accurately and invalidates old token on reissue", async () => {
      const cap = createCapturingEmailService();
      const svc = createMembershipService({ emailService: cap.emailService });

      const owner = await makeUser("em-owner@example.org", "NGO_ADMIN");
      const invitee = await makeUser("em-invitee@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-006", "Hardening NGO 6");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });

      // Capture logger to confirm no secrets leak on thrown provider error
      const logLines: string[] = [];
      const sink = new Writable({
        write(chunk, _enc, cb) {
          logLines.push(chunk.toString("utf8"));
          cb();
        },
      });
      const testLogger = pino({ level: "warn" }, sink);
      const warnSpy = vi
        .spyOn(logger, "warn")
        .mockImplementation((obj: unknown, msg?: string) => {
          testLogger.warn(obj as Record<string, unknown>, msg);
        });

      try {
        // 1. Thrown SMTP error -> recoverable FAILED state
        cap.setMode("throw");
        const failedThrow = await svc.createInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          email: invitee.email,
          role: "COORDINATOR",
        });
        const oldToken = cap.captured.at(-1)!.rawToken;
        expect(failedThrow.emailDelivery.delivered).toBe(false);
        expect(failedThrow.invitation.status).toBe("PENDING");
        expect(failedThrow.invitation.emailDeliveryStatus).toBe("FAILED");
        expect(failedThrow.invitation.emailDeliveryAttempts).toBe(1);
        expect(logLines.join("")).not.toContain(oldToken);
        expect(logLines.join("")).not.toContain(hashOpaqueToken(oldToken));
        expect(logLines.join("")).not.toContain(invitee.email);

        // 2. Provider returning delivered: false -> still FAILED
        cap.setMode("fail-result");
        const failedResult = await svc.reissueInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          invitationId: failedThrow.invitation.id,
        });
        const secondToken = cap.captured.at(-1)!.rawToken;
        expect(failedResult.emailDelivery.delivered).toBe(false);
        expect(failedResult.invitation.emailDeliveryStatus).toBe("FAILED");
        expect(failedResult.invitation.emailDeliveryAttempts).toBe(2);
        expect(failedResult.invitation.reissuedAt).toBeDefined();

        // 3. Reissue with DisabledEmailService -> DISABLED (never claims delivered)
        cap.setMode("disabled");
        const disabledResult = await svc.reissueInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          invitationId: failedThrow.invitation.id,
        });
        const thirdToken = cap.captured.at(-1)!.rawToken;
        expect(disabledResult.emailDelivery).toEqual({
          delivered: false,
          provider: "disabled",
        });
        expect(disabledResult.invitation.emailDeliveryStatus).toBe("DISABLED");
        expect(disabledResult.invitation.emailDeliveryAttempts).toBe(3);

        // 4. Successful reissue -> SENT; old tokens strictly INVALID
        cap.setMode("send");
        const sentResult = await svc.reissueInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          invitationId: failedThrow.invitation.id,
        });
        const finalToken = cap.captured.at(-1)!.rawToken;
        expect(sentResult.emailDelivery.delivered).toBe(true);
        expect(sentResult.invitation.emailDeliveryStatus).toBe("SENT");
        expect(sentResult.invitation.emailDeliveryAttempts).toBe(4);
        expect(finalToken).not.toBe(oldToken);
        expect(finalToken).not.toBe(secondToken);
        expect(finalToken).not.toBe(thirdToken);

        // Old tokens rejected
        for (const stale of [oldToken, secondToken, thirdToken]) {
          await expect(
            svc.acceptInvitation({ actor: asActor(invitee), rawToken: stale })
          ).rejects.toMatchObject({
            statusCode: 400,
            code: "INVITATION_INVALID",
          });
        }

        // Latest token succeeds
        const accepted = await svc.acceptInvitation({
          actor: asActor(invitee),
          rawToken: finalToken,
        });
        expect(accepted.membership.status).toBe("ACTIVE");
        expect(accepted.invitation.status).toBe("ACCEPTED");
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("FIN-01: prevents delayed stale email delivery result from overwriting newer reissue state", async () => {
      let callIndex = 0;
      let releaseFirstSend!: () => void;
      const firstSendGate = new Promise<void>((resolve) => {
        releaseFirstSend = resolve;
      });
      let markFirstEntered!: () => void;
      const firstEntered = new Promise<void>((resolve) => {
        markFirstEntered = resolve;
      });
      const tokens: string[] = [];

      const deferredEmailService: EmailService = {
        async sendVerificationEmail() {
          return { delivered: false, provider: "test" };
        },
        async sendPasswordResetEmail() {
          return { delivered: false, provider: "test" };
        },
        async sendNgoInvitationEmail({ rawToken }) {
          tokens.push(rawToken);
          callIndex += 1;
          if (callIndex === 1) {
            markFirstEntered();
            await firstSendGate;
            // Delayed failure from older tokenVersion=1
            throw new Error("Delayed SMTP failure");
          }
          // Newer reissue tokenVersion=2 succeeds immediately
          return { delivered: true, provider: "smtp-new" };
        },
      };

      const svc = createMembershipService({ emailService: deferredEmailService });
      const owner = await makeUser("fence-owner@example.org", "NGO_ADMIN");
      const invitee = await makeUser("fence-invitee@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-007", "Hardening NGO 7");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });

      // Start createInvitation (tokenVersion=1) and pause inside post-commit send
      const createPromise = svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: invitee.email,
        role: "COORDINATOR",
      });
      await firstEntered;

      const createdRow = await NGOInvitation.findOne({
        ngoProfileId: ngo._id,
        email: invitee.email,
      }).lean();
      expect(createdRow!.tokenVersion).toBe(1);

      // Concurrent reissue (tokenVersion=2) commits and records SENT
      const reissueRes = await svc.reissueInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        invitationId: createdRow!._id.toString(),
      });
      expect(reissueRes.invitation.tokenVersion).toBe(2);
      expect(reissueRes.invitation.emailDeliveryStatus).toBe("SENT");
      expect(reissueRes.invitation.emailDeliveryProvider).toBe("smtp-new");
      expect(reissueRes.staleResultIgnored).toBe(false);

      // Release delayed FAILED send for stale tokenVersion=1
      releaseFirstSend();
      const staleCreateRes = await createPromise;
      expect(staleCreateRes.staleResultIgnored).toBe(true);
      expect(staleCreateRes.invitation.tokenVersion).toBe(2);
      expect(staleCreateRes.invitation.emailDeliveryStatus).toBe("SENT");

      // Confirm DB state was NOT overwritten by delayed attempt
      const persisted = await NGOInvitation.findById(createdRow!._id)
        .select("+tokenHash")
        .lean();
      expect(persisted!.tokenVersion).toBe(2);
      expect(persisted!.tokenHash).toBe(hashOpaqueToken(tokens[1]));
      expect(persisted!.emailDeliveryStatus).toBe("SENT");
      expect(persisted!.emailDeliveryProvider).toBe("smtp-new");
      expect(persisted!.emailDeliveryAttempts).toBe(1);
    });

    it("FIN-05: serializes concurrent reissue-vs-reissue and accept-vs-reissue cleanly", async () => {
      const cap = createCapturingEmailService();
      const svc = createMembershipService({ emailService: cap.emailService });
      const owner = await makeUser("rr-owner@example.org", "NGO_ADMIN");
      const admin = await makeUser("rr-admin@example.org", "DONOR");
      const invitee = await makeUser("rr-invitee@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-008", "Hardening NGO 8");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });
      await NGOMembership.create({
        userId: admin._id,
        ngoProfileId: ngo._id,
        role: "NGO_ADMIN",
        status: "ACTIVE",
        membershipVersion: 1,
      });

      const created = await svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: invitee.email,
        role: "COORDINATOR",
      });
      const initialToken = cap.captured.at(-1)!.rawToken;

      // Concurrent reissue vs reissue
      const [r1, r2] = await Promise.allSettled([
        svc.reissueInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          invitationId: created.invitation.id,
        }),
        svc.reissueInvitation({
          actor: asActor(admin),
          ngoProfileId: ngo._id.toString(),
          invitationId: created.invitation.id,
        }),
      ]);
      expect(r1.status).toBe("fulfilled");
      expect(r2.status).toBe("fulfilled");

      const afterDoubleReissue = await NGOInvitation.findById(created.invitation.id)
        .select("+tokenHash")
        .lean();
      expect(afterDoubleReissue!.tokenVersion).toBe(3);

      // Initial token must be strictly invalid; only matching final hash succeeds
      await expect(
        svc.acceptInvitation({ actor: asActor(invitee), rawToken: initialToken })
      ).rejects.toMatchObject({ statusCode: 400, code: "INVITATION_INVALID" });

      const winnerToken = cap.captured.find(
        (c) => hashOpaqueToken(c.rawToken) === afterDoubleReissue!.tokenHash
      )!.rawToken;
      const staleReissueToken = cap.captured.find(
        (c) =>
          c.rawToken !== initialToken && c.rawToken !== winnerToken
      )!.rawToken;
      await expect(
        svc.acceptInvitation({
          actor: asActor(invitee),
          rawToken: staleReissueToken,
        })
      ).rejects.toMatchObject({ statusCode: 400, code: "INVITATION_INVALID" });

      // Concurrent accept (using winnerToken) vs reissue
      const emailCountBefore = cap.captured.length;
      const [acceptRes, reissueRes] = await Promise.allSettled([
        svc.acceptInvitation({ actor: asActor(invitee), rawToken: winnerToken }),
        svc.reissueInvitation({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          invitationId: created.invitation.id,
        }),
      ]);
      const finalInvite = await NGOInvitation.findById(created.invitation.id).lean();
      const finalMem = await NGOMembership.findOne({
        userId: invitee._id,
        ngoProfileId: ngo._id,
      }).lean();

      if (acceptRes.status === "fulfilled") {
        expect(reissueRes.status).toBe("rejected");
        expect(finalInvite!.status).toBe("ACCEPTED");
        expect(finalMem?.status).toBe("ACTIVE");
        expect(cap.captured.length).toBe(emailCountBefore); // no email sent after accept won
      } else {
        expect(reissueRes.status).toBe("fulfilled");
        expect(finalInvite!.status).toBe("PENDING");
        expect(finalMem).toBeNull();
      }
    });

    it("FIN-03 & FIN-04: serializes NGO archive vs acceptInvitation and member revoke vs revokeInvitation", async () => {
      const cap = createCapturingEmailService();
      const svc = createMembershipService({ emailService: cap.emailService });
      const owner = await makeUser("ar2-owner@example.org", "NGO_ADMIN");
      const admin = await makeUser("ar2-admin@example.org", "DONOR");
      const invitee1 = await makeUser("ar2-inv1@example.org", "DONOR");
      const invitee2 = await makeUser("ar2-inv2@example.org", "DONOR");
      const ngo = await makeNgo(owner._id, "HARD-009", "Hardening NGO 9");
      await bootstrapInitialOwnerMembership({
        userId: owner._id.toString(),
        ngoProfileId: ngo._id.toString(),
        bootstrapSource: "NGO_CREATION",
      });
      const adminMem = await NGOMembership.create({
        userId: admin._id,
        ngoProfileId: ngo._id,
        role: "NGO_ADMIN",
        status: "ACTIVE",
        membershipVersion: 1,
      });

      // FIN-04: concurrent member revoke vs revokeInvitation by that member
      const invForRevoke = await svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: invitee2.email,
        role: "COORDINATOR",
      });
      const [revokeActorRes, revokeInvRes] = await Promise.allSettled([
        svc.revokeMember({
          actor: asActor(owner),
          ngoProfileId: ngo._id.toString(),
          targetMembershipId: adminMem._id.toString(),
          expectedVersion: 1,
          reason: "offboard",
        }),
        svc.revokeInvitation({
          actor: asActor(admin),
          ngoProfileId: ngo._id.toString(),
          invitationId: invForRevoke.invitation.id,
        }),
      ]);
      expect(revokeActorRes.status).toBe("fulfilled");
      const revInvAfter = await NGOInvitation.findById(invForRevoke.invitation.id).lean();
      if (revokeInvRes.status === "rejected") {
        expect(revInvAfter!.status).toBe("PENDING");
      } else {
        expect(revInvAfter!.status).toBe("REVOKED");
      }
      // Post-revoke call by revoked admin MUST fail with 403 TENANT_ACCESS_DENIED
      await expect(
        svc.revokeInvitation({
          actor: asActor(admin),
          ngoProfileId: ngo._id.toString(),
          invitationId: invForRevoke.invitation.id,
        })
      ).rejects.toMatchObject({ statusCode: 403, code: "TENANT_ACCESS_DENIED" });

      // FIN-03: concurrent NGO archive (transactional isDeleted=true) vs acceptInvitation
      await svc.createInvitation({
        actor: asActor(owner),
        ngoProfileId: ngo._id.toString(),
        email: invitee1.email,
        role: "COORDINATOR",
      });
      const acceptTok = cap.captured.at(-1)!.rawToken;

      const archiveFn = () =>
        runInTransaction(
          () => mongoose.connection.startSession(),
          async (session) => {
            await NGOProfile.updateOne(
              { _id: ngo._id, isDeleted: false },
              { $set: { isDeleted: true } },
              { session }
            );
          }
        );

      const [archiveRes, acceptRes] = await Promise.allSettled([
        archiveFn(),
        svc.acceptInvitation({ actor: asActor(invitee1), rawToken: acceptTok }),
      ]);
      expect(archiveRes.status).toBe("fulfilled");
      const finalNgo = await NGOProfile.findById(ngo._id).lean();
      expect(finalNgo!.isDeleted).toBe(true);
      const memAfter = await NGOMembership.findOne({
        userId: invitee1._id,
        ngoProfileId: ngo._id,
      }).lean();
      const invAfter = await NGOInvitation.findOne({
        ngoProfileId: ngo._id,
        email: invitee1.email,
      }).lean();

      if (acceptRes.status === "rejected") {
        expect(memAfter).toBeNull();
        expect(invAfter!.status).toBe("PENDING");
      } else {
        expect(memAfter?.status).toBe("ACTIVE");
        expect(invAfter!.status).toBe("ACCEPTED");
      }
    });
  }
);
