import { Types } from "mongoose";
import type { CampaignCategory, CampaignStatus } from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { Campaign, type ICampaign } from "../models/Campaign";
import {
  CampaignUpdate,
  type ICampaignUpdate,
} from "../models/CampaignUpdate";
import { NGOProfile } from "../models/NGOProfile";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import {
  buildPaginatedResult,
  type PaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import { buildUniqueSlug } from "../utils/slug";
import { isValidObjectIdString, withTenantFilter } from "../utils/tenantQuery";
import { recordAuditLog } from "./audit.service";
import { evaluateSeparationOfDuties } from "./authorization.service";
import { verifyActiveConsentRecordIds } from "./consent.helper";
import {
  defaultNotificationService,
  type NotificationService,
} from "./notification.service";
import type {
  CloseCampaignDto,
  CreateCampaignDto,
  CreateCampaignUpdateDto,
  ModerateCampaignDto,
  UpdateCampaignDto,
} from "../validators/campaign.validators";

const PUBLIC_CAMPAIGN_STATUSES: readonly CampaignStatus[] = [
  "APPROVED",
  "ACTIVE",
  "COMPLETED",
];

export interface PublicCampaignDto {
  id: string;
  ngoProfileId: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  category: CampaignCategory;
  images: ICampaign["images"];
  currency: string;
  goalAmountMinor: number;
  totalRaisedMinor: number;
  totalSpentMinor: number;
  successfulDonationCount: number;
  location: ICampaign["location"];
  startDate: Date;
  endDate: Date;
  status: CampaignStatus;
  approvedAt?: Date;
  createdAt?: Date;
}

export interface TenantCampaignDto extends PublicCampaignDto {
  createdByUserId: string;
  moderationHistory: ICampaign["moderationHistory"];
  submittedAt?: Date;
  updatedAt?: Date;
}

export interface SafeCampaignUpdateDto {
  id: string;
  campaignId: string;
  ngoProfileId: string;
  title: string;
  description: string;
  milestoneLabel?: string;
  mediaUrls: string[];
  updateDate: Date;
}

function toPublicCampaignDto(
  doc: ICampaign & { _id: { toString(): string } }
): PublicCampaignDto {
  return {
    id: doc._id.toString(),
    ngoProfileId: doc.ngoProfileId.toString(),
    title: doc.title,
    slug: doc.slug,
    summary: doc.summary,
    description: doc.description,
    category: doc.category,
    images: doc.images ?? [],
    currency: doc.currency,
    goalAmountMinor: doc.goalAmountMinor,
    totalRaisedMinor: doc.totalRaisedMinor,
    totalSpentMinor: doc.totalSpentMinor,
    successfulDonationCount: doc.successfulDonationCount,
    location: doc.location,
    startDate: doc.startDate,
    endDate: doc.endDate,
    status: doc.status,
    ...(doc.approvedAt ? { approvedAt: doc.approvedAt } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
  };
}

function toTenantCampaignDto(
  doc: ICampaign & { _id: { toString(): string } }
): TenantCampaignDto {
  return {
    ...toPublicCampaignDto(doc),
    createdByUserId: doc.createdByUserId.toString(),
    moderationHistory: doc.moderationHistory ?? [],
    ...(doc.submittedAt ? { submittedAt: doc.submittedAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

function toCampaignUpdateDto(
  doc: ICampaignUpdate & { _id: { toString(): string } }
): SafeCampaignUpdateDto {
  return {
    id: doc._id.toString(),
    campaignId: doc.campaignId.toString(),
    ngoProfileId: doc.ngoProfileId.toString(),
    title: doc.title,
    description: doc.description,
    ...(doc.milestoneLabel ? { milestoneLabel: doc.milestoneLabel } : {}),
    mediaUrls: doc.mediaUrls ?? [],
    updateDate: doc.updateDate,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

export interface CampaignServiceDeps {
  notificationService?: Pick<NotificationService, "emitNotificationSafe">;
}

export function createCampaignService(deps: CampaignServiceDeps = {}) {
  const notificationService =
    deps.notificationService ?? defaultNotificationService;

  return {
    async listPublicCampaigns(
      pagination: ParsedPagination,
      filters: {
        category?: CampaignCategory;
        city?: string;
        search?: string;
        ngoProfileId?: string;
      } = {}
    ): Promise<PaginatedResult<PublicCampaignDto>> {
      const query: Record<string, unknown> = {
        status: { $in: [...PUBLIC_CAMPAIGN_STATUSES] },
        isDeleted: false,
      };
      if (filters.category) query.category = filters.category;
      if (filters.city) {
        query["location.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }
      if (filters.ngoProfileId && isValidObjectIdString(filters.ngoProfileId)) {
        query.ngoProfileId = new Types.ObjectId(filters.ngoProfileId);
      }
      if (filters.search) {
        const re = new RegExp(escapeRegex(filters.search), "i");
        query.$or = [{ title: re }, { summary: re }];
      }

      const [rows, total] = await Promise.all([
        Campaign.find(query)
          .select("-moderationHistory -createdByUserId")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Campaign.countDocuments(query),
      ]);

      return buildPaginatedResult(
        rows.map((r) =>
          toPublicCampaignDto(r as unknown as ICampaign & { _id: Types.ObjectId })
        ),
        total,
        pagination.page,
        pagination.limit
      );
    },

    async getPublicCampaignById(campaignId: string): Promise<{
      campaign: PublicCampaignDto;
      updates: SafeCampaignUpdateDto[];
    }> {
      const id = parseId(campaignId, "campaignId");
      const doc = await Campaign.findOne({
        _id: id,
        status: { $in: [...PUBLIC_CAMPAIGN_STATUSES] },
        isDeleted: false,
      })
        .select("-moderationHistory -createdByUserId")
        .lean();

      if (!doc) {
        throw ApiError.notFound("Campaign not found");
      }

      const updates = await CampaignUpdate.find({
        campaignId: id,
        ngoProfileId: doc.ngoProfileId,
      })
        .sort({ updateDate: -1 })
        .limit(50)
        .lean();

      return {
        campaign: toPublicCampaignDto(
          doc as unknown as ICampaign & { _id: Types.ObjectId }
        ),
        updates: updates.map((u) =>
          toCampaignUpdateDto(
            u as unknown as ICampaignUpdate & { _id: Types.ObjectId }
          )
        ),
      };
    },

    async createCampaign(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateCampaignDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantCampaignDto> {
      const actorObjId = parseId(input.actor.id, "actor userId");
      const slug = buildUniqueSlug(input.dto.title);

      const created = await Campaign.create({
        ngoProfileId: input.scope.ngoProfileId,
        createdByUserId: actorObjId,
        title: input.dto.title,
        slug,
        summary: input.dto.summary,
        description: input.dto.description,
        category: input.dto.category,
        images: input.dto.images ?? [],
        currency: input.dto.currency,
        goalAmountMinor: input.dto.goalAmountMinor,
        totalRaisedMinor: 0,
        totalSpentMinor: 0,
        successfulDonationCount: 0,
        location: input.dto.location,
        startDate: input.dto.startDate,
        endDate: input.dto.endDate,
        status: "DRAFT",
        moderationHistory: [],
        isDeleted: false,
      });

      const obj = created.toObject() as unknown as ICampaign & {
        _id: Types.ObjectId;
      };

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "CAMPAIGN_CREATED",
        entityType: "Campaign",
        entityId: obj._id,
        metadata: { status: obj.status, category: obj.category },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toTenantCampaignDto(obj);
    },

    async listTenantCampaigns(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: CampaignStatus; category?: CampaignCategory } = {}
    ): Promise<PaginatedResult<TenantCampaignDto>> {
      const query: Record<string, unknown> = { isDeleted: false };
      if (filters.status) query.status = filters.status;
      if (filters.category) query.category = filters.category;

      const scopedFilter = withTenantFilter(scope, query);
      const [rows, total] = await Promise.all([
        Campaign.find(scopedFilter)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Campaign.countDocuments(scopedFilter),
      ]);

      return buildPaginatedResult(
        rows.map((r) =>
          toTenantCampaignDto(r as unknown as ICampaign & { _id: Types.ObjectId })
        ),
        total,
        pagination.page,
        pagination.limit
      );
    },

    async getTenantCampaignById(
      scope: TenantScope,
      campaignId: string
    ): Promise<{
      campaign: TenantCampaignDto;
      updates: SafeCampaignUpdateDto[];
    }> {
      const id = parseId(campaignId, "campaignId");
      const doc = await Campaign.findOne(
        withTenantFilter(scope, { _id: id, isDeleted: false })
      ).lean();

      if (!doc) {
        throw ApiError.notFound("Campaign not found");
      }

      const updates = await CampaignUpdate.find(
        withTenantFilter(scope, { campaignId: id })
      )
        .sort({ updateDate: -1 })
        .limit(50)
        .lean();

      return {
        campaign: toTenantCampaignDto(
          doc as unknown as ICampaign & { _id: Types.ObjectId }
        ),
        updates: updates.map((u) =>
          toCampaignUpdateDto(
            u as unknown as ICampaignUpdate & { _id: Types.ObjectId }
          )
        ),
      };
    },

    async updateTenantCampaign(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      campaignId: string;
      dto: UpdateCampaignDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantCampaignDto> {
      const id = parseId(input.campaignId, "campaignId");
      const existing = await Campaign.findOne(
        withTenantFilter(input.scope, { _id: id, isDeleted: false })
      ).lean();

      if (!existing) {
        throw ApiError.notFound("Campaign not found");
      }

      if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
        throw ApiError.conflict(
          "Only DRAFT or REJECTED campaigns may be edited directly",
          ERROR_CODES.CONFLICT
        );
      }

      const effectiveStart = input.dto.startDate ?? existing.startDate;
      const effectiveEnd = input.dto.endDate ?? existing.endDate;
      if (effectiveEnd <= effectiveStart) {
        throw ApiError.badRequest(
          "endDate must be later than startDate",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const updateSet: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.dto)) {
        if (v !== undefined) updateSet[k] = v;
      }

      const updated = await Campaign.findOneAndUpdate(
        withTenantFilter(input.scope, {
          _id: id,
          isDeleted: false,
          status: { $in: ["DRAFT", "REJECTED"] },
        }),
        { $set: updateSet },
        { returnDocument: "after", runValidators: true }
      ).lean();

      if (!updated) {
        throw ApiError.conflict(
          "Campaign state changed concurrently; please reload and retry",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "CAMPAIGN_UPDATED",
        entityType: "Campaign",
        entityId: id,
        metadata: { updatedFields: Object.keys(updateSet) },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toTenantCampaignDto(
        updated as unknown as ICampaign & { _id: Types.ObjectId }
      );
    },

    async submitCampaign(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      campaignId: string;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantCampaignDto> {
      const id = parseId(input.campaignId, "campaignId");
      const updated = await Campaign.findOneAndUpdate(
        withTenantFilter(input.scope, {
          _id: id,
          isDeleted: false,
          status: { $in: ["DRAFT", "REJECTED"] },
        }),
        {
          $set: {
            status: "PENDING_APPROVAL",
            submittedAt: new Date(),
          },
        },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        const exists = await Campaign.findOne(
          withTenantFilter(input.scope, { _id: id, isDeleted: false })
        )
          .select("status")
          .lean();
        if (!exists) throw ApiError.notFound("Campaign not found");
        throw ApiError.conflict(
          "Only DRAFT or REJECTED campaigns can be submitted for approval",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "CAMPAIGN_SUBMITTED",
        entityType: "Campaign",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toTenantCampaignDto(
        updated as unknown as ICampaign & { _id: Types.ObjectId }
      );
    },

    async publishCampaign(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      campaignId: string;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantCampaignDto> {
      const id = parseId(input.campaignId, "campaignId");
      const updated = await Campaign.findOneAndUpdate(
        withTenantFilter(input.scope, {
          _id: id,
          isDeleted: false,
          status: "APPROVED",
        }),
        { $set: { status: "ACTIVE" } },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        const exists = await Campaign.findOne(
          withTenantFilter(input.scope, { _id: id, isDeleted: false })
        )
          .select("status")
          .lean();
        if (!exists) throw ApiError.notFound("Campaign not found");
        throw ApiError.conflict(
          "Only APPROVED campaigns may be published to ACTIVE",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "CAMPAIGN_PUBLISHED",
        entityType: "Campaign",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toTenantCampaignDto(
        updated as unknown as ICampaign & { _id: Types.ObjectId }
      );
    },

    async closeCampaign(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      campaignId: string;
      dto: CloseCampaignDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantCampaignDto> {
      const id = parseId(input.campaignId, "campaignId");
      const allowedFrom: CampaignStatus[] =
        input.dto.status === "COMPLETED"
          ? ["ACTIVE", "APPROVED"]
          : ["DRAFT", "PENDING_APPROVAL", "APPROVED", "ACTIVE", "REJECTED"];

      const updated = await Campaign.findOneAndUpdate(
        withTenantFilter(input.scope, {
          _id: id,
          isDeleted: false,
          status: { $in: allowedFrom },
        }),
        { $set: { status: input.dto.status } },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        const exists = await Campaign.findOne(
          withTenantFilter(input.scope, { _id: id, isDeleted: false })
        )
          .select("status")
          .lean();
        if (!exists) throw ApiError.notFound("Campaign not found");
        throw ApiError.conflict(
          `Cannot transition campaign to ${input.dto.status} from ${exists.status}`,
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: `CAMPAIGN_${input.dto.status}`,
        entityType: "Campaign",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toTenantCampaignDto(
        updated as unknown as ICampaign & { _id: Types.ObjectId }
      );
    },

    async createCampaignUpdate(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      campaignId: string;
      dto: CreateCampaignUpdateDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<SafeCampaignUpdateDto> {
      const campaignObjId = parseId(input.campaignId, "campaignId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const parent = await Campaign.findOne(
        withTenantFilter(input.scope, { _id: campaignObjId, isDeleted: false })
      )
        .select("_id")
        .lean();
      if (!parent) {
        throw ApiError.notFound("Campaign not found");
      }

      const verifiedConsentIds = await verifyActiveConsentRecordIds({
        consentRecordIds: input.dto.consentRecordIds ?? [],
        campaignId: campaignObjId,
      });

      const created = await CampaignUpdate.create({
        campaignId: campaignObjId,
        ngoProfileId: input.scope.ngoProfileId,
        authorUserId: actorObjId,
        title: input.dto.title,
        description: input.dto.description,
        ...(input.dto.milestoneLabel
          ? { milestoneLabel: input.dto.milestoneLabel }
          : {}),
        mediaUrls: input.dto.mediaUrls ?? [],
        consentRecordIds: verifiedConsentIds,
        updateDate: new Date(),
      });

      const obj = created.toObject() as unknown as ICampaignUpdate & {
        _id: Types.ObjectId;
      };

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "CAMPAIGN_UPDATE_CREATED",
        entityType: "CampaignUpdate",
        entityId: obj._id,
        metadata: { campaignId: campaignObjId.toHexString() },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toCampaignUpdateDto(obj);
    },

    // --- Platform Moderation ---

    async listModerationCampaigns(
      pagination: ParsedPagination,
      filters: { status?: CampaignStatus; category?: CampaignCategory } = {}
    ): Promise<PaginatedResult<TenantCampaignDto>> {
      const query: Record<string, unknown> = { isDeleted: false };
      if (filters.status) query.status = filters.status;
      if (filters.category) query.category = filters.category;

      const [rows, total] = await Promise.all([
        Campaign.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Campaign.countDocuments(query),
      ]);

      return buildPaginatedResult(
        rows.map((r) =>
          toTenantCampaignDto(r as unknown as ICampaign & { _id: Types.ObjectId })
        ),
        total,
        pagination.page,
        pagination.limit
      );
    },

    /**
     * Retrieves a single campaign (any non-deleted status) for platform
     * moderation review. Enforces Separation of Duties (SoD) so moderators
     * cannot review campaigns they created.
     */
    async getModerationCampaignById(
      actor: AuthenticatedUser,
      campaignId: string
    ): Promise<{
      campaign: TenantCampaignDto;
      ngo?: {
        id: string;
        organizationName: string;
        registrationNumber: string;
        verificationStatus: string;
        location: { city: string; state: string; country: string };
      };
    }> {
      const id = parseId(campaignId, "campaignId");
      const doc = await Campaign.findOne({ _id: id, isDeleted: false }).lean();
      if (!doc) {
        throw ApiError.notFound("Campaign not found");
      }

      const sod = evaluateSeparationOfDuties({
        actorUserId: actor.id,
        resourceOwnerOrSubmitterId: doc.createdByUserId.toString(),
        action: "MODERATE_CAMPAIGN",
      });
      if (!sod.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot review a campaign you created",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      const ngo = await NGOProfile.findOne({
        _id: doc.ngoProfileId,
        isDeleted: false,
      })
        .select(
          "organizationName registrationNumber verificationStatus address.city address.state address.country"
        )
        .lean();

      return {
        campaign: toTenantCampaignDto(
          doc as unknown as ICampaign & { _id: Types.ObjectId }
        ),
        ...(ngo
          ? {
              ngo: {
                id: ngo._id.toString(),
                organizationName: ngo.organizationName,
                registrationNumber: ngo.registrationNumber,
                verificationStatus: ngo.verificationStatus,
                location: {
                  city: ngo.address.city,
                  state: ngo.address.state,
                  country: ngo.address.country,
                },
              },
            }
          : {}),
      };
    },

    async moderateCampaign(input: {
      actor: AuthenticatedUser;
      campaignId: string;
      dto: ModerateCampaignDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<TenantCampaignDto> {
      const id = parseId(input.campaignId, "campaignId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const existing = await Campaign.findOne({ _id: id, isDeleted: false })
        .select("ngoProfileId createdByUserId status")
        .lean();
      if (!existing) {
        throw ApiError.notFound("Campaign not found");
      }

      const sod = evaluateSeparationOfDuties({
        actorUserId: input.actor.id,
        resourceOwnerOrSubmitterId: existing.createdByUserId.toString(),
        action: "MODERATE_CAMPAIGN",
      });
      if (!sod.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot moderate a campaign you created",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      const now = new Date();
      const updated = await Campaign.findOneAndUpdate(
        { _id: id, isDeleted: false, status: "PENDING_APPROVAL" },
        {
          $set: {
            status: input.dto.decision,
            ...(input.dto.decision === "APPROVED" ? { approvedAt: now } : {}),
          },
          $push: {
            moderationHistory: {
              decision: input.dto.decision,
              moderatorId: actorObjId,
              notes: input.dto.notes,
              decidedAt: now,
            },
          },
        },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        throw ApiError.conflict(
          "Only PENDING_APPROVAL campaigns can be moderated",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: existing.ngoProfileId,
        action: `CAMPAIGN_MODERATED_${input.dto.decision}`,
        entityType: "Campaign",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      const safeTitle = updated.title.slice(0, 120);
      const outcomeLabel =
        input.dto.decision === "APPROVED" ? "approved" : "rejected";
      await notificationService.emitNotificationSafe({
        recipientUserId: updated.createdByUserId.toString(),
        type: "CAMPAIGN_STATUS",
        title: `Campaign ${outcomeLabel}`,
        message: `Your campaign "${safeTitle}" was ${outcomeLabel} by moderation.`,
        relatedEntityType: "Campaign",
        relatedEntityId: updated._id.toString(),
      });

      return toTenantCampaignDto(
        updated as unknown as ICampaign & { _id: Types.ObjectId }
      );
    },
  };
}

export type CampaignService = ReturnType<typeof createCampaignService>;
