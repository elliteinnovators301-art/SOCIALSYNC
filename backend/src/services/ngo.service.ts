import mongoose, { Types, type ClientSession } from "mongoose";
import type { AccountStatus, UserRole, VerificationStatus } from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { NGOMembership } from "../models/NGOMembership";
import { NGOProfile, type INGOProfile } from "../models/NGOProfile";
import { User, type IUser } from "../models/User";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import {
  buildPaginatedResult,
  type PaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import { isValidObjectIdString } from "../utils/tenantQuery";
import { runInTransaction } from "../utils/transaction";
import { recordAuditLog } from "./audit.service";
import {
  canAssignPlatformRole,
  canManagePlatformUserStatus,
  evaluateSeparationOfDuties,
} from "./authorization.service";
import { lockNgoAnchor } from "./internal/ngoAnchor";
import { bootstrapInitialOwnerMembership } from "./internal/ngoOwnerBootstrap";
import type { SafeMembershipDto } from "./membership.service";
import {
  defaultNotificationService,
  type NotificationService,
} from "./notification.service";
import type {
  CreateNgoDto,
  DecideNgoVerificationDto,
  SubmitVerificationDocsDto,
  UpdateNgoDto,
  UpdateUserAccountStatusDto,
  UpdateUserPlatformRoleDto,
} from "../validators/ngo.validators";

export interface PublicNgoDto {
  id: string;
  organizationName: string;
  description: string;
  focusAreas: string[];
  address: {
    city: string;
    state: string;
    country: string;
  };
  contactEmail: string;
  websiteUrl?: string;
  logoUrl?: string;
  verificationStatus: VerificationStatus;
  verifiedAt?: Date;
}

export interface TenantNgoDto extends PublicNgoDto {
  registrationNumber: string;
  fullAddress: INGOProfile["address"];
  contactPhone?: string;
  verificationNotes?: string;
  isDeleted: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface NgoVerificationDetailsDto {
  id: string;
  organizationName: string;
  registrationNumber: string;
  verificationStatus: VerificationStatus;
  verifiedBy?: string;
  verifiedAt?: Date;
  verificationNotes?: string;
  verificationDocuments: INGOProfile["verificationDocuments"];
}

export interface AdminUserDto {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  isDeleted: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

function toPublicNgoDto(
  doc: INGOProfile & { _id: { toString(): string } }
): PublicNgoDto {
  return {
    id: doc._id.toString(),
    organizationName: doc.organizationName,
    description: doc.description,
    focusAreas: doc.focusAreas ?? [],
    address: {
      city: doc.address.city,
      state: doc.address.state,
      country: doc.address.country,
    },
    contactEmail: doc.contactEmail,
    ...(doc.websiteUrl ? { websiteUrl: doc.websiteUrl } : {}),
    ...(doc.logoUrl ? { logoUrl: doc.logoUrl } : {}),
    verificationStatus: doc.verificationStatus,
    ...(doc.verifiedAt ? { verifiedAt: doc.verifiedAt } : {}),
  };
}

function toTenantNgoDto(
  doc: INGOProfile & { _id: { toString(): string } }
): TenantNgoDto {
  return {
    ...toPublicNgoDto(doc),
    registrationNumber: doc.registrationNumber,
    fullAddress: doc.address,
    ...(doc.contactPhone ? { contactPhone: doc.contactPhone } : {}),
    ...(doc.verificationNotes ? { verificationNotes: doc.verificationNotes } : {}),
    isDeleted: doc.isDeleted,
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

function toVerificationDetailsDto(
  doc: INGOProfile & { _id: { toString(): string } }
): NgoVerificationDetailsDto {
  return {
    id: doc._id.toString(),
    organizationName: doc.organizationName,
    registrationNumber: doc.registrationNumber,
    verificationStatus: doc.verificationStatus,
    ...(doc.verifiedBy ? { verifiedBy: doc.verifiedBy.toString() } : {}),
    ...(doc.verifiedAt ? { verifiedAt: doc.verifiedAt } : {}),
    ...(doc.verificationNotes ? { verificationNotes: doc.verificationNotes } : {}),
    verificationDocuments: doc.verificationDocuments ?? [],
  };
}

function toAdminUserDto(
  doc: IUser & { _id: { toString(): string } }
): AdminUserDto {
  return {
    id: doc._id.toString(),
    fullName: doc.fullName,
    email: doc.email,
    role: doc.role,
    accountStatus: doc.accountStatus,
    emailVerified: doc.emailVerified,
    isDeleted: doc.isDeleted,
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseId(id: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(id)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(id);
}

export interface NgoServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
  notificationService?: Pick<NotificationService, "emitBulkNotificationsSafe">;
}

export function createNgoService(deps: NgoServiceDeps = {}) {
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());
  const nowFn = deps.now ?? (() => new Date());
  const notificationService =
    deps.notificationService ?? defaultNotificationService;

  return {
    /**
     * Atomically creates an NGOProfile (`PENDING`) and bootstraps the caller
     * as its initial `NGO_OWNER` using the internal isolated bootstrap helper.
     */
    async createNgo(input: {
      actor: AuthenticatedUser;
      dto: CreateNgoDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<{ ngo: TenantNgoDto; ownerMembership: SafeMembershipDto }> {
      if (!input.actor.emailVerified) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Please verify your email address before creating an NGO",
          ERROR_CODES.EMAIL_NOT_VERIFIED
        );
      }

      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        let createdDoc: INGOProfile & { _id: Types.ObjectId };
        try {
          const [created] = await NGOProfile.create(
            [
              {
                adminUserId: actorObjId,
                organizationName: input.dto.organizationName,
                registrationNumber: input.dto.registrationNumber.toUpperCase(),
                description: input.dto.description,
                focusAreas: input.dto.focusAreas ?? [],
                address: input.dto.address,
                contactEmail: input.dto.contactEmail,
                ...(input.dto.contactPhone
                  ? { contactPhone: input.dto.contactPhone }
                  : {}),
                ...(input.dto.websiteUrl ? { websiteUrl: input.dto.websiteUrl } : {}),
                ...(input.dto.logoUrl ? { logoUrl: input.dto.logoUrl } : {}),
                verificationStatus: "PENDING",
                verificationDocuments: [],
                isDeleted: false,
              },
            ],
            { session }
          );
          createdDoc = created.toObject() as unknown as INGOProfile & {
            _id: Types.ObjectId;
          };
        } catch (err) {
          if ((err as { code?: number })?.code === 11000) {
            throw ApiError.conflict(
              "An NGO with that registration number already exists",
              ERROR_CODES.DUPLICATE_KEY
            );
          }
          throw err;
        }

        const ownerMembership = await bootstrapInitialOwnerMembership({
          userId: input.actor.id,
          ngoProfileId: createdDoc._id.toHexString(),
          bootstrapSource: "NGO_CREATION",
          session,
          now: nowFn,
        });

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: createdDoc._id,
          action: "NGO_CREATED",
          entityType: "NGOProfile",
          entityId: createdDoc._id,
          metadata: {
            organizationName: createdDoc.organizationName,
            verificationStatus: createdDoc.verificationStatus,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return {
          ngo: toTenantNgoDto(createdDoc),
          ownerMembership,
        };
      });

      return tx.value;
    },

    async listPublicNgos(
      pagination: ParsedPagination,
      filters: { city?: string; focusArea?: string; search?: string } = {}
    ): Promise<PaginatedResult<PublicNgoDto>> {
      const query: Record<string, unknown> = {
        verificationStatus: "VERIFIED",
        isDeleted: false,
      };
      if (filters.city) {
        query["address.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }
      if (filters.focusArea) {
        query.focusAreas = new RegExp(`^${escapeRegex(filters.focusArea)}$`, "i");
      }
      if (filters.search) {
        const re = new RegExp(escapeRegex(filters.search), "i");
        query.$or = [{ organizationName: re }, { description: re }];
      }

      const [rows, total] = await Promise.all([
        NGOProfile.find(query)
          .select("-verificationDocuments -verificationNotes -adminUserId")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        NGOProfile.countDocuments(query),
      ]);

      return buildPaginatedResult(
        rows.map((r) =>
          toPublicNgoDto(r as unknown as INGOProfile & { _id: Types.ObjectId })
        ),
        total,
        pagination.page,
        pagination.limit
      );
    },

    async getTenantNgo(scope: TenantScope): Promise<TenantNgoDto> {
      const doc = await NGOProfile.findOne({
        _id: scope.ngoProfileId,
        isDeleted: false,
      })
        .select("-verificationDocuments")
        .lean();
      if (!doc) {
        throw ApiError.notFound("NGO tenant not found");
      }
      return toTenantNgoDto(
        doc as unknown as INGOProfile & { _id: Types.ObjectId }
      );
    },

    async updateTenantNgo(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: UpdateNgoDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantNgoDto> {
      const updateSet: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.dto)) {
        if (v !== undefined) updateSet[k] = v;
      }

      const updated = await NGOProfile.findOneAndUpdate(
        { _id: input.scope.ngoProfileId, isDeleted: false },
        { $set: updateSet },
        { returnDocument: "after", runValidators: true }
      )
        .select("-verificationDocuments")
        .lean();

      if (!updated) {
        throw ApiError.notFound("NGO tenant not found");
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "NGO_PROFILE_UPDATED",
        entityType: "NGOProfile",
        entityId: input.scope.ngoProfileId,
        metadata: { updatedFields: Object.keys(updateSet) },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toTenantNgoDto(
        updated as unknown as INGOProfile & { _id: Types.ObjectId }
      );
    },

    async getNgoVerificationDetails(
      ngoId: Types.ObjectId | string
    ): Promise<NgoVerificationDetailsDto> {
      const objId =
        ngoId instanceof Types.ObjectId ? ngoId : parseId(ngoId, "ngoId");
      const doc = await NGOProfile.findOne({ _id: objId, isDeleted: false })
        .select("+verificationDocuments")
        .lean();
      if (!doc) {
        throw ApiError.notFound("NGO profile not found");
      }
      return toVerificationDetailsDto(
        doc as unknown as INGOProfile & { _id: Types.ObjectId }
      );
    },

    async submitVerificationDocuments(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: SubmitVerificationDocsDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<NgoVerificationDetailsDto> {
      const now = nowFn();
      const newDocs = input.dto.documents.map((doc) => ({
        docType: doc.docType,
        fileUrl: doc.fileUrl,
        uploadedAt: now,
      }));

      const updated = await NGOProfile.findOneAndUpdate(
        {
          _id: input.scope.ngoProfileId,
          isDeleted: false,
          verificationStatus: { $in: ["PENDING", "REJECTED"] },
        },
        {
          $set: { verificationStatus: "PENDING" },
          $push: { verificationDocuments: { $each: newDocs } },
        },
        { returnDocument: "after", runValidators: true }
      )
        .select("+verificationDocuments")
        .lean();

      if (!updated) {
        const exists = await NGOProfile.findOne({
          _id: input.scope.ngoProfileId,
          isDeleted: false,
        })
          .select("verificationStatus")
          .lean();
        if (!exists) {
          throw ApiError.notFound("NGO tenant not found");
        }
        throw ApiError.conflict(
          "Verification documents cannot be resubmitted in the current NGO verification state",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "NGO_VERIFICATION_SUBMITTED",
        entityType: "NGOProfile",
        entityId: input.scope.ngoProfileId,
        metadata: { documentCount: newDocs.length },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toVerificationDetailsDto(
        updated as unknown as INGOProfile & { _id: Types.ObjectId }
      );
    },

    /**
     * Archives an NGO (`isDeleted: true`) using `lockNgoAnchor()` inside a
     * transaction so concurrent invitation acceptances cannot race past the
     * archive check (FIN-03).
     */
    async archiveNgo(input: {
      actor: AuthenticatedUser;
      ngoId: string;
      requestId?: string;
      ipAddress?: string;
    }): Promise<{ id: string; archived: boolean }> {
      const ngoObjId = parseId(input.ngoId, "ngoId");

      const tx = await runInTransaction(startSession, async (session) => {
        await lockNgoAnchor(ngoObjId, session);

        const updated = await NGOProfile.findOneAndUpdate(
          { _id: ngoObjId, isDeleted: false },
          { $set: { isDeleted: true } },
          { returnDocument: "after", session }
        )
          .select("_id isDeleted")
          .lean();

        if (!updated) {
          throw ApiError.notFound("NGO profile not found");
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: ngoObjId,
          action: "NGO_ARCHIVED",
          entityType: "NGOProfile",
          entityId: ngoObjId,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return { id: ngoObjId.toHexString(), archived: true };
      });

      return tx.value;
    },

    // --- Platform / Moderation ---

    async listAllNgosForModeration(
      pagination: ParsedPagination,
      filters: { verificationStatus?: VerificationStatus; city?: string } = {}
    ): Promise<PaginatedResult<TenantNgoDto>> {
      const query: Record<string, unknown> = { isDeleted: false };
      if (filters.verificationStatus) {
        query.verificationStatus = filters.verificationStatus;
      }
      if (filters.city) {
        query["address.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }

      const [rows, total] = await Promise.all([
        NGOProfile.find(query)
          .select("-verificationDocuments")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        NGOProfile.countDocuments(query),
      ]);

      return buildPaginatedResult(
        rows.map((r) =>
          toTenantNgoDto(r as unknown as INGOProfile & { _id: Types.ObjectId })
        ),
        total,
        pagination.page,
        pagination.limit
      );
    },

    async decideNgoVerification(input: {
      actor: AuthenticatedUser;
      ngoId: string;
      dto: DecideNgoVerificationDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<NgoVerificationDetailsDto> {
      const ngoObjId = parseId(input.ngoId, "ngoId");
      const actorObjId = parseId(input.actor.id, "actor userId");
      const now = nowFn();

      const existing = await NGOProfile.findOne({
        _id: ngoObjId,
        isDeleted: false,
      })
        .select("adminUserId verificationStatus")
        .lean();

      if (!existing) {
        throw ApiError.notFound("NGO profile not found");
      }

      const sod = evaluateSeparationOfDuties({
        actorUserId: input.actor.id,
        resourceOwnerOrSubmitterId: existing.adminUserId.toString(),
        action: "VERIFY_NGO",
      });
      if (!sod.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot verify or moderate an NGO you created",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      // Also enforce SoD against the current active NGO_OWNER membership (covers ownership transfer).
      const ownerMembership = await NGOMembership.findOne({
        ngoProfileId: ngoObjId,
        userId: actorObjId,
        role: "NGO_OWNER",
        status: "ACTIVE",
      })
        .select("_id")
        .lean();
      if (ownerMembership) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot verify or moderate an NGO you currently own",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      const ALLOWED_VERIFICATION_TRANSITIONS: Record<string, readonly string[]> = {
        PENDING: ["VERIFIED", "REJECTED", "SUSPENDED"],
        VERIFIED: ["SUSPENDED"],
        SUSPENDED: ["VERIFIED", "REJECTED"],
        REJECTED: [],
      };
      const allowedNext =
        ALLOWED_VERIFICATION_TRANSITIONS[existing.verificationStatus] ?? [];
      if (!allowedNext.includes(input.dto.decision)) {
        throw ApiError.conflict(
          `Cannot transition NGO verification status from ${existing.verificationStatus} to ${input.dto.decision}`,
          ERROR_CODES.CONFLICT
        );
      }

      const before = await NGOProfile.findOneAndUpdate(
        {
          _id: ngoObjId,
          isDeleted: false,
          verificationStatus: existing.verificationStatus,
        },
        {
          $set: {
            verificationStatus: input.dto.decision,
            verifiedBy: actorObjId,
            verifiedAt: now,
            verificationNotes: input.dto.notes,
          },
        },
        { returnDocument: "before", runValidators: true }
      )
        .select("+verificationDocuments")
        .lean();

      if (!before) {
        throw ApiError.conflict(
          "NGO verification status changed concurrently; please refresh and retry",
          ERROR_CODES.CONFLICT
        );
      }

      const updatedDoc = {
        ...before,
        verificationStatus: input.dto.decision,
        verifiedBy: actorObjId,
        verifiedAt: now,
        verificationNotes: input.dto.notes,
      };

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: ngoObjId,
        action: `NGO_VERIFICATION_${input.dto.decision}`,
        entityType: "NGOProfile",
        entityId: ngoObjId,
        metadata: {
          previousStatus: before.verificationStatus,
          newStatus: input.dto.decision,
        },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      // Notify authoritative active NGO_OWNER(s) only when the atomic pre-update
      // verification status changed, preventing duplicate notifications under
      // concurrent or repeated identical moderation requests.
      if (before.verificationStatus !== input.dto.decision) {
        try {
          const owners = await NGOMembership.find({
            ngoProfileId: ngoObjId,
            role: "NGO_OWNER",
            status: "ACTIVE",
          })
            .select("userId")
            .lean();

          if (owners.length > 0) {
            const safeOrgName = (
              updatedDoc.organizationName || "Your NGO"
            ).slice(0, 120);
            const decisionLabel = input.dto.decision.toLowerCase();
            await notificationService.emitBulkNotificationsSafe(
              owners.map((owner) => ({
                recipientUserId: owner.userId.toString(),
                type: "MODERATION",
                title: `NGO verification ${decisionLabel}`,
                message: `Verification status for "${safeOrgName}" was updated to ${input.dto.decision} by moderation.`,
                relatedEntityType: "NGOProfile",
                relatedEntityId: updatedDoc._id.toString(),
              }))
            );
          }
        } catch (err) {
          logger.warn(
            {
              ngoProfileId: ngoObjId.toHexString(),
              errName:
                err instanceof Error ? err.name : "NotificationLookupError",
            },
            "Post-commit NGO verification notification lookup failed"
          );
        }
      }

      return toVerificationDetailsDto(
        updatedDoc as unknown as INGOProfile & { _id: Types.ObjectId }
      );
    },

    async listUsersForAdmin(
      pagination: ParsedPagination,
      filters: { role?: UserRole; accountStatus?: AccountStatus; search?: string } = {}
    ): Promise<PaginatedResult<AdminUserDto>> {
      const query: Record<string, unknown> = { isDeleted: false };
      if (filters.role) query.role = filters.role;
      if (filters.accountStatus) query.accountStatus = filters.accountStatus;
      if (filters.search && filters.search.trim()) {
        const rx = new RegExp(escapeRegex(filters.search.trim()), "i");
        query.$or = [{ fullName: rx }, { email: rx }];
      }

      const [rows, total] = await Promise.all([
        User.find(query)
          .select("-passwordHash -refreshSessions")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        User.countDocuments(query),
      ]);

      return buildPaginatedResult(
        rows.map((r) =>
          toAdminUserDto(r as unknown as IUser & { _id: Types.ObjectId })
        ),
        total,
        pagination.page,
        pagination.limit
      );
    },

    async updateUserPlatformRole(input: {
      actor: AuthenticatedUser;
      targetUserId: string;
      dto: UpdateUserPlatformRoleDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<AdminUserDto> {
      const targetObjId = parseId(input.targetUserId, "userId");
      const target = await User.findOne({ _id: targetObjId, isDeleted: false })
        .select("role accountStatus")
        .lean();

      if (!target) {
        throw ApiError.notFound("User not found");
      }

      const check = canAssignPlatformRole({
        actorRole: input.actor.role,
        actorUserId: input.actor.id,
        targetUserId: input.targetUserId,
        targetCurrentRole: target.role,
        targetNewRole: input.dto.role,
      });
      if (!check.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Requested platform role assignment is not permitted",
          ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
        );
      }

      if (target.role === input.dto.role) {
        throw ApiError.conflict(
          `User already has platform role ${input.dto.role}`,
          ERROR_CODES.CONFLICT
        );
      }

      // Bump tokenVersion so existing JWTs reflect the new global role immediately.
      const updated = await User.findOneAndUpdate(
        { _id: targetObjId, isDeleted: false },
        {
          $set: { role: input.dto.role, refreshSessions: [] },
          $inc: { tokenVersion: 1 },
        },
        { returnDocument: "after", runValidators: true }
      )
        .select("-passwordHash -refreshSessions")
        .lean();

      if (!updated) {
        throw ApiError.notFound("User not found");
      }

      await recordAuditLog({
        actor: input.actor,
        action: "USER_PLATFORM_ROLE_UPDATED",
        entityType: "User",
        entityId: targetObjId,
        metadata: {
          previousRole: target.role,
          newRole: input.dto.role,
          ...(input.dto.reason ? { reason: input.dto.reason } : {}),
        },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toAdminUserDto(
        updated as unknown as IUser & { _id: Types.ObjectId }
      );
    },

    async updateUserAccountStatus(input: {
      actor: AuthenticatedUser;
      targetUserId: string;
      dto: UpdateUserAccountStatusDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<AdminUserDto> {
      const targetObjId = parseId(input.targetUserId, "userId");
      const target = await User.findOne({ _id: targetObjId, isDeleted: false })
        .select("role accountStatus")
        .lean();

      if (!target) {
        throw ApiError.notFound("User not found");
      }

      const check = canManagePlatformUserStatus({
        actorRole: input.actor.role,
        actorUserId: input.actor.id,
        targetUserId: input.targetUserId,
        targetCurrentRole: target.role,
      });
      if (!check.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You do not have authority to modify this user's account status",
          ERROR_CODES.PRIVILEGE_ESCALATION_DENIED
        );
      }

      if (target.accountStatus === input.dto.accountStatus) {
        throw ApiError.conflict(
          `User already has account status ${input.dto.accountStatus}`,
          ERROR_CODES.CONFLICT
        );
      }

      const revokeTokens =
        input.dto.accountStatus === "SUSPENDED" ||
        input.dto.accountStatus === "DEACTIVATED";

      const updateDoc: Record<string, unknown> = {
        $set: {
          accountStatus: input.dto.accountStatus,
          ...(revokeTokens ? { refreshSessions: [] } : {}),
        },
        ...(revokeTokens ? { $inc: { tokenVersion: 1 } } : {}),
      };

      const updated = await User.findOneAndUpdate(
        { _id: targetObjId, isDeleted: false },
        updateDoc,
        { returnDocument: "after", runValidators: true }
      )
        .select("-passwordHash -refreshSessions")
        .lean();

      if (!updated) {
        throw ApiError.notFound("User not found");
      }

      await recordAuditLog({
        actor: input.actor,
        action: "USER_ACCOUNT_STATUS_UPDATED",
        entityType: "User",
        entityId: targetObjId,
        metadata: {
          previousStatus: target.accountStatus,
          newStatus: input.dto.accountStatus,
          ...(input.dto.reason ? { reason: input.dto.reason } : {}),
        },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toAdminUserDto(
        updated as unknown as IUser & { _id: Types.ObjectId }
      );
    },
  };
}

export type NgoService = ReturnType<typeof createNgoService>;
