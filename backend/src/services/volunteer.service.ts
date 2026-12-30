import mongoose, { Types, type ClientSession } from "mongoose";
import {
  SLOT_CONSUMING_REGISTRATION_STATUSES,
  type OpportunityStatus,
  type RegistrationStatus,
} from "../constants/enums";
import { ERROR_CODES } from "../constants/httpStatus";
import { Attendance, type IAttendance } from "../models/Attendance";
import { Campaign } from "../models/Campaign";
import { VolunteerOpportunity } from "../models/VolunteerOpportunity";
import { VolunteerProfile } from "../models/VolunteerProfile";
import { VolunteerRegistration } from "../models/VolunteerRegistration";
import { VolunteerShift } from "../models/VolunteerShift";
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
import type {
  CreateOpportunityDto,
  CreateShiftDto,
  RecordAttendanceDto,
  UpdateOpportunityDto,
  UpdateRegistrationStatusDto,
  UpsertVolunteerProfileDto,
} from "../validators/volunteer.validators";

const SLOT_CONSUMING_SET = new Set<string>(SLOT_CONSUMING_REGISTRATION_STATUSES);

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

export interface VolunteerServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
}

export function createVolunteerService(deps: VolunteerServiceDeps = {}) {
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());
  const nowFn = deps.now ?? (() => new Date());

  return {
    async upsertMyProfile(
      actor: AuthenticatedUser,
      dto: UpsertVolunteerProfileDto
    ) {
      const userObjId = parseId(actor.id, "actor userId");
      const isProfileComplete =
        dto.skills.length > 0 && Boolean(dto.preferredLocation.city);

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
            totalVerifiedHours: 0,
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

      const [rows, total] = await Promise.all([
        VolunteerOpportunity.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        VolunteerOpportunity.countDocuments(query),
      ]);

      return buildPaginatedResult(
        rows as unknown as Record<string, unknown>[],
        total,
        pagination.page,
        pagination.limit
      );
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

      const shifts = await VolunteerShift.find({
        opportunityId: oppObjId,
        ngoProfileId: opportunity.ngoProfileId,
        status: "SCHEDULED",
      })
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
      initialStatus: "PENDING" | "APPROVED";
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
            .select("ngoProfileId")
            .session(session)
            .lean();
          if (!opp) {
            throw ApiError.notFound("Open volunteer opportunity not found");
          }

          const shift = await VolunteerShift.findOne({
            _id: shiftObjId,
            opportunityId: oppObjId,
            ngoProfileId: opp.ngoProfileId,
            status: "SCHEDULED",
          })
            .select("_id maxCapacity confirmedCount")
            .session(session)
            .lean();
          if (!shift) {
            throw ApiError.notFound("Scheduled shift not found");
          }

          if (input.initialStatus === "APPROVED") {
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
                status: input.initialStatus,
                ...(input.initialStatus === "APPROVED"
                  ? { approvedAt: now }
                  : {}),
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
              status: input.initialStatus,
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
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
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
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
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

        return updated;
      });

      return tx.value;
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

      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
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
          return reg;
        }
        if (
          reg.status === "WITHDRAWN" ||
          reg.status === "REJECTED" ||
          reg.status === "CANCELLED"
        ) {
          throw ApiError.conflict(
            `Cannot transition registration from terminal status ${reg.status}`,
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
              $expr: { $lt: ["$confirmedCount", "$maxCapacity"] },
            },
            { $inc: { confirmedCount: 1 } },
            { session }
          );
          if (seatRes.matchedCount !== 1) {
            throw ApiError.conflict(
              "Cannot approve registration: shift is at full capacity",
              ERROR_CODES.CONFLICT
            );
          }
        } else if (wasConsuming && !willConsume) {
          await VolunteerShift.updateOne(
            {
              _id: reg.shiftId,
              ngoProfileId: input.scope.ngoProfileId,
              confirmedCount: { $gte: 1 },
            },
            { $inc: { confirmedCount: -1 } },
            { session }
          );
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

        return updated;
      });

      return tx.value;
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

          if (!isSlotConsuming(reg.status)) {
            throw ApiError.conflict(
              "Attendance can only be recorded for approved or completed registrations",
              ERROR_CODES.CONFLICT
            );
          }

          const now = nowFn();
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

        return tx.value;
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
