import mongoose, { Types, type ClientSession } from "mongoose";
import {
  type InvitationEmailDeliveryStatus,
  type InvitationStatus,
  type MembershipStatus,
  type NgoInvitableRole,
  type NgoMembershipRole,
  NGO_INVITABLE_ROLES,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { PERMISSIONS, type Permission } from "../constants/permissions";
import { NGOInvitation, type INGOInvitation } from "../models/NGOInvitation";
import { NGOMembership, type INGOMembership } from "../models/NGOMembership";
import { NGOProfile } from "../models/NGOProfile";
import { User } from "../models/User";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantContext } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import { isValidObjectIdString, withTenantFilter } from "../utils/tenantQuery";
import { runInTransaction } from "../utils/transaction";
import {
  canManageNgoMembership,
  checkPermission,
  resolveNgoRolePermissions,
} from "./authorization.service";
import {
  createEmailService,
  type EmailDeliveryResult,
  type EmailService,
} from "./email.service";
import type { DevEmailOutbox } from "./devEmailOutbox";
import { generateOpaqueToken, hashOpaqueToken } from "./token.service";
import { lockNgoAnchor } from "./internal/ngoAnchor";

export const DEFAULT_INVITATION_TTL_MS = 72 * 3_600_000; // 72 hours
const INVITABLE_ROLE_SET = new Set<string>(NGO_INVITABLE_ROLES);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SafeMembershipDto {
  id: string;
  userId: string;
  ngoProfileId: string;
  role: NgoMembershipRole;
  status: MembershipStatus;
  membershipVersion: number;
  memberName?: string;
  memberEmail?: string;
  organizationName?: string;
  sourceInvitationId?: string;
  invitedByUserId?: string;
  joinedAt: Date;
  suspendedAt?: Date;
  revokedAt?: Date;
  statusReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SafeInvitationDto {
  id: string;
  ngoProfileId: string;
  invitedByUserId: string;
  email: string;
  role: NgoInvitableRole;
  status: InvitationStatus;
  tokenVersion: number;
  expiresAt: Date;
  acceptedByUserId?: string;
  acceptedAt?: Date;
  revokedByUserId?: string;
  revokedAt?: Date;
  revokeReason?: string;
  emailDeliveryStatus: InvitationEmailDeliveryStatus;
  emailDeliveryAttempts: number;
  lastEmailAttemptAt?: Date;
  emailDeliveryProvider?: string;
  reissuedAt?: Date;
  reissuedByUserId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface MembershipServiceDeps {
  emailService?: EmailService;
  /** Optional development-only in-memory email outbox (never active in production). */
  devOutbox?: DevEmailOutbox;
  now?: () => Date;
  invitationTtlMs?: number;
  startSession?: () => Promise<ClientSession>;
}

function toSafeMembershipDto(
  doc: INGOMembership & { _id: { toString(): string } }
): SafeMembershipDto {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    ngoProfileId: doc.ngoProfileId.toString(),
    role: doc.role,
    status: doc.status,
    membershipVersion: doc.membershipVersion,
    ...(doc.sourceInvitationId
      ? { sourceInvitationId: doc.sourceInvitationId.toString() }
      : {}),
    ...(doc.invitedByUserId
      ? { invitedByUserId: doc.invitedByUserId.toString() }
      : {}),
    joinedAt: doc.joinedAt,
    ...(doc.suspendedAt ? { suspendedAt: doc.suspendedAt } : {}),
    ...(doc.revokedAt ? { revokedAt: doc.revokedAt } : {}),
    ...(doc.statusReason ? { statusReason: doc.statusReason } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

function toSafeInvitationDto(
  doc: INGOInvitation & { _id: { toString(): string } }
): SafeInvitationDto {
  return {
    id: doc._id.toString(),
    ngoProfileId: doc.ngoProfileId.toString(),
    invitedByUserId: doc.invitedByUserId.toString(),
    email: doc.email,
    role: doc.role,
    status: doc.status,
    tokenVersion: doc.tokenVersion ?? 1,
    expiresAt: doc.expiresAt,
    ...(doc.acceptedByUserId
      ? { acceptedByUserId: doc.acceptedByUserId.toString() }
      : {}),
    ...(doc.acceptedAt ? { acceptedAt: doc.acceptedAt } : {}),
    ...(doc.revokedByUserId
      ? { revokedByUserId: doc.revokedByUserId.toString() }
      : {}),
    ...(doc.revokedAt ? { revokedAt: doc.revokedAt } : {}),
    ...(doc.revokeReason ? { revokeReason: doc.revokeReason } : {}),
    emailDeliveryStatus: doc.emailDeliveryStatus ?? "PENDING",
    emailDeliveryAttempts: doc.emailDeliveryAttempts ?? 0,
    ...(doc.lastEmailAttemptAt ? { lastEmailAttemptAt: doc.lastEmailAttemptAt } : {}),
    ...(doc.emailDeliveryProvider
      ? { emailDeliveryProvider: doc.emailDeliveryProvider }
      : {}),
    ...(doc.reissuedAt ? { reissuedAt: doc.reissuedAt } : {}),
    ...(doc.reissuedByUserId
      ? { reissuedByUserId: doc.reissuedByUserId.toString() }
      : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

function parseObjectId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !EMAIL_REGEX.test(normalized)) {
    throw ApiError.badRequest(
      "Valid email address is required",
      ERROR_CODES.VALIDATION_ERROR
    );
  }
  return normalized;
}

/**
 * Resolves the actor's live NGO membership from MongoDB and verifies the
 * requested NGO-scoped permission using the Subphase 4.4A pure RBAC resolver.
 *
 * Security invariant: NEVER derives NGO authority from `actor.role` (User.role)
 * or from client-supplied tenant roles/permissions.
 */
async function resolveVerifiedActorMembership(input: {
  actor: AuthenticatedUser;
  ngoId: Types.ObjectId;
  requiredPermission: Permission;
  session?: ClientSession;
}): Promise<{
  ngoName: string;
  membership: INGOMembership & { _id: Types.ObjectId };
  tenantContext: TenantContext;
}> {
  const ngoQuery = NGOProfile.findOne({ _id: input.ngoId, isDeleted: false }).select(
    "organizationName verificationStatus"
  );
  if (input.session) ngoQuery.session(input.session);
  const ngo = await ngoQuery.lean();
  if (!ngo) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "Access to NGO tenant is denied",
      ERROR_CODES.TENANT_ACCESS_DENIED
    );
  }

  const membershipQuery = NGOMembership.findOne({
    userId: parseObjectId(input.actor.id, "actor userId"),
    ngoProfileId: input.ngoId,
    status: "ACTIVE",
  });
  if (input.session) membershipQuery.session(input.session);
  const membership = (await membershipQuery.lean()) as unknown as
    | (INGOMembership & { _id: Types.ObjectId })
    | null;

  if (!membership) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "Access to NGO tenant is denied",
      ERROR_CODES.TENANT_ACCESS_DENIED
    );
  }

  const tenantContext: TenantContext = Object.freeze({
    ngoProfileId: input.ngoId.toHexString(),
    verificationStatus: ngo.verificationStatus,
    membershipId: membership._id.toHexString(),
    tenantRole: membership.role,
    membershipVersion: membership.membershipVersion,
    permissions: resolveNgoRolePermissions(membership.role),
  });

  const decision = checkPermission(
    { actor: input.actor, tenantContext },
    input.requiredPermission,
    "NGO"
  );
  if (!decision.allowed) {
    throw new ApiError(
      decision.statusCode,
      "You do not have permission to perform this action",
      decision.errorCode ?? ERROR_CODES.INSUFFICIENT_PERMISSION
    );
  }

  return { ngoName: ngo.organizationName, membership, tenantContext };
}

/**
 * Dispatches invitation email STRICTLY post-commit and conditionally persists
 * delivery metadata fenced by `(expectedTokenHash, expectedTokenVersion)` (FIN-01).
 *
 * If a concurrent reissue rotated the token while this send was in flight, the
 * conditional update matches 0 rows and leaves the newer token's delivery state
 * untouched. If MongoDB itself fails after the provider already sent, the error
 * propagates honestly without pretending delivery state was persisted.
 */
async function deliverAndRecordInvitationEmail(input: {
  emailService: EmailService;
  devOutbox?: DevEmailOutbox;
  invitationId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  expectedTokenHash: string;
  expectedTokenVersion: number;
  to: string;
  ngoName: string;
  role: string;
  inviterName?: string;
  rawToken: string;
  expiresAt: Date;
  attemptTime: Date;
}): Promise<{
  invitation: SafeInvitationDto;
  emailDelivery: EmailDeliveryResult;
  staleResultIgnored: boolean;
}> {
  let emailDelivery: EmailDeliveryResult;
  let deliveryStatus: InvitationEmailDeliveryStatus;

  try {
    emailDelivery = await input.emailService.sendNgoInvitationEmail({
      to: input.to,
      ngoName: input.ngoName,
      role: input.role,
      inviterName: input.inviterName,
      rawToken: input.rawToken,
      expiresAt: input.expiresAt,
    });
    if (emailDelivery.delivered) {
      deliveryStatus = "SENT";
    } else if (emailDelivery.provider === "disabled") {
      deliveryStatus = "DISABLED";
    } else {
      deliveryStatus = "FAILED";
    }
  } catch {
    // Never log raw token, tokenHash, recipient email, or provider internals.
    logger.warn(
      { purpose: "ngo_invitation", event: "email_delivery_failed" },
      "Invitation email delivery failed; invitation remains recoverable via reissue"
    );
    emailDelivery = { delivered: false, provider: "error" };
    deliveryStatus = "FAILED";
  }

  const shouldCaptureInDevOutbox = Boolean(
    input.devOutbox &&
      deliveryStatus === "DISABLED" &&
      input.expiresAt > input.attemptTime
  );
  const recordedProvider = shouldCaptureInDevOutbox
    ? "dev_outbox"
    : emailDelivery.provider.slice(0, 60);

  let updated: (INGOInvitation & { _id: Types.ObjectId }) | null;
  try {
    updated = (await NGOInvitation.findOneAndUpdate(
      withTenantFilter(
        { ngoProfileId: input.ngoProfileId },
        {
          _id: input.invitationId,
          tokenHash: input.expectedTokenHash,
          tokenVersion: input.expectedTokenVersion,
          ...(shouldCaptureInDevOutbox ? { status: "PENDING" } : {}),
        }
      ),
      {
        $set: {
          emailDeliveryStatus: deliveryStatus,
          emailDeliveryProvider: recordedProvider,
          lastEmailAttemptAt: input.attemptTime,
        },
        $inc: { emailDeliveryAttempts: 1 },
      },
      { returnDocument: "after" }
    ).lean()) as unknown as (INGOInvitation & { _id: Types.ObjectId }) | null;
  } catch (err) {
    // Honest failure reporting: never claim status was persisted if MongoDB errored.
    logger.error(
      { purpose: "ngo_invitation", event: "email_delivery_status_persist_failed" },
      "Failed to persist invitation email delivery metadata after provider attempt"
    );
    throw err;
  }

  if (updated) {
    if (shouldCaptureInDevOutbox && updated.status === "PENDING") {
      const captured = input.devOutbox!.record({
        purpose: "ngo_invitation",
        to: input.to,
        rawToken: input.rawToken,
        expiresAt: input.expiresAt,
        ngoName: input.ngoName,
        role: input.role,
        invitationId: input.invitationId.toHexString(),
        tokenVersion: input.expectedTokenVersion,
      });
      if (captured) {
        emailDelivery = { delivered: false, provider: "dev_outbox" };
      } else {
        // Stale token version or already closed (accepted/revoked) in the race window.
        return {
          invitation: toSafeInvitationDto(updated),
          emailDelivery: { delivered: false, provider: "disabled" },
          staleResultIgnored: true,
        };
      }
    }
    return {
      invitation: toSafeInvitationDto(updated),
      emailDelivery,
      staleResultIgnored: false,
    };
  }

  // Fencing mismatch: a newer reissue rotated tokenHash/tokenVersion (or invite
  // was revoked/deleted). Do NOT overwrite newer state; return current safe DTO.
  logger.warn(
    { purpose: "ngo_invitation", event: "stale_email_delivery_ignored" },
    "Ignored stale invitation email delivery result for superseded token version"
  );
  const current = (await NGOInvitation.findOne(
    withTenantFilter(
      { ngoProfileId: input.ngoProfileId },
      { _id: input.invitationId }
    )
  ).lean()) as unknown as (INGOInvitation & { _id: Types.ObjectId }) | null;

  if (!current) {
    throw ApiError.notFound("Invitation no longer exists");
  }

  return {
    invitation: toSafeInvitationDto(current),
    emailDelivery,
    staleResultIgnored: true,
  };
}

export function createMembershipService(deps: MembershipServiceDeps = {}) {
  const emailService = deps.emailService ?? createEmailService();
  const devOutbox = deps.devOutbox;
  const nowFn = deps.now ?? (() => new Date());
  const invitationTtlMs = deps.invitationTtlMs ?? DEFAULT_INVITATION_TTL_MS;
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());

  return {

    async listMembershipsForUser(input: {
      actor: AuthenticatedUser;
    }): Promise<SafeMembershipDto[]> {
      const userObjId = parseObjectId(input.actor.id, "actor userId");
      const rows = await NGOMembership.find({
        userId: userObjId,
        status: "ACTIVE",
      })
        .sort({ joinedAt: 1 })
        .lean();

      const ngoIds = Array.from(
        new Set(rows.map((r) => r.ngoProfileId.toString()))
      );
      const ngos =
        ngoIds.length > 0
          ? await NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName")
              .lean()
          : [];
      const ngoNameMap = new Map(
        ngos.map((n) => [n._id.toString(), n.organizationName])
      );

      return rows.map((row) => {
        const dto = toSafeMembershipDto(
          row as unknown as INGOMembership & { _id: Types.ObjectId }
        );
        const orgName = ngoNameMap.get(dto.ngoProfileId);
        return orgName ? { ...dto, organizationName: orgName } : dto;
      });
    },

    async listMembersForNgo(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
    }): Promise<SafeMembershipDto[]> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      await resolveVerifiedActorMembership({
        actor: input.actor,
        ngoId: ngoObjId,
        requiredPermission: PERMISSIONS.MEMBER_READ,
      });

      const rows = await NGOMembership.find(
        withTenantFilter({ ngoProfileId: ngoObjId }, {})
      )
        .sort({ joinedAt: 1 })
        .lean();

      // Single batched User lookup (no N+1) exposing only safe directory fields.
      const uniqueUserIds = Array.from(
        new Set(rows.map((row) => row.userId.toString()))
      );
      const users =
        uniqueUserIds.length > 0
          ? await User.find({ _id: { $in: uniqueUserIds }, isDeleted: false })
              .select("fullName email")
              .lean()
          : [];
      const userMap = new Map(
        users.map((u) => [u._id.toString(), { fullName: u.fullName, email: u.email }])
      );

      return rows.map((row) => {
        const dto = toSafeMembershipDto(
          row as unknown as INGOMembership & { _id: Types.ObjectId }
        );
        const userInfo = userMap.get(dto.userId);
        return {
          ...dto,
          ...(userInfo?.fullName ? { memberName: userInfo.fullName } : {}),
          ...(userInfo?.email ? { memberEmail: userInfo.email } : {}),
        };
      });
    },

    async updateMemberRole(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      targetMembershipId: string;
      newRole: string;
      expectedVersion: number;
    }): Promise<SafeMembershipDto> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const targetId = parseObjectId(
        input.targetMembershipId,
        "targetMembershipId"
      );

      if (
        !Number.isSafeInteger(input.expectedVersion) ||
        input.expectedVersion < 1
      ) {
        throw ApiError.badRequest(
          "Valid expectedVersion is required",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);
        const { membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.MEMBER_UPDATE_ROLE,
            session,
          });

        const target = (await NGOMembership.findOne(
          withTenantFilter({ ngoProfileId: ngoObjId }, { _id: targetId })
        )
          .session(session)
          .lean()) as unknown as (INGOMembership & { _id: Types.ObjectId }) | null;

        if (!target) {
          throw ApiError.notFound("Membership not found");
        }

        if (target.status !== "ACTIVE") {
          throw ApiError.conflict(
            "Only ACTIVE memberships may have their role updated",
            ERROR_CODES.CONFLICT
          );
        }

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetUserId: target.userId.toString(),
          targetCurrentRole: target.role,
          targetNewRole: input.newRole,
          action: "UPDATE_ROLE",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "Requested role change is not permitted",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        const updated = (await NGOMembership.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            {
              _id: targetId,
              status: "ACTIVE",
              membershipVersion: input.expectedVersion,
            }
          ),
          {
            $set: { role: input.newRole as NgoMembershipRole },
            $inc: { membershipVersion: 1 },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as
          | (INGOMembership & { _id: Types.ObjectId })
          | null;

        if (!updated) {
          throw ApiError.conflict(
            "Membership was modified concurrently; please reload and retry",
            ERROR_CODES.CONFLICT
          );
        }

        return toSafeMembershipDto(updated);
      });

      return tx.value;
    },

    async suspendMember(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      targetMembershipId: string;
      reason?: string;
      expectedVersion: number;
    }): Promise<SafeMembershipDto> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const targetId = parseObjectId(
        input.targetMembershipId,
        "targetMembershipId"
      );

      if (
        !Number.isSafeInteger(input.expectedVersion) ||
        input.expectedVersion < 1
      ) {
        throw ApiError.badRequest(
          "Valid expectedVersion is required",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);
        const now = nowFn();
        const { membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.MEMBER_REMOVE,
            session,
          });

        const target = (await NGOMembership.findOne(
          withTenantFilter({ ngoProfileId: ngoObjId }, { _id: targetId })
        )
          .session(session)
          .lean()) as unknown as (INGOMembership & { _id: Types.ObjectId }) | null;

        if (!target) {
          throw ApiError.notFound("Membership not found");
        }
        if (target.status !== "ACTIVE") {
          throw ApiError.conflict(
            "Only ACTIVE memberships may be suspended",
            ERROR_CODES.CONFLICT
          );
        }

        if (
          actorMembership.role === "NGO_OWNER" &&
          target.role === "NGO_OWNER" &&
          target.status === "ACTIVE"
        ) {
          const activeOwners = await NGOMembership.countDocuments({
            ngoProfileId: ngoObjId,
            role: "NGO_OWNER",
            status: "ACTIVE",
          }).session(session);
          if (activeOwners <= 1) {
            throw ApiError.conflict(
              "Cannot suspend the last active NGO owner",
              ERROR_CODES.LAST_OWNER_PROTECTED
            );
          }
        }

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetUserId: target.userId.toString(),
          targetCurrentRole: target.role,
          action: "REMOVE",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "You do not have authority to suspend this member",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        const updated = (await NGOMembership.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            {
              _id: targetId,
              status: "ACTIVE",
              membershipVersion: input.expectedVersion,
            }
          ),
          {
            $set: {
              status: "SUSPENDED",
              suspendedAt: now,
              ...(input.reason ? { statusReason: input.reason.trim().slice(0, 500) } : {}),
            },
            $inc: { membershipVersion: 1 },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as
          | (INGOMembership & { _id: Types.ObjectId })
          | null;

        if (!updated) {
          throw ApiError.conflict(
            "Membership was modified concurrently; please reload and retry",
            ERROR_CODES.CONFLICT
          );
        }

        return toSafeMembershipDto(updated);
      });

      return tx.value;
    },

    /**
     * Soft-revokes an NGO membership (`status: "REVOKED"`).
     * Protects the last active `NGO_OWNER` using a parent `NGOProfile` anchor
     * write lock inside a MongoDB snapshot transaction on `rs0`.
     */
    async revokeMember(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      targetMembershipId: string;
      reason?: string;
      expectedVersion: number;
    }): Promise<SafeMembershipDto> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const targetId = parseObjectId(
        input.targetMembershipId,
        "targetMembershipId"
      );

      if (
        !Number.isSafeInteger(input.expectedVersion) ||
        input.expectedVersion < 1
      ) {
        throw ApiError.badRequest(
          "Valid expectedVersion is required",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const actorObjId = parseObjectId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);
        const now = nowFn();
        const { membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.MEMBER_REMOVE,
            session,
          });

        const target = (await NGOMembership.findOne(
          withTenantFilter({ ngoProfileId: ngoObjId }, { _id: targetId })
        )
          .session(session)
          .lean()) as unknown as (INGOMembership & { _id: Types.ObjectId }) | null;

        if (!target) {
          throw ApiError.notFound("Membership not found");
        }
        if (target.status === "REVOKED") {
          throw ApiError.conflict(
            "Membership is already revoked",
            ERROR_CODES.CONFLICT
          );
        }

        if (
          actorMembership.role === "NGO_OWNER" &&
          target.role === "NGO_OWNER" &&
          target.status === "ACTIVE"
        ) {
          const activeOwners = await NGOMembership.countDocuments({
            ngoProfileId: ngoObjId,
            role: "NGO_OWNER",
            status: "ACTIVE",
          }).session(session);
          if (activeOwners <= 1) {
            throw ApiError.conflict(
              "Cannot revoke the last active NGO owner",
              ERROR_CODES.LAST_OWNER_PROTECTED
            );
          }
        }

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetUserId: target.userId.toString(),
          targetCurrentRole: target.role,
          action: "REMOVE",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "You do not have authority to revoke this member",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        const updated = (await NGOMembership.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            {
              _id: targetId,
              status: { $in: ["ACTIVE", "SUSPENDED"] },
              membershipVersion: input.expectedVersion,
            }
          ),
          {
            $set: {
              status: "REVOKED",
              revokedByUserId: actorObjId,
              revokedAt: now,
              ...(input.reason ? { statusReason: input.reason.trim().slice(0, 500) } : {}),
            },
            $inc: { membershipVersion: 1 },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as
          | (INGOMembership & { _id: Types.ObjectId })
          | null;

        if (!updated) {
          throw ApiError.conflict(
            "Membership was modified concurrently; please reload and retry",
            ERROR_CODES.CONFLICT
          );
        }

        return toSafeMembershipDto(updated);
      });

      return tx.value;
    },

    /**
     * Atomically transfers NGO ownership from the initiating `NGO_OWNER` to an
     * existing active `NGO_ADMIN` in the same NGO.
     *
     * Safeguards:
     * - Locks parent `NGOProfile` anchor to serialize concurrent transfers.
     * - Promotes the new owner FIRST, then demotes the previous owner to `NGO_ADMIN`
     *   (never removes the previous owner).
     * - Re-verifies active owner count >= 1 before commit.
     */
    async transferOwnership(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      targetMemberUserId: string;
    }): Promise<{
      newOwner: SafeMembershipDto;
      previousOwner: SafeMembershipDto;
    }> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const targetUserObjId = parseObjectId(
        input.targetMemberUserId,
        "targetMemberUserId"
      );

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);
        const { membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.MEMBER_TRANSFER_OWNERSHIP,
            session,
          });

        const targetMembership = (await NGOMembership.findOne(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            { userId: targetUserObjId, status: "ACTIVE" as const }
          )
        )
          .session(session)
          .lean()) as unknown as (INGOMembership & { _id: Types.ObjectId }) | null;

        if (!targetMembership) {
          throw ApiError.notFound(
            "Target active member not found in this NGO"
          );
        }

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetUserId: targetMembership.userId.toString(),
          targetCurrentRole: targetMembership.role,
          action: "TRANSFER_OWNERSHIP",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "Ownership transfer requires an active NGO_OWNER transferring to an active NGO_ADMIN",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        // Step 1: Promote receiving NGO_ADMIN -> NGO_OWNER FIRST.
        const newOwner = (await NGOMembership.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            {
              _id: targetMembership._id,
              role: "NGO_ADMIN",
              status: "ACTIVE",
              membershipVersion: targetMembership.membershipVersion,
            }
          ),
          {
            $set: { role: "NGO_OWNER" },
            $inc: { membershipVersion: 1 },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as
          | (INGOMembership & { _id: Types.ObjectId })
          | null;

        if (!newOwner) {
          throw ApiError.conflict(
            "Target membership changed concurrently; transfer aborted",
            ERROR_CODES.CONFLICT
          );
        }

        // Step 2: Demote initiating NGO_OWNER -> NGO_ADMIN (never deletes/revokes).
        const previousOwner = (await NGOMembership.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            {
              _id: actorMembership._id,
              role: "NGO_OWNER",
              status: "ACTIVE",
              membershipVersion: actorMembership.membershipVersion,
            }
          ),
          {
            $set: { role: "NGO_ADMIN" },
            $inc: { membershipVersion: 1 },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as
          | (INGOMembership & { _id: Types.ObjectId })
          | null;

        if (!previousOwner) {
          throw ApiError.conflict(
            "Initiating owner membership changed concurrently; transfer aborted",
            ERROR_CODES.CONFLICT
          );
        }

        // Step 3: Post-condition safety invariant inside transaction.
        const activeOwners = await NGOMembership.countDocuments({
          ngoProfileId: ngoObjId,
          role: "NGO_OWNER",
          status: "ACTIVE",
        }).session(session);
        if (activeOwners < 1) {
          throw ApiError.conflict(
            "Ownership transfer would leave the NGO without an active owner",
            ERROR_CODES.LAST_OWNER_PROTECTED
          );
        }

        return {
          newOwner: toSafeMembershipDto(newOwner),
          previousOwner: toSafeMembershipDto(previousOwner),
        };
      });

      return tx.value;
    },

    /**
     * Creates a secure single-use invitation storing ONLY `SHA-256(rawToken)`.
     *
     * Hardening (4.4B-01 & 4.4B-04):
     * - All DB validation & creation execute inside `runInTransaction()` with
     *   `lockNgoAnchor()` so concurrent inviter revocation cannot sneak out an
     *   unauthorized invitation (TOCTOU eliminated).
     * - Rejects inviting users who already hold an `ACTIVE` or `SUSPENDED`
     *   membership in this NGO.
     * - Dispatches email STRICTLY post-commit and records accurate delivery
     *   state (`SENT` / `DISABLED` / `FAILED`) without exposing raw tokens,
     *   token hashes, or recipient email addresses.
     */
    async createInvitation(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      email: string;
      role: string;
    }): Promise<{
      invitation: SafeInvitationDto;
      emailDelivery: EmailDeliveryResult;
    }> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const normalizedEmail = normalizeEmail(input.email);

      if (input.role === "NGO_OWNER") {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "NGO_OWNER cannot be assigned through an invitation",
          ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
        );
      }

      if (!INVITABLE_ROLE_SET.has(input.role)) {
        throw ApiError.badRequest(
          "Invalid invitable NGO role",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const rawToken = generateOpaqueToken(32);
      const tokenHash = hashOpaqueToken(rawToken);
      const actorObjId = parseObjectId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);
        const now = nowFn();
        const expiresAt = new Date(now.getTime() + invitationTtlMs);

        const { ngoName, membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.INVITATION_CREATE,
            session,
          });

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetNewRole: input.role,
          action: "INVITE",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "You do not have authority to invite this role",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        // Reject inviting an email that already holds an ACTIVE or SUSPENDED membership here.
        const existingUser = await User.findOne({
          email: normalizedEmail,
          isDeleted: false,
        })
          .select("_id")
          .session(session)
          .lean();
        if (existingUser) {
          const existingMember = await NGOMembership.findOne({
            userId: existingUser._id,
            ngoProfileId: ngoObjId,
            status: { $in: ["ACTIVE", "SUSPENDED"] },
          })
            .select("status")
            .session(session)
            .lean();
          if (existingMember) {
            throw ApiError.conflict(
              existingMember.status === "SUSPENDED"
                ? "User has a suspended membership in this NGO and cannot be invited"
                : "User is already an active member of this NGO",
              ERROR_CODES.CONFLICT
            );
          }
        }

        let createdDoc: INGOInvitation & { _id: Types.ObjectId };
        try {
          const [created] = await NGOInvitation.create(
            [
              {
                ngoProfileId: ngoObjId,
                invitedByUserId: actorObjId,
                email: normalizedEmail,
                role: input.role as NgoInvitableRole,
                tokenHash,
                tokenVersion: 1,
                status: "PENDING",
                expiresAt,
                emailDeliveryStatus: "PENDING",
                emailDeliveryAttempts: 0,
              },
            ],
            { session }
          );
          createdDoc = created.toObject() as unknown as INGOInvitation & {
            _id: Types.ObjectId;
          };
        } catch (err) {
          if ((err as { code?: number })?.code === 11000) {
            throw ApiError.conflict(
              "A pending invitation already exists for this email in this NGO",
              ERROR_CODES.DUPLICATE_KEY
            );
          }
          throw err;
        }

        return { ngoName, createdDoc, expiresAt };
      });

      // Dispatch email STRICTLY post-commit with version/hash fencing (FIN-01).
      return deliverAndRecordInvitationEmail({
        emailService,
        devOutbox,
        invitationId: tx.value.createdDoc._id,
        ngoProfileId: ngoObjId,
        expectedTokenHash: tokenHash,
        expectedTokenVersion: tx.value.createdDoc.tokenVersion,
        to: normalizedEmail,
        ngoName: tx.value.ngoName,
        role: input.role,
        inviterName: input.actor.fullName,
        rawToken,
        expiresAt: tx.value.expiresAt,
        attemptTime: nowFn(),
      });
    },

    /**
     * Safely reissues a `PENDING` invitation (4.4B-04 recovery workflow):
     * - Rotates a brand-new 256-bit cryptographically secure token and replaces
     *   `tokenHash` atomically inside a transaction (old token immediately invalid).
     * - Refreshes `expiresAt` and resets `emailDeliveryStatus` to `PENDING`
     *   before dispatching email strictly post-commit.
     */
    async reissueInvitation(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      invitationId: string;
    }): Promise<{
      invitation: SafeInvitationDto;
      emailDelivery: EmailDeliveryResult;
    }> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const inviteObjId = parseObjectId(input.invitationId, "invitationId");
      const actorObjId = parseObjectId(input.actor.id, "actor userId");

      const rawToken = generateOpaqueToken(32);
      const tokenHash = hashOpaqueToken(rawToken);

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);
        const now = nowFn();
        const expiresAt = new Date(now.getTime() + invitationTtlMs);

        const { ngoName, membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.INVITATION_CREATE,
            session,
          });

        const existingInvite = (await NGOInvitation.findOne(
          withTenantFilter({ ngoProfileId: ngoObjId }, { _id: inviteObjId })
        )
          .session(session)
          .lean()) as unknown as (INGOInvitation & { _id: Types.ObjectId }) | null;

        if (!existingInvite) {
          throw ApiError.notFound("Invitation not found");
        }
        if (existingInvite.status !== "PENDING") {
          throw ApiError.conflict(
            "Only PENDING invitations can be reissued",
            ERROR_CODES.CONFLICT
          );
        }

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetNewRole: existingInvite.role,
          action: "INVITE",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "You do not have authority to reissue this invitation",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        const existingUser = await User.findOne({
          email: existingInvite.email,
          isDeleted: false,
        })
          .select("_id")
          .session(session)
          .lean();
        if (existingUser) {
          const existingMember = await NGOMembership.findOne({
            userId: existingUser._id,
            ngoProfileId: ngoObjId,
            status: { $in: ["ACTIVE", "SUSPENDED"] },
          })
            .select("status")
            .session(session)
            .lean();
          if (existingMember) {
            throw ApiError.conflict(
              "Cannot reissue invitation for an active or suspended member",
              ERROR_CODES.CONFLICT
            );
          }
        }

        const updatedDoc = (await NGOInvitation.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            { _id: inviteObjId, status: "PENDING" }
          ),
          {
            $set: {
              tokenHash,
              expiresAt,
              emailDeliveryStatus: "PENDING",
              reissuedAt: now,
              reissuedByUserId: actorObjId,
            },
            $inc: { tokenVersion: 1 },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as (INGOInvitation & { _id: Types.ObjectId }) | null;

        if (!updatedDoc) {
          throw ApiError.conflict(
            "Invitation is no longer available for reissue",
            ERROR_CODES.CONFLICT
          );
        }

        return { ngoName, updatedDoc, expiresAt };
      });

      return deliverAndRecordInvitationEmail({
        emailService,
        devOutbox,
        invitationId: tx.value.updatedDoc._id,
        ngoProfileId: ngoObjId,
        expectedTokenHash: tokenHash,
        expectedTokenVersion: tx.value.updatedDoc.tokenVersion,
        to: tx.value.updatedDoc.email,
        ngoName: tx.value.ngoName,
        role: tx.value.updatedDoc.role,
        inviterName: input.actor.fullName,
        rawToken,
        expiresAt: tx.value.expiresAt,
        attemptTime: nowFn(),
      });
    },

    async listInvitationsForNgo(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
    }): Promise<SafeInvitationDto[]> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      await resolveVerifiedActorMembership({
        actor: input.actor,
        ngoId: ngoObjId,
        requiredPermission: PERMISSIONS.INVITATION_READ,
      });

      // tokenHash has select: false and is also excluded by toSafeInvitationDto.
      const rows = await NGOInvitation.find(
        withTenantFilter({ ngoProfileId: ngoObjId }, {})
      )
        .sort({ createdAt: -1 })
        .lean();

      return rows.map((row) =>
        toSafeInvitationDto(
          row as unknown as INGOInvitation & { _id: Types.ObjectId }
        )
      );
    },

    /**
     * Revokes a `PENDING` invitation inside a transaction with `lockNgoAnchor()`
     * (FIN-04) so a concurrently revoked actor cannot revoke invitations after
     * losing authority, and preserving 404 for cross-tenant IDs.
     */
    async revokeInvitation(input: {
      actor: AuthenticatedUser;
      ngoProfileId: string;
      invitationId: string;
      reason?: string;
    }): Promise<SafeInvitationDto> {
      const ngoObjId = parseObjectId(input.ngoProfileId, "ngoProfileId");
      const inviteObjId = parseObjectId(input.invitationId, "invitationId");
      const actorObjId = parseObjectId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);

        const { membership: actorMembership } =
          await resolveVerifiedActorMembership({
            actor: input.actor,
            ngoId: ngoObjId,
            requiredPermission: PERMISSIONS.INVITATION_REVOKE,
            session,
          });

        const existingInvite = (await NGOInvitation.findOne(
          withTenantFilter({ ngoProfileId: ngoObjId }, { _id: inviteObjId })
        )
          .select("role status")
          .session(session)
          .lean()) as unknown as
          | Pick<INGOInvitation, "role" | "status">
          | null;

        if (!existingInvite) {
          throw ApiError.notFound("Invitation not found");
        }

        const escalation = canManageNgoMembership({
          actorTenantRole: actorMembership.role,
          actorUserId: input.actor.id,
          targetNewRole: existingInvite.role,
          action: "INVITE",
        });
        if (!escalation.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "You do not have authority to revoke this invitation",
            ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
          );
        }

        const updated = (await NGOInvitation.findOneAndUpdate(
          withTenantFilter(
            { ngoProfileId: ngoObjId },
            { _id: inviteObjId, status: "PENDING" }
          ),
          {
            $set: {
              status: "REVOKED",
              revokedByUserId: actorObjId,
              revokedAt: nowFn(),
              ...(input.reason
                ? { revokeReason: input.reason.trim().slice(0, 500) }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean()) as unknown as
          | (INGOInvitation & { _id: Types.ObjectId })
          | null;

        if (!updated) {
          throw ApiError.conflict(
            "Only PENDING invitations can be revoked",
            ERROR_CODES.CONFLICT
          );
        }

        return toSafeInvitationDto(updated);
      });

      devOutbox?.clear(tx.value.email, "ngo_invitation", {
        invitationId: tx.value.id,
        tombstone: true,
      });

      return tx.value;
    },

    /**
     * Atomically accepts a single-use invitation inside a MongoDB transaction.
     * - Verifies `invitation:accept_self`, `emailVerified === true`, and exact
     *   normalized email match against `invitation.email`.
     * - Prevents double acceptance, expired acceptance, revoked acceptance,
     *   duplicate active membership, and NGO_OWNER escalation.
     * - Reactivates previously `REVOKED` memberships cleanly on re-invite.
     */
    async acceptInvitation(input: {
      actor: AuthenticatedUser;
      rawToken: string;
    }): Promise<{
      invitation: SafeInvitationDto;
      membership: SafeMembershipDto;
    }> {
      const permissionDecision = checkPermission(
        { actor: input.actor },
        PERMISSIONS.INVITATION_ACCEPT_SELF,
        "SELF"
      );
      if (!permissionDecision.allowed) {
        throw new ApiError(
          permissionDecision.statusCode,
          "You do not have permission to accept invitations",
          permissionDecision.errorCode ?? ERROR_CODES.INSUFFICIENT_PERMISSION
        );
      }

      if (input.actor.accountStatus !== "ACTIVE") {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Account is not active",
          ERROR_CODES.ACCOUNT_INACTIVE
        );
      }

      if (!input.actor.emailVerified) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Please verify your email address before accepting an invitation",
          ERROR_CODES.EMAIL_NOT_VERIFIED
        );
      }

      if (!input.rawToken || typeof input.rawToken !== "string") {
        throw ApiError.badRequest(
          "Invitation token is required",
          ERROR_CODES.INVITATION_INVALID
        );
      }

      const tokenHash = hashOpaqueToken(input.rawToken.trim());
      const actorEmail = normalizeEmail(input.actor.email);
      const actorObjId = parseObjectId(input.actor.id, "actor userId");

      let expiredInviteId: Types.ObjectId | null = null;
      let expiryCheckTime = nowFn();

      try {
        const tx = await runInTransaction(startSession, async (session) => {
          let now = nowFn();
          expiryCheckTime = now;
          // 4.4B-02 defense-in-depth: re-verify live user status & email inside tx
          const liveUser = await User.findOne({
            _id: actorObjId,
            isDeleted: false,
          })
            .select("email accountStatus emailVerified")
            .session(session)
            .lean();
          if (!liveUser || liveUser.accountStatus !== "ACTIVE") {
            throw new ApiError(
              HTTP_STATUS.FORBIDDEN,
              "Account is not active",
              ERROR_CODES.ACCOUNT_INACTIVE
            );
          }
          if (!liveUser.emailVerified) {
            throw new ApiError(
              HTTP_STATUS.FORBIDDEN,
              "Please verify your email address before accepting an invitation",
              ERROR_CODES.EMAIL_NOT_VERIFIED
            );
          }
          const liveUserEmail = normalizeEmail(liveUser.email);

          const invite = (await NGOInvitation.findOne({ tokenHash })
            .select("+tokenHash")
            .session(session)
            .lean()) as unknown as
            | (INGOInvitation & { _id: Types.ObjectId })
            | null;

          if (!invite) {
            throw ApiError.badRequest(
              "Invitation token is invalid",
              ERROR_CODES.INVITATION_INVALID
            );
          }

          if (invite.status === "REVOKED") {
            throw ApiError.badRequest(
              "Invitation has been revoked",
              ERROR_CODES.INVITATION_REVOKED
            );
          }
          if (invite.status === "ACCEPTED") {
            throw ApiError.conflict(
              "Invitation has already been accepted",
              ERROR_CODES.INVITATION_ALREADY_ACCEPTED
            );
          }
          if (invite.status === "EXPIRED") {
            throw ApiError.badRequest(
              "Invitation has expired",
              ERROR_CODES.INVITATION_EXPIRED
            );
          }
          if (invite.expiresAt <= now) {
            expiredInviteId = invite._id;
            throw ApiError.badRequest(
              "Invitation has expired",
              ERROR_CODES.INVITATION_EXPIRED
            );
          }

          // Defense-in-depth email binding check against both caller & live DB record
          if (invite.email !== actorEmail || invite.email !== liveUserEmail) {
            throw new ApiError(
              HTTP_STATUS.FORBIDDEN,
              "This invitation was issued for a different email address",
              ERROR_CODES.FORBIDDEN
            );
          }

          // FIN-03: Write-lock NGOProfile anchor inside acceptance transaction so a
          // concurrent NGO archive (`isDeleted: true`) cannot write-skew past this
          // check and leave a new ACTIVE membership under an archived NGO.
          const lockedNgo = await NGOProfile.findOneAndUpdate(
            { _id: invite.ngoProfileId, isDeleted: false },
            { $currentDate: { updatedAt: true } },
            { returnDocument: "after", session }
          )
            .select("_id isDeleted")
            .lean();
          if (!lockedNgo) {
            const rawNgo = await NGOProfile.findById(invite.ngoProfileId)
              .select("_id isDeleted")
              .session(session)
              .lean();
            if (!rawNgo) {
              throw ApiError.notFound("Target NGO profile not found");
            }
            throw ApiError.conflict(
              "Invitation cannot be accepted because the NGO is archived or deleted",
              ERROR_CODES.CONFLICT
            );
          }

          // Capture post-lock operation timestamp after acquiring the NGO anchor lock.
          now = nowFn();
          expiryCheckTime = now;
          if (invite.expiresAt <= now) {
            expiredInviteId = invite._id;
            throw ApiError.badRequest(
              "Invitation has expired",
              ERROR_CODES.INVITATION_EXPIRED
            );
          }

          // Defense-in-depth check that invitations can never grant NGO_OWNER
          if (!INVITABLE_ROLE_SET.has(invite.role)) {
            throw new ApiError(
              HTTP_STATUS.FORBIDDEN,
              "Invitation role is not permitted",
              ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
            );
          }

          const acceptedInvite = (await NGOInvitation.findOneAndUpdate(
            {
              _id: invite._id,
              status: "PENDING",
              expiresAt: { $gt: now },
            },
            {
              $set: {
                status: "ACCEPTED",
                acceptedByUserId: actorObjId,
                acceptedAt: now,
              },
            },
            { returnDocument: "after", session }
          ).lean()) as unknown as
            | (INGOInvitation & { _id: Types.ObjectId })
            | null;

          if (!acceptedInvite) {
            throw ApiError.conflict(
              "Invitation is no longer available for acceptance",
              ERROR_CODES.INVITATION_ALREADY_ACCEPTED
            );
          }

          const existingMembership = (await NGOMembership.findOne({
            userId: actorObjId,
            ngoProfileId: invite.ngoProfileId,
          })
            .session(session)
            .lean()) as unknown as
            | (INGOMembership & { _id: Types.ObjectId })
            | null;

          let membershipDoc: INGOMembership & { _id: Types.ObjectId };
          if (existingMembership) {
            if (existingMembership.status === "ACTIVE") {
              throw ApiError.conflict(
                "User is already an active member of this NGO",
                ERROR_CODES.CONFLICT
              );
            }
            if (existingMembership.status === "SUSPENDED") {
              throw ApiError.conflict(
                "Suspended memberships cannot be bypassed via invitation",
                ERROR_CODES.CONFLICT
              );
            }
            // Reactivate soft-revoked membership cleanly inside same transaction.
            const reactivated = (await NGOMembership.findOneAndUpdate(
              {
                _id: existingMembership._id,
                status: "REVOKED",
                membershipVersion: existingMembership.membershipVersion,
              },
              {
                $set: {
                  role: invite.role,
                  status: "ACTIVE",
                  sourceInvitationId: invite._id,
                  invitedByUserId: invite.invitedByUserId,
                  joinedAt: now,
                },
                $unset: {
                  revokedByUserId: "",
                  revokedAt: "",
                  suspendedAt: "",
                  statusReason: "",
                },
                $inc: { membershipVersion: 1 },
              },
              { returnDocument: "after", session }
            ).lean()) as unknown as
              | (INGOMembership & { _id: Types.ObjectId })
              | null;

            if (!reactivated) {
              throw ApiError.conflict(
                "Membership state changed concurrently; please retry",
                ERROR_CODES.CONFLICT
              );
            }
            membershipDoc = reactivated;
          } else {
            const [created] = await NGOMembership.create(
              [
                {
                  userId: actorObjId,
                  ngoProfileId: invite.ngoProfileId,
                  role: invite.role,
                  status: "ACTIVE",
                  sourceInvitationId: invite._id,
                  invitedByUserId: invite.invitedByUserId,
                  joinedAt: now,
                  membershipVersion: 1,
                },
              ],
              { session }
            );
            membershipDoc = created.toObject() as unknown as INGOMembership & {
              _id: Types.ObjectId;
            };
          }

          return {
            invitation: toSafeInvitationDto(acceptedInvite),
            membership: toSafeMembershipDto(membershipDoc),
          };
        });

        devOutbox?.clear(tx.value.invitation.email, "ngo_invitation", {
          invitationId: tx.value.invitation.id,
          tombstone: true,
        });

        return tx.value;
      } catch (err) {
        // Persist EXPIRED status outside the rolled-back transaction so stale
        // pending invites transition deterministically.
        if (expiredInviteId) {
          await NGOInvitation.updateOne(
            {
              _id: expiredInviteId,
              status: "PENDING",
              expiresAt: { $lte: expiryCheckTime },
            },
            { $set: { status: "EXPIRED" } }
          );
        }
        throw err;
      }
    },

    /** Marks all `PENDING` invitations past `expiresAt` as `EXPIRED`. */
    async expirePendingInvitations(asOf?: Date): Promise<number> {
      const cutoff = asOf ?? nowFn();
      const result = await NGOInvitation.updateMany(
        { status: "PENDING", expiresAt: { $lte: cutoff } },
        { $set: { status: "EXPIRED" } }
      );
      return result.modifiedCount;
    },
  };
}

export type MembershipService = ReturnType<typeof createMembershipService>;
