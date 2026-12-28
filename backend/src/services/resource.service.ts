import mongoose, { Types, type ClientSession } from "mongoose";
import type {
  FulfillmentVerificationStatus,
  RequirementStatus,
  ResourceCategory,
  ResourceListingStatus,
  ResourceRequestApprovalStatus,
  ResourceTransferStatus,
  UrgencyLevel,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { Campaign } from "../models/Campaign";
import { Contribution } from "../models/Contribution";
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

export interface ResourceServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
  notificationService?: Pick<NotificationService, "emitNotificationSafe">;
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
      };
      if (filters.category) query.category = filters.category;
      if (filters.urgency) query.urgency = filters.urgency;
      if (filters.city) {
        query["location.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }

      const [rows, total] = await Promise.all([
        NGORequirement.find(query)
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

        return updated;
      });

      return tx.value;
    },

    // --- ResourceListing ---

    async listPublicResourceListings(
      pagination: ParsedPagination,
      filters: { category?: ResourceCategory; city?: string } = {}
    ) {
      const query: Record<string, unknown> = {
        status: { $in: ["AVAILABLE", "PARTIALLY_ALLOCATED"] },
        availableQuantity: { $gt: 0 },
      };
      if (filters.category) query.category = filters.category;
      if (filters.city) {
        query["location.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }

      const [rows, total] = await Promise.all([
        ResourceListing.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ResourceListing.countDocuments(query),
      ]);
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
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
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
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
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
          await ResourceListing.updateOne(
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
                      { $eq: ["$allocatedQuantity", 0] },
                      "AVAILABLE",
                      "PARTIALLY_ALLOCATED",
                    ],
                  },
                },
              },
            ],
            { session, updatePipeline: true }
          );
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

      return tx.value;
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

      return tx.value;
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

      const requirement = await NGORequirement.findOne(
        withTenantFilter(input.scope, { _id: reqObjId })
      ).lean();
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

      if (input.dto.contributionId) {
        const contribObjId = parseId(input.dto.contributionId, "contributionId");
        const contrib = await Contribution.findOne(
          withTenantFilter(input.scope, { _id: contribObjId })
        ).lean();
        if (!contrib) {
          throw ApiError.notFound("Contribution not found for this NGO");
        }
        if (!contrib.requirementId.equals(reqObjId)) {
          throw ApiError.badRequest(
            "Contribution is linked to a different requirement",
            ERROR_CODES.VALIDATION_ERROR
          );
        }
        if (contrib.status !== "DELIVERED" && contrib.status !== "VERIFIED") {
          throw ApiError.conflict(
            "Contribution must be DELIVERED or VERIFIED before recording fulfillment",
            ERROR_CODES.CONFLICT
          );
        }
        if (normalizeUnit(contrib.unit) !== normalizedUnit) {
          throw ApiError.badRequest(
            "Contribution unit does not match requirement unit",
            ERROR_CODES.VALIDATION_ERROR
          );
        }
        if (input.dto.fulfilledQuantity > contrib.quantity) {
          throw ApiError.badRequest(
            "Fulfillment quantity cannot exceed contribution quantity",
            ERROR_CODES.VALIDATION_ERROR
          );
        }
      }

      if (input.dto.resourceTransferId) {
        const transferObjId = parseId(
          input.dto.resourceTransferId,
          "resourceTransferId"
        );
        const transfer = await ResourceTransfer.findOne({
          _id: transferObjId,
          receivingNgoProfileId: input.scope.ngoProfileId,
        }).lean();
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

      try {
        const created = await RequirementFulfillment.create({
          requirementId: reqObjId,
          ngoProfileId: input.scope.ngoProfileId,
          ...(input.dto.contributionId
            ? { contributionId: new Types.ObjectId(input.dto.contributionId) }
            : {}),
          ...(input.dto.resourceTransferId
            ? {
                resourceTransferId: new Types.ObjectId(
                  input.dto.resourceTransferId
                ),
              }
            : {}),
          fulfilledQuantity: input.dto.fulfilledQuantity,
          unit: normalizedUnit,
          fulfillmentDate: nowFn(),
          verificationStatus: "PENDING",
          evidenceUrls: input.dto.evidenceUrls,
          recordedBy: actorObjId,
          ...(input.dto.notes ? { notes: input.dto.notes } : {}),
        });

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
        });

        return created.toObject();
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
            "requirementId ngoProfileId contributionId resourceTransferId fulfilledQuantity unit fulfillmentDate verificationStatus evidenceUrls notes verifiedBy verifiedAt createdAt updatedAt"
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
        if (fulfillment.verificationStatus !== "PENDING") {
          throw ApiError.conflict(
            `Fulfillment has already been finalized (${fulfillment.verificationStatus})`,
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
            { _id: id, verificationStatus: "PENDING" },
            {
              $set: {
                verificationStatus: input.dto.decision,
                verifiedBy: actorObjId,
                verifiedAt: nowFn(),
                ...(input.dto.notes ? { notes: input.dto.notes } : {}),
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

      return tx.value;
    },
  };
}

export type ResourceService = ReturnType<typeof createResourceService>;
