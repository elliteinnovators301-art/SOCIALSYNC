import mongoose, { Types, type ClientSession } from "mongoose";
import {
  SLOT_CONSUMING_REGISTRATION_STATUSES,
  type OpportunityStatus,
  type RegistrationStatus,
  type VolunteerRegistrationMode,
} from "../constants/enums";
import { ERROR_CODES } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { Attendance, type IAttendance } from "../models/Attendance";
import { Campaign } from "../models/Campaign";
import { NGOMembership } from "../models/NGOMembership";
import { NGOProfile } from "../models/NGOProfile";
import { VolunteerOpportunity } from "../models/VolunteerOpportunity";
import { VolunteerProfile } from "../models/VolunteerProfile";
import { VolunteerRegistration } from "../models/VolunteerRegistration";
import { VolunteerShift } from "../models/VolunteerShift";
import { User } from "../models/User";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import {
  buildPaginatedResult,
  type PaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import { isValidObjectIdString, withTenantFilter } from "../utils/tenantQuery";
import { runInTransaction } from "../utils/transaction";
import { recordAuditLog } from "./audit.service";
import {
  defaultNotificationService,
  type NotificationService,
} from "./notification.service";
import type {
  CreateOpportunityDto,
  CreateShiftDto,
  RecordAttendanceDto,
  UpdateOpportunityDto,
  UpdateRegistrationStatusDto,
  UpsertVolunteerProfileDto,
} from "../validators/volunteer.validators";

const SLOT_CONSUMING_SET = new Set<string>(SLOT_CONSUMING_REGISTRATION_STATUSES);

const TERMINAL_REGISTRATION_STATUSES = new Set<RegistrationStatus>([
  "WITHDRAWN",
  "REJECTED",
  "CANCELLED",
  "COMPLETED",
  "NO_SHOW",
]);

function parseId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isSlotConsuming(status: RegistrationStatus): boolean {
  return SLOT_CONSUMING_SET.has(status);
}

const VOLUNTEER_STAFF_ROLES = [
  "NGO_OWNER",
  "NGO_ADMIN",
  "COORDINATOR",
] as const;

function safeLabel(value: string | undefined, fallback: string): string {
  const trimmed = (value ?? "").trim();
  return (trimmed || fallback).slice(0, 80);
}

async function resolveShiftLabel(shiftId: Types.ObjectId): Promise<string> {
  try {
    const shift = await VolunteerShift.findById(shiftId)
      .select("title")
      .lean();
    return safeLabel(shift?.title, "volunteer shift");
  } catch {
    return "volunteer shift";
  }
}

async function notifyEligibleNgoStaff(input: {
  notificationService: Pick<NotificationService, "emitBulkNotificationsSafe">;
  ngoProfileId: Types.ObjectId;
  title: string;
  message: string;
  relatedEntityId: Types.ObjectId;
  excludeUserId?: string;
}): Promise<void> {
  try {
    const staff = await NGOMembership.find({
      ngoProfileId: input.ngoProfileId,
      role: { $in: VOLUNTEER_STAFF_ROLES },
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
        type: "VOLUNTEER_SHIFT" as const,
        title: input.title,
        message: input.message,
        relatedEntityType: "VolunteerRegistration",
        relatedEntityId: input.relatedEntityId.toString(),
      }))
    );
  } catch (err) {
    logger.warn(
      {
        ngoProfileId: input.ngoProfileId.toHexString(),
        errName: err instanceof Error ? err.name : "NotificationLookupError",
      },
      "Post-commit volunteer staff notification lookup failed"
    );
  }
}

export interface VolunteerServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
  notificationService?: Pick<
    NotificationService,
    "emitNotificationSafe" | "emitBulkNotificationsSafe"
  >;
}

export function createVolunteerService(deps: VolunteerServiceDeps = {}) {
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());
  const nowFn = deps.now ?? (() => new Date());
  const notificationService =
    deps.notificationService ?? defaultNotificationService;

  return {
    async upsertMyProfile(
      actor: AuthenticatedUser,
      dto: UpsertVolunteerProfileDto
    ) {
      const userObjId = parseId(actor.id, "actor userId");
      const isProfileComplete =
        dto.skills.length > 0 && Boolean(dto.preferredLocation.city);

      const existingProfile = await VolunteerProfile.findOne({ userId: userObjId })
        .select("_id")
        .lean();
      let initialHours = 0;
      if (!existingProfile) {
        const agg = await Attendance.aggregate<{ total: number }>([
          {
            $match: {
              volunteerUserId: userObjId,
              status: { $in: ["PRESENT", "LATE"] },
            },
          },
          { $group: { _id: null, total: { $sum: "$hoursLogged" } } },
        ]);
        initialHours = agg[0]?.total ?? 0;
      }

      const profile = await VolunteerProfile.findOneAndUpdate(
        { userId: userObjId },
        {
          $set: {
            skills: dto.skills,
            interests: dto.interests,
            availability: dto.availability,
            preferredLocation: dto.preferredLocation,
            experienceYears: dto.experienceYears,
            ...(dto.experienceSummary !== undefined
              ? { experienceSummary: dto.experienceSummary }
              : {}),
            isPublicDirectoryVisible: dto.isPublicDirectoryVisible,
            isProfileComplete,
          },
          $setOnInsert: {
            userId: userObjId,
            totalVerifiedHours: initialHours,
          },
        },
        { upsert: true, returnDocument: "after", runValidators: true }
      ).lean();

      return profile;
    },

    async getMyProfile(actor: AuthenticatedUser) {
      const userObjId = parseId(actor.id, "actor userId");
      const profile = await VolunteerProfile.findOne({
        userId: userObjId,
      }).lean();
      if (!profile) {
        throw ApiError.notFound("Volunteer profile not found");
      }
      return profile;
    },

    async listPublicOpportunities(
      pagination: ParsedPagination,
      filters: { city?: string; skill?: string } = {}
    ): Promise<PaginatedResult<Record<string, unknown>>> {
      const query: Record<string, unknown> = { status: "OPEN" };
      if (filters.city) {
        query["location.city"] = new RegExp(`^${escapeRegex(filters.city)}$`, "i");
      }
      if (filters.skill) {
        query.requiredSkills = filters.skill.trim().toLowerCase();
      }

      const [result] = await VolunteerOpportunity.aggregate<{
        rows: Record<string, unknown>[];
        meta: Array<{ total: number }>;
      }>([
        { $match: query },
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
              { $project: { _id: 1, organizationName: 1, verificationStatus: 1 } },
            ],
            as: "_ownerNgo",
          },
        },
        { $unwind: "$_ownerNgo" },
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

      const rows = result?.rows ?? [];
      const total = Number(result?.meta?.[0]?.total ?? 0);

      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async getPublicOpportunityById(opportunityId: string) {
      const oppObjId = parseId(opportunityId, "opportunityId");
      const opportunity = await VolunteerOpportunity.findOne({
        _id: oppObjId,
        status: "OPEN",
      }).lean();
      if (!opportunity) {
        throw ApiError.notFound("Open volunteer opportunity not found");
      }
      const ownerNgo = await NGOProfile.findOne({
        _id: opportunity.ngoProfileId,
        isDeleted: false,
        verificationStatus: "VERIFIED",
      })
        .select("_id")
        .lean();
      if (!ownerNgo) {
        throw ApiError.notFound("Open volunteer opportunity not found");
      }

      const shifts = await VolunteerShift.find({
        opportunityId: oppObjId,
        ngoProfileId: opportunity.ngoProfileId,
        status: "SCHEDULED",
      })
        .sort({ startTime: 1 })
        .lean();

      return { opportunity, shifts };
    },

    async listPublicOpportunityShifts(opportunityId: string) {
      const oppObjId = parseId(opportunityId, "opportunityId");
      const opportunity = await VolunteerOpportunity.findOne({
        _id: oppObjId,
        status: "OPEN",
      })
        .select("_id ngoProfileId")
        .lean();
      if (!opportunity) {
        throw ApiError.notFound("Open volunteer opportunity not found");
      }
      const ownerNgo = await NGOProfile.findOne({
        _id: opportunity.ngoProfileId,
        isDeleted: false,
        verificationStatus: "VERIFIED",
      })
        .select("_id")
        .lean();
      if (!ownerNgo) {
        throw ApiError.notFound("Open volunteer opportunity not found");
      }

      const shifts = await VolunteerShift.find({
        opportunityId: oppObjId,
        ngoProfileId: opportunity.ngoProfileId,
        status: "SCHEDULED",
      })
        .sort({ startTime: 1 })
        .lean();

      return { items: shifts };
    },

    async listTenantOpportunityShifts(scope: TenantScope, opportunityId: string) {
      const oppObjId = parseId(opportunityId, "opportunityId");
      const opportunity = await VolunteerOpportunity.findOne(
        withTenantFilter(scope, { _id: oppObjId })
      )
        .select("_id")
        .lean();
      if (!opportunity) {
        throw ApiError.notFound("Volunteer opportunity not found for this NGO");
      }

      const shifts = await VolunteerShift.find(
        withTenantFilter(scope, { opportunityId: oppObjId })
      )
        .sort({ startTime: 1 })
        .lean();

      return { items: shifts };
    },

    async createOpportunity(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateOpportunityDto;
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

      const created = await VolunteerOpportunity.create({
        ngoProfileId: input.scope.ngoProfileId,
        ...(campaignObjId ? { campaignId: campaignObjId } : {}),
        title: input.dto.title,
        description: input.dto.description,
        requiredSkills: input.dto.requiredSkills,
        location: input.dto.location,
        requiredVolunteers: input.dto.requiredVolunteers,
        status: input.dto.status,
        registrationMode: input.dto.registrationMode,
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "VOLUNTEER_OPPORTUNITY_CREATED",
        entityType: "VolunteerOpportunity",
        entityId: created._id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return created.toObject();
    },

    async listTenantOpportunities(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: OpportunityStatus } = {}
    ) {
      const filter: Record<string, unknown> = {};
      if (filters.status) filter.status = filters.status;
      const scoped = withTenantFilter(scope, filter);

      const [rows, total] = await Promise.all([
        VolunteerOpportunity.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        VolunteerOpportunity.countDocuments(scoped),
      ]);

      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async updateOpportunity(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      opportunityId: string;
      dto: UpdateOpportunityDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.opportunityId, "opportunityId");
      const updateSet: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.dto)) {
        if (v !== undefined) updateSet[k] = v;
      }

      const updated = await VolunteerOpportunity.findOneAndUpdate(
        withTenantFilter(input.scope, { _id: id }),
        { $set: updateSet },
        { returnDocument: "after", runValidators: true }
      ).lean();

      if (!updated) {
        throw ApiError.notFound("Volunteer opportunity not found");
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "VOLUNTEER_OPPORTUNITY_UPDATED",
        entityType: "VolunteerOpportunity",
        entityId: id,
        metadata: { updatedFields: Object.keys(updateSet) },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return updated;
    },

    async createShift(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      opportunityId: string;
      dto: CreateShiftDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const oppObjId = parseId(input.opportunityId, "opportunityId");
      const opp = await VolunteerOpportunity.findOne(
        withTenantFilter(input.scope, { _id: oppObjId })
      )
        .select("_id")
        .lean();
      if (!opp) {
        throw ApiError.notFound("Volunteer opportunity not found");
      }

      const created = await VolunteerShift.create({
        opportunityId: oppObjId,
        ngoProfileId: input.scope.ngoProfileId,
        title: input.dto.title,
        startTime: input.dto.startTime,
        endTime: input.dto.endTime,
        location: input.dto.location,
        maxCapacity: input.dto.maxCapacity,
        confirmedCount: 0,
        status: "SCHEDULED",
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "VOLUNTEER_SHIFT_CREATED",
        entityType: "VolunteerShift",
        entityId: created._id,
        metadata: {
          opportunityId: oppObjId.toHexString(),
          maxCapacity: input.dto.maxCapacity,
        },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return created.toObject();
    },

    /**
     * Atomically registers a volunteer for a shift inside a MongoDB transaction.
     * Prevents over-capacity races using `{ $expr: { $lt: ["$confirmedCount", "$maxCapacity"] } }`.
     */
    async registerForShift(input: {
      actor: AuthenticatedUser;
      opportunityId: string;
      shiftId: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const userObjId = parseId(input.actor.id, "actor userId");
      const oppObjId = parseId(input.opportunityId, "opportunityId");
      const shiftObjId = parseId(input.shiftId, "shiftId");

      try {
        const tx = await runInTransaction(startSession, async (session) => {
          const opp = await VolunteerOpportunity.findOne({
            _id: oppObjId,
            status: "OPEN",
          })
            .select("ngoProfileId registrationMode title")
            .session(session)
            .lean();
          if (!opp) {
            throw ApiError.notFound("Open volunteer opportunity not found");
          }

          const ngo = await NGOProfile.findOne({
            _id: opp.ngoProfileId,
            isDeleted: false,
          })
            .select("_id verificationStatus")
            .session(session)
            .lean();
          if (!ngo) {
            throw ApiError.notFound("Open volunteer opportunity not found");
          }
          if (ngo.verificationStatus !== "VERIFIED") {
            throw ApiError.forbidden(
              "Only verified NGOs can accept volunteer registrations",
              ERROR_CODES.NGO_NOT_VERIFIED
            );
          }

          const shift = await VolunteerShift.findOne({
            _id: shiftObjId,
            opportunityId: oppObjId,
            ngoProfileId: opp.ngoProfileId,
            status: "SCHEDULED",
          })
            .select("_id title maxCapacity confirmedCount")
            .session(session)
            .lean();
          if (!shift) {
            throw ApiError.notFound("Scheduled shift not found");
          }

          // Server-controlled registration status derived strictly from the NGO's opportunity setting.
          const registrationMode: VolunteerRegistrationMode =
            opp.registrationMode ?? "INSTANT_CONFIRMATION";
          const derivedStatus: RegistrationStatus =
            registrationMode === "NGO_APPROVAL_REQUIRED"
              ? "PENDING"
              : "APPROVED";

          if (derivedStatus === "APPROVED") {
            const seatRes = await VolunteerShift.updateOne(
              {
                _id: shiftObjId,
                status: "SCHEDULED",
                $expr: { $lt: ["$confirmedCount", "$maxCapacity"] },
              },
              { $inc: { confirmedCount: 1 } },
              { session }
            );
            if (seatRes.matchedCount !== 1) {
              throw ApiError.conflict(
                "This volunteer shift is already at full capacity",
                ERROR_CODES.CONFLICT
              );
            }
          }

          const now = nowFn();
          const [created] = await VolunteerRegistration.create(
            [
              {
                volunteerUserId: userObjId,
                opportunityId: oppObjId,
                shiftId: shiftObjId,
                ngoProfileId: opp.ngoProfileId,
                applicationDate: now,
                status: derivedStatus,
                ...(derivedStatus === "APPROVED" ? { approvedAt: now } : {}),
              },
            ],
            { session }
          );

          await recordAuditLog({
            actor: input.actor,
            ngoProfileId: opp.ngoProfileId,
            action: "VOLUNTEER_REGISTERED",
            entityType: "VolunteerRegistration",
            entityId: created._id,
            metadata: {
              shiftId: shiftObjId.toHexString(),
              registrationMode,
              status: derivedStatus,
            },
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            session,
          });

          return {
            registration: created.toObject(),
            derivedStatus,
            ngoProfileId: opp.ngoProfileId,
            opportunityTitle: safeLabel(opp.title, "volunteer opportunity"),
            shiftTitle: safeLabel(shift.title, "volunteer shift"),
          };
        });

        // Post-commit non-blocking notifications (never inside tx or on duplicate/error).
        const { registration, derivedStatus, ngoProfileId, opportunityTitle, shiftTitle } =
          tx.value;
        if (derivedStatus === "APPROVED") {
          await notificationService.emitNotificationSafe({
            recipientUserId: input.actor.id,
            type: "VOLUNTEER_SHIFT",
            title: "Shift registration confirmed",
            message: `Your registration for "${shiftTitle}" (${opportunityTitle}) has been confirmed.`,
            relatedEntityType: "VolunteerRegistration",
            relatedEntityId: registration._id.toString(),
          });
        } else {
          await notificationService.emitNotificationSafe({
            recipientUserId: input.actor.id,
            type: "VOLUNTEER_SHIFT",
            title: "Shift application submitted",
            message: `Your application for "${shiftTitle}" (${opportunityTitle}) is pending NGO approval.`,
            relatedEntityType: "VolunteerRegistration",
            relatedEntityId: registration._id.toString(),
          });
          await notifyEligibleNgoStaff({
            notificationService,
            ngoProfileId,
            title: "New volunteer application",
            message: `A volunteer application for "${shiftTitle}" (${opportunityTitle}) is awaiting review.`,
            relatedEntityId: registration._id,
            excludeUserId: input.actor.id,
          });
        }

        return registration;
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw ApiError.conflict(
            "You already have an active registration for this shift",
            ERROR_CODES.DUPLICATE_KEY
          );
        }
        throw err;
      }
    },

    async listMyRegistrations(
      actor: AuthenticatedUser,
      pagination: ParsedPagination
    ) {
      const userObjId = parseId(actor.id, "actor userId");
      const query = { volunteerUserId: userObjId };
      const [rows, total] = await Promise.all([
        VolunteerRegistration.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        VolunteerRegistration.countDocuments(query),
      ]);

      const oppIds = Array.from(
        new Set(rows.map((r) => r.opportunityId.toString()))
      );
      const shiftIds = Array.from(
        new Set(rows.map((r) => r.shiftId.toString()))
      );

      const [opps, shifts] = await Promise.all([
        oppIds.length > 0
          ? VolunteerOpportunity.find({ _id: { $in: oppIds } })
              .select("title")
              .lean()
          : [],
        shiftIds.length > 0
          ? VolunteerShift.find({ _id: { $in: shiftIds } })
              .select("title")
              .lean()
          : [],
      ]);

      const oppMap = new Map(opps.map((o) => [o._id.toString(), o.title]));
      const shiftMap = new Map(shifts.map((s) => [s._id.toString(), s.title]));

      const enriched = rows.map((r) => {
        const oppTitle = oppMap.get(r.opportunityId.toString());
        const shiftTitle = shiftMap.get(r.shiftId.toString());
        return {
          ...r,
          ...(oppTitle ? { opportunityTitle: oppTitle } : {}),
          ...(shiftTitle ? { shiftTitle } : {}),
        };
      });

      return buildPaginatedResult(enriched, total, pagination.page, pagination.limit);
    },

    async listMyAttendance(
      actor: AuthenticatedUser,
      pagination: ParsedPagination
    ) {
      const userObjId = parseId(actor.id, "actor userId");
      const query = { volunteerUserId: userObjId };
      const [rows, total] = await Promise.all([
        Attendance.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Attendance.countDocuments(query),
      ]);

      const shiftIds = Array.from(
        new Set(rows.map((r) => r.shiftId.toString()))
      );
      const shifts =
        shiftIds.length > 0
          ? await VolunteerShift.find({ _id: { $in: shiftIds } })
              .select("title opportunityId")
              .lean()
          : [];
      const oppIds = Array.from(
        new Set(shifts.map((s) => s.opportunityId.toString()))
      );
      const opps =
        oppIds.length > 0
          ? await VolunteerOpportunity.find({ _id: { $in: oppIds } })
              .select("title")
              .lean()
          : [];

      const shiftMap = new Map(
        shifts.map((s) => [
          s._id.toString(),
          { title: s.title, opportunityId: s.opportunityId.toString() },
        ])
      );
      const oppMap = new Map(opps.map((o) => [o._id.toString(), o.title]));

      const enriched = rows.map((r) => {
        const shift = shiftMap.get(r.shiftId.toString());
        const oppTitle = shift ? oppMap.get(shift.opportunityId) : undefined;
        return {
          ...r,
          ...(shift?.title ? { shiftTitle: shift.title } : {}),
          ...(oppTitle ? { opportunityTitle: oppTitle } : {}),
        };
      });

      return buildPaginatedResult(enriched, total, pagination.page, pagination.limit);
    },

    /**
     * Withdraws the authenticated volunteer's own registration.
     * Releases a shift slot ONLY if the prior status consumed a slot.
     */
    async withdrawMyRegistration(input: {
      actor: AuthenticatedUser;
      registrationId: string;
      reason?: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const userObjId = parseId(input.actor.id, "actor userId");
      const regObjId = parseId(input.registrationId, "registrationId");

      const tx = await runInTransaction(startSession, async (session) => {
        const reg = await VolunteerRegistration.findOne({
          _id: regObjId,
          volunteerUserId: userObjId,
        })
          .session(session)
          .lean();
        if (!reg) {
          throw ApiError.notFound("Registration not found");
        }
        if (reg.status !== "PENDING" && reg.status !== "APPROVED") {
          throw ApiError.conflict(
            `Cannot withdraw registration with status ${reg.status}`,
            ERROR_CODES.CONFLICT
          );
        }

        const now = nowFn();
        const updated = await VolunteerRegistration.findOneAndUpdate(
          { _id: regObjId, volunteerUserId: userObjId, status: reg.status },
          {
            $set: {
              status: "WITHDRAWN",
              cancelledAt: now,
              ...(input.reason ? { cancelReason: input.reason } : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();

        if (!updated) {
          throw ApiError.conflict(
            "Registration changed concurrently; please retry",
            ERROR_CODES.CONFLICT
          );
        }

        if (isSlotConsuming(reg.status)) {
          await VolunteerShift.updateOne(
            { _id: reg.shiftId, confirmedCount: { $gte: 1 } },
            { $inc: { confirmedCount: -1 } },
            { session }
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: reg.ngoProfileId,
          action: "VOLUNTEER_REGISTRATION_WITHDRAWN",
          entityType: "VolunteerRegistration",
          entityId: regObjId,
          metadata: { previousStatus: reg.status },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return { updated, previousStatus: reg.status };
      });

      // Post-commit non-blocking notification to eligible active NGO staff (zero PII).
      const shiftTitle = await resolveShiftLabel(tx.value.updated.shiftId);
      await notifyEligibleNgoStaff({
        notificationService,
        ngoProfileId: tx.value.updated.ngoProfileId,
        title: "Volunteer withdrew from shift",
        message: `A volunteer withdrew from "${shiftTitle}" (previous status: ${tx.value.previousStatus}).`,
        relatedEntityId: tx.value.updated._id,
        excludeUserId: input.actor.id,
      });

      return tx.value.updated;
    },

    async listTenantRegistrations(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: RegistrationStatus; shiftId?: string } = {}
    ) {
      const filter: Record<string, unknown> = {};
      if (filters.status) filter.status = filters.status;
      if (filters.shiftId && isValidObjectIdString(filters.shiftId)) {
        filter.shiftId = new Types.ObjectId(filters.shiftId);
      }
      const scoped = withTenantFilter(scope, filter);

      const [rows, total] = await Promise.all([
        VolunteerRegistration.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        VolunteerRegistration.countDocuments(scoped),
      ]);

      const userIds = Array.from(
        new Set(rows.map((r) => r.volunteerUserId.toString()))
      );
      const oppIds = Array.from(
        new Set(rows.map((r) => r.opportunityId.toString()))
      );
      const shiftIds = Array.from(
        new Set(rows.map((r) => r.shiftId.toString()))
      );

      const [users, opps, shifts] = await Promise.all([
        userIds.length > 0
          ? User.find({ _id: { $in: userIds }, isDeleted: false })
              .select("fullName")
              .lean()
          : [],
        oppIds.length > 0
          ? VolunteerOpportunity.find(
              withTenantFilter(scope, { _id: { $in: oppIds } })
            )
              .select("title")
              .lean()
          : [],
        shiftIds.length > 0
          ? VolunteerShift.find(
              withTenantFilter(scope, { _id: { $in: shiftIds } })
            )
              .select("title")
              .lean()
          : [],
      ]);

      const userMap = new Map(users.map((u) => [u._id.toString(), u.fullName]));
      const oppMap = new Map(opps.map((o) => [o._id.toString(), o.title]));
      const shiftMap = new Map(shifts.map((s) => [s._id.toString(), s.title]));

      const enriched = rows.map((r) => {
        const volunteerName = userMap.get(r.volunteerUserId.toString());
        const opportunityTitle = oppMap.get(r.opportunityId.toString());
        const shiftTitle = shiftMap.get(r.shiftId.toString());
        return {
          ...r,
          ...(volunteerName ? { volunteerName } : {}),
          ...(opportunityTitle ? { opportunityTitle } : {}),
          ...(shiftTitle ? { shiftTitle } : {}),
        };
      });

      return buildPaginatedResult(enriched, total, pagination.page, pagination.limit);
    },

    /**
     * Tenant-scoped registration status transition with exact slot accounting.
     */
    async updateRegistrationStatus(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      registrationId: string;
      dto: UpdateRegistrationStatusDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const regObjId = parseId(input.registrationId, "registrationId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        const reg = await VolunteerRegistration.findOne(
          withTenantFilter(input.scope, { _id: regObjId })
        )
          .session(session)
          .lean();
        if (!reg) {
          throw ApiError.notFound("Registration not found");
        }
        if (reg.status === input.dto.status) {
          return { updated: reg, changed: false };
        }
        if (TERMINAL_REGISTRATION_STATUSES.has(reg.status)) {
          throw ApiError.conflict(
            `Cannot transition registration from terminal status ${reg.status}`,
            ERROR_CODES.CONFLICT
          );
        }

        const ALLOWED_REG_TRANSITIONS: Record<string, readonly string[]> = {
          PENDING: ["APPROVED", "REJECTED", "CANCELLED"],
          APPROVED: ["COMPLETED", "NO_SHOW", "CANCELLED"],
        };
        const allowedNext = ALLOWED_REG_TRANSITIONS[reg.status] ?? [];
        if (!allowedNext.includes(input.dto.status)) {
          throw ApiError.conflict(
            `Invalid registration status transition from ${reg.status} to ${input.dto.status}`,
            ERROR_CODES.CONFLICT
          );
        }

        const wasConsuming = isSlotConsuming(reg.status);
        const willConsume = isSlotConsuming(input.dto.status);
        const now = nowFn();

        if (!wasConsuming && willConsume) {
          const seatRes = await VolunteerShift.updateOne(
            {
              _id: reg.shiftId,
              ngoProfileId: input.scope.ngoProfileId,
              status: "SCHEDULED",
              $expr: { $lt: ["$confirmedCount", "$maxCapacity"] },
            },
            { $inc: { confirmedCount: 1 } },
            { session }
          );
          if (seatRes.matchedCount !== 1) {
            throw ApiError.conflict(
              "Cannot approve registration: shift is unavailable or at full capacity",
              ERROR_CODES.CONFLICT
            );
          }
        } else if (wasConsuming && !willConsume) {
          const decRes = await VolunteerShift.updateOne(
            {
              _id: reg.shiftId,
              ngoProfileId: input.scope.ngoProfileId,
              confirmedCount: { $gte: 1 },
            },
            { $inc: { confirmedCount: -1 } },
            { session }
          );
          if (decRes.matchedCount !== 1) {
            throw ApiError.conflict(
              "Shift capacity inconsistency prevented status update",
              ERROR_CODES.CONFLICT
            );
          }
        }

        const updated = await VolunteerRegistration.findOneAndUpdate(
          withTenantFilter(input.scope, { _id: regObjId, status: reg.status }),
          {
            $set: {
              status: input.dto.status,
              ...(input.dto.status === "APPROVED"
                ? { approvedBy: actorObjId, approvedAt: now }
                : {}),
              ...(input.dto.status === "CANCELLED" ||
              input.dto.status === "REJECTED"
                ? {
                    cancelledAt: now,
                    ...(input.dto.reason ? { cancelReason: input.dto.reason } : {}),
                  }
                : {}),
            },
          },
          { returnDocument: "after", session }
        ).lean();

        if (!updated) {
          throw ApiError.conflict(
            "Registration state changed concurrently; please retry",
            ERROR_CODES.CONFLICT
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: `VOLUNTEER_REGISTRATION_${input.dto.status}`,
          entityType: "VolunteerRegistration",
          entityId: regObjId,
          metadata: { previousStatus: reg.status, newStatus: input.dto.status },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return { updated, changed: true };
      });

      // Post-commit non-blocking notification only on actual status transitions (no no-op spam).
      if (tx.value.changed) {
        const { updated } = tx.value;
        const shiftTitle = await resolveShiftLabel(updated.shiftId);
        let title = `Shift registration ${updated.status.toLowerCase()}`;
        let message = `Your registration for "${shiftTitle}" was updated to ${updated.status}.`;
        if (updated.status === "APPROVED") {
          title = "Shift registration approved";
          message = `Your registration for "${shiftTitle}" has been approved.`;
        } else if (updated.status === "REJECTED") {
          title = "Shift registration rejected";
          message = `Your registration for "${shiftTitle}" was rejected by the NGO.`;
        } else if (updated.status === "CANCELLED") {
          title = "Shift registration cancelled";
          message = `Your registration for "${shiftTitle}" was cancelled by the NGO.`;
        } else if (updated.status === "COMPLETED") {
          title = "Shift completed";
          message = `Your registration for "${shiftTitle}" has been marked completed.`;
        } else if (updated.status === "NO_SHOW") {
          title = "Shift marked as no-show";
          message = `Your registration for "${shiftTitle}" was marked as a no-show.`;
        }

        await notificationService.emitNotificationSafe({
          recipientUserId: updated.volunteerUserId.toString(),
          type: "VOLUNTEER_SHIFT",
          title,
          message,
          relatedEntityType: "VolunteerRegistration",
          relatedEntityId: updated._id.toString(),
        });
      }

      return tx.value.updated;
    },

    /**
     * Records verified volunteer attendance.
     * STRICT INVARIANT: NEVER alters `VolunteerShift.confirmedCount`!
     */
    async recordAttendance(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      registrationId: string;
      dto: RecordAttendanceDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const regObjId = parseId(input.registrationId, "registrationId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      try {
        const tx = await runInTransaction(startSession, async (session) => {
          const reg = await VolunteerRegistration.findOne(
            withTenantFilter(input.scope, { _id: regObjId })
          )
            .session(session)
            .lean();
          if (!reg) {
            throw ApiError.notFound("Registration not found");
          }

          if (reg.status !== "APPROVED" && reg.status !== "COMPLETED") {
            throw ApiError.conflict(
              "Attendance can only be recorded for approved or completed registrations",
              ERROR_CODES.CONFLICT
            );
          }

          // Shared-document write lock on VolunteerRegistration prevents write-skew
          // against concurrent withdrawMyRegistration or updateRegistrationStatus(CANCELLED/NO_SHOW).
          const now = nowFn();
          const prevUpdatedAtMs =
            reg.updatedAt instanceof Date ? reg.updatedAt.getTime() : 0;
          const nextTouch = new Date(Math.max(now.getTime(), prevUpdatedAtMs + 1));
          const lockedReg = await VolunteerRegistration.findOneAndUpdate(
            withTenantFilter(input.scope, {
              _id: regObjId,
              status: { $in: ["APPROVED", "COMPLETED"] },
            }),
            { $set: { updatedAt: nextTouch } },
            { returnDocument: "after", session, timestamps: false }
          ).lean();
          if (!lockedReg) {
            throw ApiError.conflict(
              "Registration is no longer eligible for attendance recording",
              ERROR_CODES.CONFLICT
            );
          }

          const [created] = await Attendance.create(
            [
              {
                registrationId: regObjId,
                shiftId: reg.shiftId,
                volunteerUserId: reg.volunteerUserId,
                ngoProfileId: input.scope.ngoProfileId,
                ...(input.dto.checkInTime
                  ? { checkInTime: input.dto.checkInTime }
                  : {}),
                ...(input.dto.checkOutTime
                  ? { checkOutTime: input.dto.checkOutTime }
                  : {}),
                hoursLogged: input.dto.hoursLogged,
                status: input.dto.status,
                verifiedBy: actorObjId,
                verifiedAt: now,
                ...(input.dto.notes ? { notes: input.dto.notes } : {}),
              },
            ],
            { session }
          );

          if (
            (input.dto.status === "PRESENT" || input.dto.status === "LATE") &&
            input.dto.hoursLogged > 0
          ) {
            await VolunteerProfile.updateOne(
              { userId: reg.volunteerUserId },
              { $inc: { totalVerifiedHours: input.dto.hoursLogged } },
              { session }
            );
          }

          await recordAuditLog({
            actor: input.actor,
            ngoProfileId: input.scope.ngoProfileId,
            action: "VOLUNTEER_ATTENDANCE_RECORDED",
            entityType: "Attendance",
            entityId: created._id,
            metadata: {
              registrationId: regObjId.toHexString(),
              status: input.dto.status,
              hoursLogged: input.dto.hoursLogged,
            },
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            session,
          });

          return created.toObject() as unknown as IAttendance & {
            _id: Types.ObjectId;
          };
        });

        // Post-commit non-blocking notification to the volunteer.
        const attendance = tx.value;
        const shiftTitle = await resolveShiftLabel(attendance.shiftId);
        await notificationService.emitNotificationSafe({
          recipientUserId: attendance.volunteerUserId.toString(),
          type: "VOLUNTEER_SHIFT",
          title: "Attendance recorded",
          message: `Your attendance for "${shiftTitle}" was recorded as ${attendance.status} (${attendance.hoursLogged}h).`,
          relatedEntityType: "Attendance",
          relatedEntityId: attendance._id.toString(),
        });

        return attendance;
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw ApiError.conflict(
            "Attendance has already been recorded for this registration",
            ERROR_CODES.DUPLICATE_KEY
          );
        }
        throw err;
      }
    },
  };
}

export type VolunteerService = ReturnType<typeof createVolunteerService>;
