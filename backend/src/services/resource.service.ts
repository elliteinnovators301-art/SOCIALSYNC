import mongoose, { Types, type ClientSession } from "mongoose";
import type {
  FulfillmentVerificationStatus,
  NgoMembershipRole,
  NotificationType,
  RequirementStatus,
  ResourceCategory,
  ResourceListingStatus,
  ResourceRequestApprovalStatus,
  ResourceTransferStatus,
  UrgencyLevel,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { Campaign } from "../models/Campaign";
import { Contribution } from "../models/Contribution";
import { NGOMembership } from "../models/NGOMembership";
import { NGOProfile } from "../models/NGOProfile";
import { NGORequirement } from "../models/NGORequirement";
import { RequirementFulfillment } from "../models/RequirementFulfillment";
import { ResourceListing } from "../models/ResourceListing";
import { ResourceRequest } from "../models/ResourceRequest";
import { ResourceTransfer } from "../models/ResourceTransfer";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import {
  buildPaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import {
  computeRequirementState,
  normalizeUnit,
} from "../utils/requirementMath";
import {
  isValidObjectIdString,
  withDualTenantFilter,
  withTenantFilter,
} from "../utils/tenantQuery";
import { runInTransaction } from "../utils/transaction";
import { recordAuditLog } from "./audit.service";
import { evaluateSeparationOfDuties } from "./authorization.service";
import {
  buildNotificationDedupeKey,
  defaultNotificationService,
  type NotificationService,
} from "./notification.service";
import type {
  CreateFulfillmentDto,
  CreateRequirementDto,
  CreateResourceListingDto,
  CreateResourceRequestDto,
  DecideResourceRequestDto,
  UpdateRequirementDto,
  UpdateResourceListingDto,
  UpdateTransferStatusDto,
  VerifyFulfillmentDto,
} from "../validators/resource.validators";

function parseId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function deriveListingStatus(
  totalQuantity: number,
  allocatedQuantity: number,
  currentStatus: ResourceListingStatus
): ResourceListingStatus {
  if (currentStatus === "EXPIRED" || currentStatus === "WITHDRAWN") {
    return currentStatus;
  }
  if (allocatedQuantity === 0) return "AVAILABLE";
  if (allocatedQuantity < totalQuantity) return "PARTIALLY_ALLOCATED";
  return "ALLOCATED";
}

const RESOURCE_STAFF_ROLES: readonly NgoMembershipRole[] = [
  "NGO_OWNER",
  "NGO_ADMIN",
  "COORDINATOR",
];

const URGENCY_RANK: Readonly<Record<UrgencyLevel, number>> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const SHORTAGE_ALERT_URGENCIES = new Set<UrgencyLevel>(["HIGH", "CRITICAL"]);

function safeNotificationLabel(value: string | undefined, fallback: string): string {
  const trimmed = (value ?? "").trim();
  return (trimmed || fallback).slice(0, 80);
}

async function notifyEligibleResourceStaff(input: {
  notificationService: Pick<NotificationService, "emitBulkNotificationsSafe">;
  ngoProfileId: Types.ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType: string;
  relatedEntityId: Types.ObjectId;
  dedupeParts: ReadonlyArray<string | number>;
  excludeUserId?: string;
}): Promise<void> {
  try {
    const staff = await NGOMembership.find({
      ngoProfileId: input.ngoProfileId,
      role: { $in: RESOURCE_STAFF_ROLES },
      status: "ACTIVE",
    })
      .select("userId")
      .lean();

    const recipientIds = staff
      .map((member) => member.userId.toString())
      .filter((id) => !input.excludeUserId || id !== input.excludeUserId);

    if (recipientIds.length === 0) return;

    await input.notificationService.emitBulkNotificationsSafe(
      recipientIds.map((recipientUserId) => ({
        recipientUserId,
        type: input.type,
        title: input.title,
        message: input.message,
        relatedEntityType: input.relatedEntityType,
        relatedEntityId: input.relatedEntityId.toString(),
        dedupeKey: buildNotificationDedupeKey(...input.dedupeParts, recipientUserId),
      }))
    );
  } catch (err) {
    logger.warn(
      {
        ngoProfileId: input.ngoProfileId.toHexString(),
        type: input.type,
        errName: err instanceof Error ? err.name : "NotificationLookupError",
      },
      "Post-commit resource staff notification lookup failed"
    );
  }
}

export interface ResourceServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
  notificationService?: Pick<
    NotificationService,
    "emitNotificationSafe" | "emitBulkNotificationsSafe"
  >;
}

export function createResourceService(deps: ResourceServiceDeps = {}) {
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());
  const nowFn = deps.now ?? (() => new Date());
  const notificationService =
    deps.notificationService ?? defaultNotificationService;

  return {
    // --- NGORequirement ---

    async listPublicRequirements(
      pagination: ParsedPagination,
      filters: {
        category?: ResourceCategory;
        urgency?: UrgencyLevel;
        city?: string;
      } = {}
    ) {
      const query: Record<string, unknown> = {
        status: { $in: ["OPEN", "PARTIALLY_FULFILLED"] },
        shortageQuantity: { $gt: 0 },
      };
      if (filters.category) query.category = filters.category;
      if (filters.urgency) query.urgency = filters.urgency;
      if (filters.city) {
        query["location.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }

      const urgencyDir = (pagination.sort as Record<string, 1 | -1>).urgency;
      const [rows, total] = await Promise.all([
        urgencyDir
          ? NGORequirement.aggregate([
              { $match: query },
              {
                $addFields: {
                  _urgencyRank: {
                    $switch: {
                      branches: [
                        { case: { $eq: ["$urgency", "CRITICAL"] }, then: 4 },
                        { case: { $eq: ["$urgency", "HIGH"] }, then: 3 },
                        { case: { $eq: ["$urgency", "MEDIUM"] }, then: 2 },
                        { case: { $eq: ["$urgency", "LOW"] }, then: 1 },
                      ],
                      default: 0,
                    },
                  },
                },
              },
              { $sort: { _urgencyRank: urgencyDir, shortageQuantity: -1, _id: 1 } },
              { $skip: pagination.skip },
              { $limit: pagination.limit },
              { $project: { _urgencyRank: 0 } },
            ])
          : NGORequirement.find(query)
              .sort(pagination.sort)
              .skip(pagination.skip)
              .limit(pagination.limit)
              .lean(),
        NGORequirement.countDocuments(query),
      ]);

      const ngoIds = Array.from(new Set(rows.map((r) => r.ngoProfileId.toString())));
      const campIds = Array.from(
        new Set(
          rows
            .map((r) => (r.campaignId ? r.campaignId.toString() : null))
            .filter((v): v is string => Boolean(v))
        )
      );

      const [ngos, campaigns] = await Promise.all([
        ngoIds.length > 0
          ? NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName verificationStatus")
              .lean()
          : [],
        campIds.length > 0
          ? Campaign.find({
              _id: { $in: campIds },
              isDeleted: false,
              status: { $in: ["APPROVED", "ACTIVE", "COMPLETED"] },
            })
              .select("title status currency goalAmountMinor totalRaisedMinor")
              .lean()
          : [],
      ]);

      const ngoMap = new Map(ngos.map((n) => [n._id.toString(), n]));
      const campMap = new Map(campaigns.map((c) => [c._id.toString(), c]));

      const enriched = rows.map((row) => {
        const ngo = ngoMap.get(row.ngoProfileId.toString());
        const campaign = row.campaignId
          ? campMap.get(row.campaignId.toString())
          : undefined;
        return {
          ...row,
          ...(ngo
            ? {
                ngo: {
                  id: ngo._id.toString(),
                  organizationName: ngo.organizationName,
                  verificationStatus: ngo.verificationStatus,
                },
              }
            : {}),
          ...(campaign
            ? {
                campaign: {
                  id: campaign._id.toString(),
                  title: campaign.title,
                  status: campaign.status,
                  currency: campaign.currency,
                  goalAmountMinor: campaign.goalAmountMinor,
                  totalRaisedMinor: campaign.totalRaisedMinor,
                },
              }
            : {}),
        };
      });

      return buildPaginatedResult(enriched, total, pagination.page, pagination.limit);
    },

    async createRequirement(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateRequirementDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      let campaignObjId: Types.ObjectId | undefined;
      if (input.dto.campaignId) {
        campaignObjId = parseId(input.dto.campaignId, "campaignId");
        const campaign = await Campaign.findOne(
          withTenantFilter(input.scope, { _id: campaignObjId, isDeleted: false })
        )
          .select("_id")
          .lean();
        if (!campaign) {
          throw ApiError.notFound("Campaign not found for this NGO");
        }
      }

      const state = computeRequirementState({
        requiredQuantity: input.dto.requiredQuantity,
        onHandQuantity: input.dto.onHandQuantity,
        fulfilledQuantity: 0,
      });

      const created = await NGORequirement.create({
        ngoProfileId: input.scope.ngoProfileId,
        ...(campaignObjId ? { campaignId: campaignObjId } : {}),
        category: input.dto.category,
        resourceName: input.dto.resourceName,
        ...(input.dto.description ? { description: input.dto.description } : {}),
        unit: normalizeUnit(input.dto.unit),
        requiredQuantity: input.dto.requiredQuantity,
        onHandQuantity: input.dto.onHandQuantity,
        fulfilledQuantity: 0,
        shortageQuantity: state.shortageQuantity,
        urgency: input.dto.urgency,
        requiredSkills: input.dto.requiredSkills,
        location: input.dto.location,
        requiredByDate: input.dto.requiredByDate,
        status: state.status,
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "NGO_REQUIREMENT_CREATED",
        entityType: "NGORequirement",
        entityId: created._id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      if (
        SHORTAGE_ALERT_URGENCIES.has(created.urgency) &&
        created.shortageQuantity > 0 &&
        (created.status === "OPEN" || created.status === "PARTIALLY_FULFILLED")
      ) {
        const label = safeNotificationLabel(created.resourceName, "resource");
        await notifyEligibleResourceStaff({
          notificationService,
          ngoProfileId: input.scope.ngoProfileId,
          type: "REQUIREMENT_SHORTAGE",
          title: `${created.urgency} shortage: ${label}`.slice(0, 120),
          message: `A ${created.urgency} requirement for "${label}" has a shortage of ${created.shortageQuantity} ${created.unit}.`,
          relatedEntityType: "NGORequirement",
          relatedEntityId: created._id,
          dedupeParts: ["requirement_shortage", created._id.toString(), created.urgency, "open"],
        });
      }

      return created.toObject();
    },

    async listTenantRequirements(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: RequirementStatus; category?: ResourceCategory } = {}
    ) {
      const filter: Record<string, unknown> = {};
      if (filters.status) filter.status = filters.status;
      if (filters.category) filter.category = filters.category;
      const scoped = withTenantFilter(scope, filter);

      const [rows, total] = await Promise.all([
        NGORequirement.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        NGORequirement.countDocuments(scoped),
      ]);
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async listEligibleRequirementOptions(scope: TenantScope) {
      const scoped = withTenantFilter(scope, {
        status: { $in: ["OPEN", "PARTIALLY_FULFILLED"] },
      });

      const rows = await NGORequirement.find(scoped)
        .select("_id resourceName unit status shortageQuantity")
        .sort({ shortageQuantity: -1, resourceName: 1 })
        .limit(200)
        .lean();

      return rows.map((r) => ({
        _id: r._id.toString(),
        resourceName: r.resourceName,
        unit: r.unit,
        status: r.status,
        shortageQuantity: r.shortageQuantity,
      }));
    },

    async updateRequirement(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      requirementId: string;
      dto: UpdateRequirementDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.requirementId, "requirementId");

      const tx = await runInTransaction(startSession, async (session) => {
        const current = await NGORequirement.findOne(
          withTenantFilter(input.scope, { _id: id })
        )
          .session(session)
          .lean();
        if (!current) {
          throw ApiError.notFound("NGO requirement not found");
        }

        if (
          input.dto.status &&
          current.status !== input.dto.status &&
          (current.status === "FULFILLED" ||
            current.status === "CANCELLED" ||
            current.status === "EXPIRED")
        ) {
          throw ApiError.conflict(
            `Cannot transition requirement from ${current.status} to ${input.dto.status}`,
            ERROR_CODES.CONFLICT
          );
        }

        const nextRequired =
          input.dto.requiredQuantity ?? current.requiredQuantity;
        const nextOnHand = input.dto.onHandQuantity ?? current.onHandQuantity;
        if (nextOnHand + current.fulfilledQuantity > nextRequired) {
          throw ApiError.conflict(
            "onHandQuantity + fulfilledQuantity cannot exceed requiredQuantity",
            ERROR_CODES.CONFLICT
          );
        }

        const computed = computeRequirementState({
          requiredQuantity: nextRequired,
          onHandQuantity: nextOnHand,
          fulfilledQuantity: current.fulfilledQuantity,
          currentStatus: input.dto.status ?? current.status,
        });

        const updated = await NGORequirement.findOneAndUpdate(
          withTenantFilter(input.scope, {
            _id: id,
            status: current.status,
            requiredQuantity: current.requiredQuantity,
            onHandQuantity: current.onHandQuantity,
            fulfilledQuantity: current.fulfilledQuantity,
          }),
          {
            $set: {
              requiredQuantity: nextRequired,
              onHandQuantity: nextOnHand,
              shortageQuantity: computed.shortageQuantity,
              status: computed.status,
              ...(input.dto.urgency ? { urgency: input.dto.urgency } : {}),
              ...(input.dto.description !== undefined
                ? { description: input.dto.description }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();

        if (!updated) {
          throw ApiError.conflict(
            "Requirement changed concurrently; please reload and retry",
            ERROR_CODES.CONFLICT
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "NGO_REQUIREMENT_UPDATED",
          entityType: "NGORequirement",
          entityId: id,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return { previous: current, updated };
      });

      const { previous, updated } = tx.value;
      const isShortageActive =
        updated.shortageQuantity > 0 &&
        (updated.status === "OPEN" || updated.status === "PARTIALLY_FULFILLED") &&
        SHORTAGE_ALERT_URGENCIES.has(updated.urgency);
      const shortageReopened = isShortageActive && previous.shortageQuantity === 0;
      const urgencyEscalated =
        isShortageActive &&
        URGENCY_RANK[updated.urgency] > URGENCY_RANK[previous.urgency];

      if (shortageReopened || urgencyEscalated) {
        const label = safeNotificationLabel(updated.resourceName, "resource");
        const eventTag = shortageReopened ? "reopened" : "escalated";
        const dedupeParts: Array<string | number> = shortageReopened
          ? [
              "requirement_shortage",
              updated._id.toString(),
              updated.urgency,
              eventTag,
              updated.shortageQuantity,
            ]
          : ["requirement_shortage", updated._id.toString(), updated.urgency, eventTag];
        await notifyEligibleResourceStaff({
          notificationService,
          ngoProfileId: input.scope.ngoProfileId,
          type: "REQUIREMENT_SHORTAGE",
          title: `${updated.urgency} shortage: ${label}`.slice(0, 120),
          message: shortageReopened
            ? `A ${updated.urgency} shortage of ${updated.shortageQuantity} ${updated.unit} opened for "${label}".`
            : `Requirement "${label}" escalated to ${updated.urgency} with a shortage of ${updated.shortageQuantity} ${updated.unit}.`,
          relatedEntityType: "NGORequirement",
          relatedEntityId: updated._id,
          dedupeParts,
        });
      }

      return updated;
    },

    // --- ResourceListing ---

    async listPublicResourceListings(
      pagination: ParsedPagination,
      filters: { category?: ResourceCategory; city?: string } = {}
    ) {
      const match: Record<string, unknown> = {
        status: { $in: ["AVAILABLE", "PARTIALLY_ALLOCATED"] },
        availableQuantity: { $gt: 0 },
      };
      if (filters.category) match.category = filters.category;
      if (filters.city) {
        match["location.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }

      const [result] = await ResourceListing.aggregate([
        { $match: match },
        {
          $lookup: {
            from: NGOProfile.collection.name,
            let: { ngoId: "$ngoProfileId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$_id", "$$ngoId"] },
                  isDeleted: false,
                  verificationStatus: "VERIFIED",
                },
              },
              {
                $project: {
                  organizationName: 1,
                  verificationStatus: 1,
                },
              },
            ],
            as: "_ownerNgo",
          },
        },
        { $unwind: "$_ownerNgo" },
        {
          $addFields: {
            ngo: {
              id: { $toString: "$_ownerNgo._id" },
              organizationName: "$_ownerNgo.organizationName",
              verificationStatus: "$_ownerNgo.verificationStatus",
            },
          },
        },
        { $project: { _ownerNgo: 0 } },
        {
          $facet: {
            rows: [
              { $sort: pagination.sort },
              { $skip: pagination.skip },
              { $limit: pagination.limit },
            ],
            meta: [{ $count: "total" }],
          },
        },
      ]);

      const rows = (result?.rows ?? []) as Array<Record<string, unknown>>;
      const total = Number(result?.meta?.[0]?.total ?? 0);
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async createResourceListing(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateResourceListingDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const created = await ResourceListing.create({
        ngoProfileId: input.scope.ngoProfileId,
        category: input.dto.category,
        resourceName: input.dto.resourceName,
        ...(input.dto.description ? { description: input.dto.description } : {}),
        totalQuantity: input.dto.totalQuantity,
        allocatedQuantity: 0,
        availableQuantity: input.dto.totalQuantity,
        unit: normalizeUnit(input.dto.unit),
        condition: input.dto.condition,
        location: input.dto.location,
        ...(input.dto.expiryDate ? { expiryDate: input.dto.expiryDate } : {}),
        status: "AVAILABLE",
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "RESOURCE_LISTING_CREATED",
        entityType: "ResourceListing",
        entityId: created._id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return created.toObject();
    },

    async listTenantResourceListings(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: ResourceListingStatus } = {}
    ) {
      const filter: Record<string, unknown> = {};
      if (filters.status) filter.status = filters.status;
      const scoped = withTenantFilter(scope, filter);

      const [rows, total] = await Promise.all([
        ResourceListing.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ResourceListing.countDocuments(scoped),
      ]);
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async updateResourceListing(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      listingId: string;
      dto: UpdateResourceListingDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.listingId, "listingId");

      const tx = await runInTransaction(startSession, async (session) => {
        const current = await ResourceListing.findOne(
          withTenantFilter(input.scope, { _id: id })
        )
          .session(session)
          .lean();
        if (!current) {
          throw ApiError.notFound("Resource listing not found");
        }

        const nextTotal = input.dto.totalQuantity ?? current.totalQuantity;
        if (nextTotal < current.allocatedQuantity) {
          throw ApiError.conflict(
            "totalQuantity cannot be less than allocatedQuantity",
            ERROR_CODES.CONFLICT
          );
        }

        const nextAvailable = nextTotal - current.allocatedQuantity;
        const nextStatus = deriveListingStatus(
          nextTotal,
          current.allocatedQuantity,
          input.dto.status ?? current.status
        );

        const updated = await ResourceListing.findOneAndUpdate(
          withTenantFilter(input.scope, {
            _id: id,
            totalQuantity: current.totalQuantity,
            allocatedQuantity: current.allocatedQuantity,
          }),
          {
            $set: {
              totalQuantity: nextTotal,
              availableQuantity: nextAvailable,
              status: nextStatus,
              ...(input.dto.description !== undefined
                ? { description: input.dto.description }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();

        if (!updated) {
          throw ApiError.conflict(
            "Resource listing changed concurrently; please retry",
            ERROR_CODES.CONFLICT
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "RESOURCE_LISTING_UPDATED",
          entityType: "ResourceListing",
          entityId: id,
          metadata: {
            previousTotalQuantity: current.totalQuantity,
            nextTotalQuantity: updated.totalQuantity,
            previousStatus: current.status,
            nextStatus: updated.status,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return updated;
      });

      return tx.value;
    },

    // --- Dual-Tenant ResourceRequest & Atomic Allocation ---

    async createResourceRequest(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateResourceRequestDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const listingObjId = parseId(
        input.dto.resourceListingId,
        "resourceListingId"
      );

      const listing = await ResourceListing.findOne({
        _id: listingObjId,
        status: { $in: ["AVAILABLE", "PARTIALLY_ALLOCATED"] },
      }).lean();

      if (!listing) {
        throw ApiError.notFound("Available resource listing not found");
      }

      if (listing.ngoProfileId.equals(input.scope.ngoProfileId)) {
        throw ApiError.badRequest(
          "An NGO cannot request its own surplus resource listing",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const ownerNgo = await NGOProfile.findOne({
        _id: listing.ngoProfileId,
        isDeleted: false,
        verificationStatus: "VERIFIED",
      })
        .select("_id")
        .lean();
      if (!ownerNgo) {
        throw ApiError.notFound("Available resource listing not found");
      }

      if (input.dto.requestedQuantity > listing.availableQuantity) {
        throw ApiError.conflict(
          "Requested quantity exceeds currently available surplus",
          ERROR_CODES.CONFLICT
        );
      }

      let reqObjId: Types.ObjectId | undefined;
      if (input.dto.linkedRequirementId) {
        reqObjId = parseId(
          input.dto.linkedRequirementId,
          "linkedRequirementId"
        );
        const requirement = await NGORequirement.findOne(
          withTenantFilter(input.scope, { _id: reqObjId })
        )
          .select("unit")
          .lean();
        if (!requirement) {
          throw ApiError.notFound("Linked NGO requirement not found");
        }
        if (normalizeUnit(requirement.unit) !== normalizeUnit(listing.unit)) {
          throw ApiError.badRequest(
            `Unit mismatch between requirement (${requirement.unit}) and listing (${listing.unit})`,
            ERROR_CODES.VALIDATION_ERROR
          );
        }
      }

      const created = await ResourceRequest.create({
        requestingNgoProfileId: input.scope.ngoProfileId,
        ownerNgoProfileId: listing.ngoProfileId,
        resourceListingId: listingObjId,
        ...(reqObjId ? { linkedRequirementId: reqObjId } : {}),
        requestedQuantity: input.dto.requestedQuantity,
        requestDate: nowFn(),
        ...(input.dto.justification
          ? { justification: input.dto.justification }
          : {}),
        approvalStatus: "PENDING",
        fulfillmentStatus: "NOT_STARTED",
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "RESOURCE_REQUEST_CREATED",
        entityType: "ResourceRequest",
        entityId: created._id,
        metadata: {
          ownerNgoProfileId: listing.ngoProfileId.toHexString(),
          requestedQuantity: input.dto.requestedQuantity,
        },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      const label = safeNotificationLabel(listing.resourceName, "resource");
      await notifyEligibleResourceStaff({
        notificationService,
        ngoProfileId: listing.ngoProfileId,
        type: "RESOURCE_REQUEST",
        title: "New resource request received",
        message: `A partner NGO requested ${input.dto.requestedQuantity} ${listing.unit} of "${label}".`,
        relatedEntityType: "ResourceRequest",
        relatedEntityId: created._id,
        dedupeParts: ["resource_request", created._id.toString(), "created"],
        excludeUserId: input.actor.id,
      });

      return created.toObject();
    },

    async listParticipantResourceRequests(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { approvalStatus?: ResourceRequestApprovalStatus } = {}
    ) {
      const extra: Record<string, unknown> = {};
      if (filters.approvalStatus) extra.approvalStatus = filters.approvalStatus;
      const dualFilter = withDualTenantFilter(
        scope,
        "requestingNgoProfileId",
        "ownerNgoProfileId",
        extra
      );

      const [rows, total] = await Promise.all([
        ResourceRequest.find(dualFilter)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ResourceRequest.countDocuments(dualFilter),
      ]);

      // Batched display-name enrichment (zero N+1 queries; neutral fallbacks on UI)
      const listingIds = Array.from(
        new Set(rows.map((r) => r.resourceListingId.toString()))
      );
      const ngoIds = Array.from(
        new Set(
          rows.flatMap((r) => [
            r.ownerNgoProfileId.toString(),
            r.requestingNgoProfileId.toString(),
          ])
        )
      );
      const reqIds = Array.from(
        new Set(
          rows
            .map((r) => r.linkedRequirementId?.toString())
            .filter((v): v is string => Boolean(v))
        )
      );

      const [listings, ngos, requirements] = await Promise.all([
        listingIds.length > 0
          ? ResourceListing.find({ _id: { $in: listingIds } })
              .select("resourceName unit")
              .lean()
          : [],
        ngoIds.length > 0
          ? NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName")
              .lean()
          : [],
        reqIds.length > 0
          ? NGORequirement.find({ _id: { $in: reqIds } })
              .select("resourceName")
              .lean()
          : [],
      ]);

      const listingMap = new Map(listings.map((l) => [l._id.toString(), l]));
      const ngoMap = new Map(
        ngos.map((n) => [n._id.toString(), n.organizationName])
      );
      const reqMap = new Map(
        requirements.map((r) => [r._id.toString(), r.resourceName])
      );

      const enriched = rows.map((row) => {
        const listing = listingMap.get(row.resourceListingId.toString());
        const ownerNgoName = ngoMap.get(row.ownerNgoProfileId.toString());
        const requestingNgoName = ngoMap.get(
          row.requestingNgoProfileId.toString()
        );
        const linkedRequirementName = row.linkedRequirementId
          ? reqMap.get(row.linkedRequirementId.toString())
          : undefined;
        return {
          ...row,
          ...(listing
            ? { resourceName: listing.resourceName, unit: listing.unit }
            : {}),
          ...(ownerNgoName ? { ownerNgoName } : {}),
          ...(requestingNgoName ? { requestingNgoName } : {}),
          ...(linkedRequirementName ? { linkedRequirementName } : {}),
        };
      });

      return buildPaginatedResult(
        enriched,
        total,
        pagination.page,
        pagination.limit
      );
    },

    /**
     * Owner-side decision. On `APPROVED`, atomically allocates inventory with
     * `{ availableQuantity: { $gte: qty } }` and creates the unique `ResourceTransfer`
     * inside a single MongoDB snapshot transaction (prevents double-allocation!).
     */
    async decideResourceRequest(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      requestIdStr: string;
      dto: DecideResourceRequestDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const reqObjId = parseId(input.requestIdStr, "requestId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        const rr = await ResourceRequest.findOne({
          _id: reqObjId,
          ownerNgoProfileId: input.scope.ngoProfileId,
        })
          .session(session)
          .lean();
        if (!rr) {
          throw ApiError.notFound("Resource request not found");
        }
        if (rr.approvalStatus !== "PENDING") {
          throw ApiError.conflict(
            `Resource request has already been decided (${rr.approvalStatus})`,
            ERROR_CODES.CONFLICT
          );
        }

        const now = nowFn();
        if (input.dto.decision === "REJECTED") {
          const rejected = await ResourceRequest.findOneAndUpdate(
            {
              _id: reqObjId,
              ownerNgoProfileId: input.scope.ngoProfileId,
              approvalStatus: "PENDING",
            },
            {
              $set: {
                approvalStatus: "REJECTED",
                fulfillmentStatus: "CANCELLED",
                decidedByUserId: actorObjId,
                decidedAt: now,
                ...(input.dto.decisionNotes
                  ? { decisionNotes: input.dto.decisionNotes }
                  : {}),
              },
            },
            { returnDocument: "after", session }
          ).lean();
          if (!rejected) {
            throw ApiError.conflict(
              "Resource request changed concurrently",
              ERROR_CODES.CONFLICT
            );
          }

          await recordAuditLog({
            actor: input.actor,
            ngoProfileId: input.scope.ngoProfileId,
            action: "RESOURCE_REQUEST_REJECTED",
            entityType: "ResourceRequest",
            entityId: reqObjId,
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            session,
          });

          return { request: rejected, transfer: null };
        }

        // Atomic guarded inventory reservation preventing over-allocation races.
        const qty = rr.requestedQuantity;
        const allocatedListing = await ResourceListing.findOneAndUpdate(
          {
            _id: rr.resourceListingId,
            ngoProfileId: input.scope.ngoProfileId,
            status: { $in: ["AVAILABLE", "PARTIALLY_ALLOCATED"] },
            availableQuantity: { $gte: qty },
          },
          [
            {
              $set: {
                allocatedQuantity: { $add: ["$allocatedQuantity", qty] },
                availableQuantity: { $subtract: ["$availableQuantity", qty] },
              },
            },
            {
              $set: {
                status: {
                  $cond: [
                    { $eq: ["$availableQuantity", 0] },
                    "ALLOCATED",
                    "PARTIALLY_ALLOCATED",
                  ],
                },
              },
            },
          ],
          { returnDocument: "after", session, updatePipeline: true }
        ).lean();

        if (!allocatedListing) {
          throw ApiError.conflict(
            "Insufficient available resource quantity to approve this request",
            ERROR_CODES.CONFLICT
          );
        }

        const approved = await ResourceRequest.findOneAndUpdate(
          {
            _id: reqObjId,
            ownerNgoProfileId: input.scope.ngoProfileId,
            approvalStatus: "PENDING",
          },
          {
            $set: {
              approvalStatus: "APPROVED",
              fulfillmentStatus: "SCHEDULED",
              decidedByUserId: actorObjId,
              decidedAt: now,
              ...(input.dto.decisionNotes
                ? { decisionNotes: input.dto.decisionNotes }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();
        if (!approved) {
          throw ApiError.conflict(
            "Resource request changed concurrently",
            ERROR_CODES.CONFLICT
          );
        }

        const [transfer] = await ResourceTransfer.create(
          [
            {
              resourceRequestId: rr._id,
              sourceNgoProfileId: rr.ownerNgoProfileId,
              receivingNgoProfileId: rr.requestingNgoProfileId,
              resourceListingId: rr.resourceListingId,
              ...(rr.linkedRequirementId
                ? { linkedRequirementId: rr.linkedRequirementId }
                : {}),
              quantityTransferred: qty,
              unit: allocatedListing.unit,
              transferDate: now,
              status: "SCHEDULED",
            },
          ],
          { session }
        );

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "RESOURCE_REQUEST_APPROVED",
          entityType: "ResourceRequest",
          entityId: reqObjId,
          metadata: {
            transferId: transfer._id.toHexString(),
            quantityAllocated: qty,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return { request: approved, transfer: transfer.toObject() };
      });

      const decided = tx.value.request;
      const decisionLabel = input.dto.decision.toLowerCase();
      await notifyEligibleResourceStaff({
        notificationService,
        ngoProfileId: decided.requestingNgoProfileId,
        type: "RESOURCE_REQUEST",
        title: `Resource request ${decisionLabel}`,
        message: `Your resource request for ${decided.requestedQuantity} unit(s) was ${input.dto.decision}.`,
        relatedEntityType: "ResourceRequest",
        relatedEntityId: decided._id,
        dedupeParts: [
          "resource_request",
          decided._id.toString(),
          "decided",
          input.dto.decision,
        ],
        excludeUserId: input.actor.id,
      });

      return tx.value;
    },

    async cancelResourceRequest(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      requestIdStr: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const reqObjId = parseId(input.requestIdStr, "requestId");
      const updated = await ResourceRequest.findOneAndUpdate(
        {
          _id: reqObjId,
          requestingNgoProfileId: input.scope.ngoProfileId,
          approvalStatus: "PENDING",
        },
        {
          $set: {
            approvalStatus: "CANCELLED",
            fulfillmentStatus: "CANCELLED",
          },
        },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        const exists = await ResourceRequest.findOne({
          _id: reqObjId,
          requestingNgoProfileId: input.scope.ngoProfileId,
        })
          .select("approvalStatus")
          .lean();
        if (!exists) throw ApiError.notFound("Resource request not found");
        throw ApiError.conflict(
          "Only PENDING resource requests may be cancelled by requester",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "RESOURCE_REQUEST_CANCELLED",
        entityType: "ResourceRequest",
        entityId: reqObjId,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      await notifyEligibleResourceStaff({
        notificationService,
        ngoProfileId: updated.ownerNgoProfileId,
        type: "RESOURCE_REQUEST",
        title: "Resource request cancelled",
        message: `A pending request for ${updated.requestedQuantity} unit(s) was cancelled by the requesting NGO.`,
        relatedEntityType: "ResourceRequest",
        relatedEntityId: updated._id,
        dedupeParts: ["resource_request", updated._id.toString(), "cancelled"],
        excludeUserId: input.actor.id,
      });

      return updated;
    },

    // --- Dual-Tenant ResourceTransfer ---

    async listParticipantTransfers(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: ResourceTransferStatus } = {}
    ) {
      const extra: Record<string, unknown> = {};
      if (filters.status) extra.status = filters.status;
      const dualFilter = withDualTenantFilter(
        scope,
        "sourceNgoProfileId",
        "receivingNgoProfileId",
        extra
      );

      const [rows, total] = await Promise.all([
        ResourceTransfer.find(dualFilter)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ResourceTransfer.countDocuments(dualFilter),
      ]);

      // Batched display-name enrichment (zero N+1 queries; neutral fallbacks on UI)
      const listingIds = Array.from(
        new Set(rows.map((r) => r.resourceListingId.toString()))
      );
      const ngoIds = Array.from(
        new Set(
          rows.flatMap((r) => [
            r.sourceNgoProfileId.toString(),
            r.receivingNgoProfileId.toString(),
          ])
        )
      );
      const reqIds = Array.from(
        new Set(
          rows
            .map((r) => r.linkedRequirementId?.toString())
            .filter((v): v is string => Boolean(v))
        )
      );

      const [listings, ngos, requirements] = await Promise.all([
        listingIds.length > 0
          ? ResourceListing.find({ _id: { $in: listingIds } })
              .select("resourceName")
              .lean()
          : [],
        ngoIds.length > 0
          ? NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName")
              .lean()
          : [],
        reqIds.length > 0
          ? NGORequirement.find({ _id: { $in: reqIds } })
              .select("resourceName")
              .lean()
          : [],
      ]);

      const listingMap = new Map(
        listings.map((l) => [l._id.toString(), l.resourceName])
      );
      const ngoMap = new Map(
        ngos.map((n) => [n._id.toString(), n.organizationName])
      );
      const reqMap = new Map(
        requirements.map((r) => [r._id.toString(), r.resourceName])
      );

      const enriched = rows.map((row) => {
        const resourceName = listingMap.get(row.resourceListingId.toString());
        const sourceNgoName = ngoMap.get(row.sourceNgoProfileId.toString());
        const receivingNgoName = ngoMap.get(
          row.receivingNgoProfileId.toString()
        );
        const linkedRequirementName = row.linkedRequirementId
          ? reqMap.get(row.linkedRequirementId.toString())
          : undefined;
        return {
          ...row,
          ...(resourceName ? { resourceName } : {}),
          ...(sourceNgoName ? { sourceNgoName } : {}),
          ...(receivingNgoName ? { receivingNgoName } : {}),
          ...(linkedRequirementName ? { linkedRequirementName } : {}),
        };
      });

      return buildPaginatedResult(
        enriched,
        total,
        pagination.page,
        pagination.limit
      );
    },

    async updateTransferSourceStatus(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      transferId: string;
      dto: UpdateTransferStatusDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const transferObjId = parseId(input.transferId, "transferId");

      const tx = await runInTransaction(startSession, async (session) => {
        const transfer = await ResourceTransfer.findOne({
          _id: transferObjId,
          sourceNgoProfileId: input.scope.ngoProfileId,
        })
          .session(session)
          .lean();
        if (!transfer) {
          throw ApiError.notFound("Resource transfer not found");
        }

        const allowedFrom: Record<
          "IN_TRANSIT" | "DELIVERED" | "CANCELLED",
          ResourceTransferStatus[]
        > = {
          IN_TRANSIT: ["SCHEDULED"],
          DELIVERED: ["IN_TRANSIT"],
          CANCELLED: ["SCHEDULED"],
        };
        if (!allowedFrom[input.dto.status].includes(transfer.status)) {
          throw ApiError.conflict(
            `Invalid transfer transition: ${transfer.status} -> ${input.dto.status}`,
            ERROR_CODES.CONFLICT
          );
        }

        const updated = await ResourceTransfer.findOneAndUpdate(
          {
            _id: transferObjId,
            sourceNgoProfileId: input.scope.ngoProfileId,
            status: transfer.status,
          },
          {
            $set: {
              status: input.dto.status,
              ...(input.dto.trackingNotes
                ? { trackingNotes: input.dto.trackingNotes }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();

        if (!updated) {
          throw ApiError.conflict(
            "Transfer state changed concurrently",
            ERROR_CODES.CONFLICT
          );
        }

        if (input.dto.status === "CANCELLED") {
          const qty = transfer.quantityTransferred;
          const restoreRes = await ResourceListing.updateOne(
            {
              _id: transfer.resourceListingId,
              allocatedQuantity: { $gte: qty },
            },
            [
              {
                $set: {
                  allocatedQuantity: { $subtract: ["$allocatedQuantity", qty] },
                  availableQuantity: { $add: ["$availableQuantity", qty] },
                },
              },
              {
                $set: {
                  status: {
                    $cond: [
                      { $in: ["$status", ["WITHDRAWN", "EXPIRED"]] },
                      "$status",
                      {
                        $cond: [
                          { $eq: ["$allocatedQuantity", 0] },
                          "AVAILABLE",
                          "PARTIALLY_ALLOCATED",
                        ],
                      },
                    ],
                  },
                },
              },
            ],
            { session, updatePipeline: true }
          );
          if (restoreRes.matchedCount !== 1) {
            throw ApiError.conflict(
              "Resource listing inventory inconsistency prevented transfer cancellation",
              ERROR_CODES.CONFLICT
            );
          }
          await ResourceRequest.updateOne(
            { _id: transfer.resourceRequestId },
            { $set: { fulfillmentStatus: "CANCELLED" } },
            { session }
          );
        } else if (input.dto.status === "IN_TRANSIT") {
          await ResourceRequest.updateOne(
            { _id: transfer.resourceRequestId },
            { $set: { fulfillmentStatus: "IN_TRANSIT" } },
            { session }
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: `RESOURCE_TRANSFER_${input.dto.status}`,
          entityType: "ResourceTransfer",
          entityId: transferObjId,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return updated;
      });

      const updatedTransfer = tx.value;
      await notifyEligibleResourceStaff({
        notificationService,
        ngoProfileId: updatedTransfer.receivingNgoProfileId,
        type: "RESOURCE_TRANSFER",
        title: `Resource transfer ${input.dto.status.toLowerCase().replace(/_/g, " ")}`,
        message: `Incoming resource transfer (${updatedTransfer.quantityTransferred} ${updatedTransfer.unit}) status changed to ${input.dto.status}.`,
        relatedEntityType: "ResourceTransfer",
        relatedEntityId: updatedTransfer._id,
        dedupeParts: [
          "resource_transfer",
          updatedTransfer._id.toString(),
          "status",
          input.dto.status,
        ],
        excludeUserId: input.actor.id,
      });

      return updatedTransfer;
    },

    async confirmTransferReceipt(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      transferId: string;
      trackingNotes?: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const transferObjId = parseId(input.transferId, "transferId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        const updated = await ResourceTransfer.findOneAndUpdate(
          {
            _id: transferObjId,
            receivingNgoProfileId: input.scope.ngoProfileId,
            status: "DELIVERED",
          },
          {
            $set: {
              status: "CONFIRMED",
              verifiedBy: actorObjId,
              verifiedAt: nowFn(),
              ...(input.trackingNotes
                ? { trackingNotes: input.trackingNotes }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();

        if (!updated) {
          const exists = await ResourceTransfer.findOne({
            _id: transferObjId,
            receivingNgoProfileId: input.scope.ngoProfileId,
          })
            .select("status")
            .session(session)
            .lean();
          if (!exists) throw ApiError.notFound("Resource transfer not found");
          throw ApiError.conflict(
            `Only DELIVERED transfers can be confirmed (current: ${exists.status})`,
            ERROR_CODES.CONFLICT
          );
        }

        await ResourceRequest.updateOne(
          { _id: updated.resourceRequestId },
          { $set: { fulfillmentStatus: "FULFILLED" } },
          { session }
        );

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "RESOURCE_TRANSFER_CONFIRMED",
          entityType: "ResourceTransfer",
          entityId: transferObjId,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return updated;
      });

      const confirmedTransfer = tx.value;
      await notifyEligibleResourceStaff({
        notificationService,
        ngoProfileId: confirmedTransfer.sourceNgoProfileId,
        type: "RESOURCE_TRANSFER",
        title: "Resource transfer confirmed",
        message: `The receiving NGO confirmed receipt of your resource transfer (${confirmedTransfer.quantityTransferred} ${confirmedTransfer.unit}).`,
        relatedEntityType: "ResourceTransfer",
        relatedEntityId: confirmedTransfer._id,
        dedupeParts: [
          "resource_transfer",
          confirmedTransfer._id.toString(),
          "status",
          "CONFIRMED",
        ],
        excludeUserId: input.actor.id,
      });

      return confirmedTransfer;
    },

    // --- RequirementFulfillment ---

    async createFulfillment(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      requirementId: string;
      dto: CreateFulfillmentDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const reqObjId = parseId(input.requirementId, "requirementId");
      const actorObjId = parseId(input.actor.id, "actor userId");
      const normalizedUnit = normalizeUnit(input.dto.unit);
      const contribObjId = input.dto.contributionId
        ? parseId(input.dto.contributionId, "contributionId")
        : undefined;
      const transferObjId = input.dto.resourceTransferId
        ? parseId(input.dto.resourceTransferId, "resourceTransferId")
        : undefined;

      try {
        const tx = await runInTransaction(startSession, async (session) => {
          const requirement = await NGORequirement.findOne(
            withTenantFilter(input.scope, { _id: reqObjId })
          )
            .session(session)
            .lean();
          if (!requirement) {
            throw ApiError.notFound("NGO requirement not found");
          }
          if (
            requirement.status === "CANCELLED" ||
            requirement.status === "EXPIRED"
          ) {
            throw ApiError.conflict(
              `Cannot fulfill a ${requirement.status} requirement`,
              ERROR_CODES.CONFLICT
            );
          }
          if (normalizeUnit(requirement.unit) !== normalizedUnit) {
            throw ApiError.badRequest(
              `Unit mismatch: requirement expects '${requirement.unit}'`,
              ERROR_CODES.VALIDATION_ERROR
            );
          }

          if (contribObjId) {
            const existingContrib = await Contribution.findOne(
              withTenantFilter(input.scope, { _id: contribObjId })
            )
              .session(session)
              .lean();
            if (!existingContrib) {
              throw ApiError.notFound("Contribution not found for this NGO");
            }
            if (!existingContrib.requirementId.equals(reqObjId)) {
              throw ApiError.badRequest(
                "Contribution is linked to a different requirement",
                ERROR_CODES.VALIDATION_ERROR
              );
            }
            if (
              existingContrib.status !== "DELIVERED" &&
              existingContrib.status !== "VERIFIED"
            ) {
              throw ApiError.conflict(
                "Contribution must be DELIVERED or VERIFIED before recording fulfillment",
                ERROR_CODES.CONFLICT
              );
            }
            if (normalizeUnit(existingContrib.unit) !== normalizedUnit) {
              throw ApiError.badRequest(
                "Contribution unit does not match requirement unit",
                ERROR_CODES.VALIDATION_ERROR
              );
            }
            if (input.dto.fulfilledQuantity > existingContrib.quantity) {
              throw ApiError.badRequest(
                "Fulfillment quantity cannot exceed contribution quantity",
                ERROR_CODES.VALIDATION_ERROR
              );
            }

            // Shared-document write lock on the Contribution document (zero schema changes).
            // Strictly advancing updatedAt guarantees a non-no-op WiredTiger write conflict
            // against concurrent updateContributionStatus() cancellation on the same document.
            const nextTouch = new Date(
              Math.max(
                nowFn().getTime(),
                (existingContrib.updatedAt?.getTime() ?? 0) + 1
              )
            );
            const lockedContrib = await Contribution.findOneAndUpdate(
              withTenantFilter(input.scope, {
                _id: contribObjId,
                status: { $in: ["DELIVERED", "VERIFIED"] },
              }),
              { $set: { updatedAt: nextTouch } },
              { returnDocument: "after", session, timestamps: false }
            ).lean();
            if (!lockedContrib) {
              throw ApiError.conflict(
                "Contribution must be DELIVERED or VERIFIED before recording fulfillment",
                ERROR_CODES.CONFLICT
              );
            }
          }

          if (transferObjId) {
            const transfer = await ResourceTransfer.findOne({
              _id: transferObjId,
              receivingNgoProfileId: input.scope.ngoProfileId,
            })
              .session(session)
              .lean();
            if (!transfer) {
              throw ApiError.notFound(
                "Confirmed incoming resource transfer not found for this NGO"
              );
            }
            if (
              transfer.linkedRequirementId &&
              !transfer.linkedRequirementId.equals(reqObjId)
            ) {
              throw ApiError.badRequest(
                "Transfer is linked to a different requirement",
                ERROR_CODES.VALIDATION_ERROR
              );
            }
            if (transfer.status !== "CONFIRMED") {
              throw ApiError.conflict(
                "Resource transfer must be CONFIRMED before recording fulfillment",
                ERROR_CODES.CONFLICT
              );
            }
            if (normalizeUnit(transfer.unit) !== normalizedUnit) {
              throw ApiError.badRequest(
                "Transfer unit does not match requirement unit",
                ERROR_CODES.VALIDATION_ERROR
              );
            }
            if (input.dto.fulfilledQuantity > transfer.quantityTransferred) {
              throw ApiError.badRequest(
                "Fulfillment quantity cannot exceed transferred quantity",
                ERROR_CODES.VALIDATION_ERROR
              );
            }
          }

          if (
            requirement.onHandQuantity +
              requirement.fulfilledQuantity +
              input.dto.fulfilledQuantity >
            requirement.requiredQuantity
          ) {
            throw ApiError.conflict(
              "Fulfillment would exceed requiredQuantity",
              ERROR_CODES.CONFLICT
            );
          }

          const [created] = await RequirementFulfillment.create(
            [
              {
                requirementId: reqObjId,
                ngoProfileId: input.scope.ngoProfileId,
                ...(contribObjId ? { contributionId: contribObjId } : {}),
                ...(transferObjId ? { resourceTransferId: transferObjId } : {}),
                fulfilledQuantity: input.dto.fulfilledQuantity,
                unit: normalizedUnit,
                fulfillmentDate: nowFn(),
                verificationStatus: "PENDING",
                evidenceUrls: input.dto.evidenceUrls,
                recordedBy: actorObjId,
                ...(input.dto.notes ? { notes: input.dto.notes } : {}),
              },
            ],
            { session }
          );

          await recordAuditLog({
            actor: input.actor,
            ngoProfileId: input.scope.ngoProfileId,
            action: "FULFILLMENT_RECORDED",
            entityType: "RequirementFulfillment",
            entityId: created._id,
            metadata: {
              requirementId: reqObjId.toHexString(),
              fulfilledQuantity: input.dto.fulfilledQuantity,
            },
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            session,
          });

          return created.toObject();
        });

        return tx.value;
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw ApiError.conflict(
            "This contribution or transfer has already been recorded as a fulfillment",
            ERROR_CODES.DUPLICATE_KEY
          );
        }
        throw err;
      }
    },

    /**
     * Tenant-scoped listing of fulfillments submitted by the active NGO.
     * Enriches linked requirement details via a single batched query (no N+1)
     * and omits internal user ObjectIds (recordedBy/verifiedBy) for least privilege.
     */
    async listTenantFulfillments(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: {
        verificationStatus?: FulfillmentVerificationStatus;
        requirementId?: string;
      } = {}
    ) {
      const extra: Record<string, unknown> = {};
      if (filters.verificationStatus) {
        extra.verificationStatus = filters.verificationStatus;
      }
      if (filters.requirementId && isValidObjectIdString(filters.requirementId)) {
        extra.requirementId = new Types.ObjectId(filters.requirementId);
      }

      const query = withTenantFilter(scope, extra);
      const [rows, total] = await Promise.all([
        RequirementFulfillment.find(query)
          .select(
            "requirementId ngoProfileId contributionId resourceTransferId fulfilledQuantity unit fulfillmentDate verificationStatus evidenceUrls notes verificationNotes verifiedAt createdAt updatedAt"
          )
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        RequirementFulfillment.countDocuments(query),
      ]);

      const reqIds = Array.from(
        new Set(rows.map((r) => r.requirementId.toString()))
      );
      const requirements =
        reqIds.length > 0
          ? await NGORequirement.find(
              withTenantFilter(scope, { _id: { $in: reqIds } })
            )
              .select(
                "resourceName category urgency unit requiredQuantity onHandQuantity fulfilledQuantity shortageQuantity status"
              )
              .lean()
          : [];
      const reqMap = new Map(requirements.map((r) => [r._id.toString(), r]));

      const items = rows.map((row) => {
        const reqInfo = reqMap.get(row.requirementId.toString());
        return {
          id: row._id.toString(),
          requirementId: row.requirementId.toString(),
          ngoProfileId: row.ngoProfileId.toString(),
          ...(row.contributionId
            ? { contributionId: row.contributionId.toString() }
            : {}),
          ...(row.resourceTransferId
            ? { resourceTransferId: row.resourceTransferId.toString() }
            : {}),
          fulfilledQuantity: row.fulfilledQuantity,
          unit: row.unit,
          fulfillmentDate: row.fulfillmentDate,
          verificationStatus: row.verificationStatus,
          evidenceUrls: row.evidenceUrls ?? [],
          ...(row.notes ? { notes: row.notes } : {}),
          ...(row.verificationNotes
            ? { verificationNotes: row.verificationNotes }
            : {}),
          ...(row.verifiedAt ? { verifiedAt: row.verifiedAt } : {}),
          ...(row.createdAt ? { createdAt: row.createdAt } : {}),
          ...(row.updatedAt ? { updatedAt: row.updatedAt } : {}),
          ...(reqInfo
            ? {
                requirement: {
                  id: reqInfo._id.toString(),
                  resourceName: reqInfo.resourceName,
                  category: reqInfo.category,
                  urgency: reqInfo.urgency,
                  unit: reqInfo.unit,
                  requiredQuantity: reqInfo.requiredQuantity,
                  onHandQuantity: reqInfo.onHandQuantity,
                  fulfilledQuantity: reqInfo.fulfilledQuantity,
                  shortageQuantity: reqInfo.shortageQuantity,
                  status: reqInfo.status,
                },
              }
            : {}),
        };
      });

      return buildPaginatedResult(items, total, pagination.page, pagination.limit);
    },

    /**
     * Platform moderation queue for requirement fulfillments.
     * Excludes records submitted by the requesting moderator to honor SoD.
     */
    async listModerationFulfillments(
      actor: AuthenticatedUser,
      pagination: ParsedPagination,
      filters: {
        verificationStatus?: FulfillmentVerificationStatus;
        requirementId?: string;
        ngoProfileId?: string;
      } = {}
    ) {
      const actorObjId = parseId(actor.id, "actor userId");
      const query: Record<string, unknown> = {
        recordedBy: { $ne: actorObjId },
      };
      if (filters.verificationStatus) {
        query.verificationStatus = filters.verificationStatus;
      }
      if (filters.requirementId && isValidObjectIdString(filters.requirementId)) {
        query.requirementId = new Types.ObjectId(filters.requirementId);
      }
      if (filters.ngoProfileId && isValidObjectIdString(filters.ngoProfileId)) {
        query.ngoProfileId = new Types.ObjectId(filters.ngoProfileId);
      }

      const [rows, total] = await Promise.all([
        RequirementFulfillment.find(query)
          .select(
            "requirementId ngoProfileId contributionId resourceTransferId fulfilledQuantity unit fulfillmentDate verificationStatus evidenceUrls notes verificationNotes verifiedBy verifiedAt createdAt updatedAt"
          )
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        RequirementFulfillment.countDocuments(query),
      ]);

      const reqIds = Array.from(new Set(rows.map((r) => r.requirementId.toString())));
      const ngoIds = Array.from(new Set(rows.map((r) => r.ngoProfileId.toString())));

      const [requirements, ngos] = await Promise.all([
        reqIds.length > 0
          ? NGORequirement.find({ _id: { $in: reqIds } })
              .select("resourceName category urgency requiredQuantity onHandQuantity fulfilledQuantity shortageQuantity status")
              .lean()
          : [],
        ngoIds.length > 0
          ? NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName verificationStatus")
              .lean()
          : [],
      ]);

      const reqMap = new Map(requirements.map((r) => [r._id.toString(), r]));
      const ngoMap = new Map(ngos.map((n) => [n._id.toString(), n]));

      const items = rows.map((row) => {
        const reqInfo = reqMap.get(row.requirementId.toString());
        const ngoInfo = ngoMap.get(row.ngoProfileId.toString());
        return {
          id: row._id.toString(),
          requirementId: row.requirementId.toString(),
          ngoProfileId: row.ngoProfileId.toString(),
          ...(row.contributionId
            ? { contributionId: row.contributionId.toString() }
            : {}),
          ...(row.resourceTransferId
            ? { resourceTransferId: row.resourceTransferId.toString() }
            : {}),
          fulfilledQuantity: row.fulfilledQuantity,
          unit: row.unit,
          fulfillmentDate: row.fulfillmentDate,
          verificationStatus: row.verificationStatus,
          evidenceUrls: row.evidenceUrls ?? [],
          ...(row.notes ? { notes: row.notes } : {}),
          ...(row.verificationNotes
            ? { verificationNotes: row.verificationNotes }
            : {}),
          ...(row.verifiedBy ? { verifiedBy: row.verifiedBy.toString() } : {}),
          ...(row.verifiedAt ? { verifiedAt: row.verifiedAt } : {}),
          ...(row.createdAt ? { createdAt: row.createdAt } : {}),
          ...(reqInfo
            ? {
                requirement: {
                  id: reqInfo._id.toString(),
                  resourceName: reqInfo.resourceName,
                  category: reqInfo.category,
                  urgency: reqInfo.urgency,
                  requiredQuantity: reqInfo.requiredQuantity,
                  onHandQuantity: reqInfo.onHandQuantity,
                  fulfilledQuantity: reqInfo.fulfilledQuantity,
                  shortageQuantity: reqInfo.shortageQuantity,
                  status: reqInfo.status,
                },
              }
            : {}),
          ...(ngoInfo
            ? {
                ngo: {
                  id: ngoInfo._id.toString(),
                  organizationName: ngoInfo.organizationName,
                  verificationStatus: ngoInfo.verificationStatus,
                },
              }
            : {}),
        };
      });

      return buildPaginatedResult(items, total, pagination.page, pagination.limit);
    },

    async verifyFulfillment(input: {
      actor: AuthenticatedUser;
      fulfillmentId: string;
      dto: VerifyFulfillmentDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.fulfillmentId, "fulfillmentId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        const fulfillment = await RequirementFulfillment.findById(id)
          .session(session)
          .lean();
        if (!fulfillment) {
          throw ApiError.notFound("Fulfillment record not found");
        }
        if (
          fulfillment.verificationStatus !== "PENDING" &&
          fulfillment.verificationStatus !== "DISPUTED"
        ) {
          throw ApiError.conflict(
            `Fulfillment has already been finalized (${fulfillment.verificationStatus})`,
            ERROR_CODES.CONFLICT
          );
        }
        if (
          fulfillment.verificationStatus === "DISPUTED" &&
          input.dto.decision === "DISPUTED"
        ) {
          throw ApiError.conflict(
            "Fulfillment is already DISPUTED; resolve to VERIFIED or REJECTED",
            ERROR_CODES.CONFLICT
          );
        }

        const sod = evaluateSeparationOfDuties({
          actorUserId: input.actor.id,
          resourceOwnerOrSubmitterId: fulfillment.recordedBy.toString(),
          action: "VERIFY_FULFILLMENT",
        });
        if (!sod.allowed) {
          throw new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "You cannot verify a fulfillment record you submitted",
            ERROR_CODES.SOD_VIOLATION
          );
        }

        const updatedFulfillment =
          await RequirementFulfillment.findOneAndUpdate(
            {
              _id: id,
              verificationStatus: fulfillment.verificationStatus,
            },
            {
              $set: {
                verificationStatus: input.dto.decision,
                verifiedBy: actorObjId,
                verifiedAt: nowFn(),
                ...(input.dto.notes
                  ? { verificationNotes: input.dto.notes }
                  : {}),
              },
            },
            { returnDocument: "after", session }
          ).lean();
        if (!updatedFulfillment) {
          throw ApiError.conflict(
            "Fulfillment changed concurrently",
            ERROR_CODES.CONFLICT
          );
        }

        let updatedRequirement = null;
        if (input.dto.decision === "VERIFIED") {
          const reqDoc = await NGORequirement.findById(
            fulfillment.requirementId
          )
            .session(session)
            .lean();
          if (!reqDoc) {
            throw ApiError.notFound("Target NGO requirement not found");
          }
          if (reqDoc.status === "CANCELLED" || reqDoc.status === "EXPIRED") {
            throw ApiError.conflict(
              `Cannot verify fulfillment against ${reqDoc.status} requirement`,
              ERROR_CODES.CONFLICT
            );
          }

          const nextFulfilled =
            reqDoc.fulfilledQuantity + fulfillment.fulfilledQuantity;
          if (reqDoc.onHandQuantity + nextFulfilled > reqDoc.requiredQuantity) {
            throw ApiError.conflict(
              "Verifying this fulfillment would exceed requiredQuantity",
              ERROR_CODES.CONFLICT
            );
          }

          const computed = computeRequirementState({
            requiredQuantity: reqDoc.requiredQuantity,
            onHandQuantity: reqDoc.onHandQuantity,
            fulfilledQuantity: nextFulfilled,
            currentStatus: reqDoc.status,
          });

          updatedRequirement = await NGORequirement.findOneAndUpdate(
            {
              _id: reqDoc._id,
              fulfilledQuantity: reqDoc.fulfilledQuantity,
              onHandQuantity: reqDoc.onHandQuantity,
            },
            {
              $set: {
                fulfilledQuantity: nextFulfilled,
                shortageQuantity: computed.shortageQuantity,
                status: computed.status,
              },
            },
            { returnDocument: "after", session }
          ).lean();
          if (!updatedRequirement) {
            throw ApiError.conflict(
              "Requirement quantities changed concurrently; retry verification",
              ERROR_CODES.CONFLICT
            );
          }
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: fulfillment.ngoProfileId,
          action: `FULFILLMENT_${input.dto.decision}`,
          entityType: "RequirementFulfillment",
          entityId: id,
          metadata: {
            requirementId: fulfillment.requirementId.toString(),
            previousStatus: fulfillment.verificationStatus,
            fulfilledQuantity: fulfillment.fulfilledQuantity,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return {
          fulfillment: updatedFulfillment,
          requirement: updatedRequirement,
        };
      });

      // Post-commit non-blocking notification outside MongoDB transaction.
      const decisionLabel = input.dto.decision.toLowerCase();
      await notificationService.emitNotificationSafe({
        recipientUserId: tx.value.fulfillment.recordedBy.toString(),
        type: "MODERATION",
        title: `Fulfillment ${decisionLabel}`,
        message: `Your recorded requirement fulfillment (${tx.value.fulfillment.fulfilledQuantity} ${tx.value.fulfillment.unit}) was marked ${input.dto.decision} by moderation.`,
        relatedEntityType: "RequirementFulfillment",
        relatedEntityId: tx.value.fulfillment._id.toString(),
      });

      const f = tx.value.fulfillment;
      const req = tx.value.requirement;
      return {
        fulfillment: {
          id: f._id.toString(),
          requirementId: f.requirementId.toString(),
          ngoProfileId: f.ngoProfileId.toString(),
          ...(f.contributionId ? { contributionId: f.contributionId.toString() } : {}),
          ...(f.resourceTransferId ? { resourceTransferId: f.resourceTransferId.toString() } : {}),
          fulfilledQuantity: f.fulfilledQuantity,
          unit: f.unit,
          fulfillmentDate: f.fulfillmentDate,
          verificationStatus: f.verificationStatus,
          evidenceUrls: f.evidenceUrls ?? [],
          ...(f.notes ? { notes: f.notes } : {}),
          ...(f.verificationNotes ? { verificationNotes: f.verificationNotes } : {}),
          ...(f.verifiedAt ? { verifiedAt: f.verifiedAt } : {}),
          createdAt: f.createdAt,
          updatedAt: f.updatedAt,
        },
        requirement: req
          ? {
              id: req._id.toString(),
              fulfilledQuantity: req.fulfilledQuantity,
              shortageQuantity: req.shortageQuantity,
              status: req.status,
            }
          : null,
      };
    },
  };
}

export type ResourceService = ReturnType<typeof createResourceService>;
