import { Writable } from "node:stream";
import { Types } from "mongoose";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import { INVITATION_EMAIL_DELIVERY_STATUSES } from "../../src/constants/enums";
import { logger } from "../../src/lib/logger";
import { NGOInvitation } from "../../src/models/NGOInvitation";
import { NGOProfile } from "../../src/models/NGOProfile";
import { DisabledEmailService } from "../../src/services/email.service";
import {
  bootstrapInitialOwnerMembership,
  type OwnerBootstrapSource,
} from "../../src/services/internal/ngoOwnerBootstrap";
import { createMembershipService } from "../../src/services/membership.service";
import { hashOpaqueToken } from "../../src/services/token.service";
import type { AuthenticatedUser } from "../../src/types/auth.types";

describe("Phase 4.4B Hardening — Unit & Redaction Checks", () => {
  it("4.4B-03: marks NGOProfile.adminUserId immutable creator/legacy metadata", () => {
    const path = NGOProfile.schema.path("adminUserId");
    expect(path.options.immutable).toBe(true);
  });

  it("4.4B-04: defines safe emailDeliveryStatus/attempt metadata on NGOInvitation without exposing tokenHash", async () => {
    expect(NGOInvitation.schema.path("tokenHash").options.select).toBe(false);
    expect(INVITATION_EMAIL_DELIVERY_STATUSES).toEqual([
      "PENDING",
      "SENT",
      "FAILED",
      "DISABLED",
    ]);

    const invite = new NGOInvitation({
      ngoProfileId: new Types.ObjectId(),
      invitedByUserId: new Types.ObjectId(),
      email: "member@example.org",
      role: "COORDINATOR",
      tokenHash: "b".repeat(64),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await invite.validate();
    expect(invite.emailDeliveryStatus).toBe("PENDING");
    expect(invite.emailDeliveryAttempts).toBe(0);
    expect(invite.tokenVersion).toBe(1);

    const badAttempts = new NGOInvitation({
      ngoProfileId: new Types.ObjectId(),
      invitedByUserId: new Types.ObjectId(),
      email: "member@example.org",
      role: "COORDINATOR",
      tokenHash: "b".repeat(64),
      expiresAt: new Date(Date.now() + 3600_000),
      emailDeliveryAttempts: -1,
    });
    await expect(badAttempts.validate()).rejects.toThrow();
  });

  it("FIN-02: isolates bootstrapInitialOwnerMembership outside MembershipService and validates bootstrapSource", async () => {
    const svc = createMembershipService();
    expect("createInitialOwnerMembership" in svc).toBe(false);
    expect("bootstrapInitialOwnerMembership" in svc).toBe(false);

    await expect(
      bootstrapInitialOwnerMembership({
        userId: new Types.ObjectId().toHexString(),
        ngoProfileId: new Types.ObjectId().toHexString(),
        bootstrapSource: "USER_ROUTE" as OwnerBootstrapSource,
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
  });

  it("4.4B-02: rejects inactive actor accounts before starting a transaction", async () => {
    const startSession = vi.fn();
    const svc = createMembershipService({ startSession });
    const inactiveActor: AuthenticatedUser = {
      id: new Types.ObjectId().toHexString(),
      email: "suspended@example.org",
      fullName: "Suspended User",
      role: "DONOR",
      accountStatus: "SUSPENDED",
      emailVerified: true,
      tokenVersion: 0,
      tokenId: "jti-1",
    };

    await expect(
      svc.acceptInvitation({
        actor: inactiveActor,
        rawToken: "some_raw_invitation_token_value_1234567890",
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "ACCOUNT_INACTIVE",
    });
    expect(startSession).not.toHaveBeenCalled();
  });

  it("4.4B-06: DisabledEmailService never logs raw token, tokenHash, or recipient email", async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString("utf8"));
        cb();
      },
    });
    const captureLogger = pino({ level: "warn" }, sink);
    const warnSpy = vi
      .spyOn(logger, "warn")
      .mockImplementation((obj: unknown, msg?: string) => {
        captureLogger.warn(obj as Record<string, unknown>, msg);
      });

    const rawToken = "SUPER_SECRET_INVITE_TOKEN_VALUE_DO_NOT_LOG_98765";
    const tokenHash = hashOpaqueToken(rawToken);
    const recipient = "private-invitee@example.org";

    try {
      const emailService = new DisabledEmailService();
      const res = await emailService.sendNgoInvitationEmail({
        to: recipient,
        ngoName: "Seva Kochi",
        role: "COORDINATOR",
        rawToken,
        expiresAt: new Date(Date.now() + 3600_000),
      });

      expect(res).toEqual({ delivered: false, provider: "disabled" });
      const combined = lines.join("");
      expect(combined).toContain("ngo_invitation");
      expect(combined).not.toContain(rawToken);
      expect(combined).not.toContain(tokenHash);
      expect(combined).not.toContain(recipient);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
