import mongoose, { Types, type ClientSession } from "mongoose";
import type {
  ConsentStatus,
  ConsentType,
  ExpenseVerificationStatus,
  ImpactReportStatus,
  NotificationType,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { PERMISSIONS } from "../constants/permissions";
import { Campaign } from "../models/Campaign";
import { CampaignExpense } from "../models/CampaignExpense";
import { ConsentRecord, type IConsentRecord } from "../models/ConsentRecord";
import { ImpactReport } from "../models/ImpactReport";
import { NGOMembership } from "../models/NGOMembership";
import { NGOProfile } from "../models/NGOProfile";
import { Notification } from "../models/Notification";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import {
  buildPaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import { isValidObjectIdString, withTenantFilter } from "../utils/tenantQuery";
import { runInTransaction } from "../utils/transaction";
import { recordAuditLog } from "./audit.service";
import {
  evaluateSeparationOfDuties,
  resolveNgoRolePermissions,
  resolvePlatformRolePermissions,
} from "./authorization.service";
import { verifyActiveConsentRecordIds } from "./consent.helper";
import {
  defaultNotificationService,
  toSafeNotificationDto,
  type NotificationService,
} from "./notification.service";
import type {
  CreateBeneficiaryConsentDto,
  CreateConsentDto,
  CreateExpenseDto,
  CreateImpactReportDto,
  UpdateImpactReportDto,
  VerifyExpenseDto,
  VerifyImpactReportDto,
  VoidExpenseDto,
} from "../validators/finance.validators";

function parseId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

function toSafeConsentRecordDto(
  doc: IConsentRecord & { _id: { toString(): string } }
) {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    consentType: doc.consentType,
    status: doc.status,
    policyVersion: doc.policyVersion,
    consentedAt: doc.consentedAt,
    ...(doc.withdrawnAt ? { withdrawnAt: doc.withdrawnAt } : {}),
    ...(doc.campaignId ? { campaignId: doc.campaignId.toString() } : {}),
    ...(doc.notes ? { notes: doc.notes } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
  };
}

export interface FinanceServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
  notificationService?: Pick<NotificationService, "emitNotificationSafe">;
}

export function createFinanceService(deps: FinanceServiceDeps = {}) {
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());
  const nowFn = deps.now ?? (() => new Date());
  const notificationService =
    deps.notificationService ?? defaultNotificationService;

  return {
    // --- CampaignExpense ---

    async createExpense(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      campaignId: string;
      dto: CreateExpenseDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const campaignObjId = parseId(input.campaignId, "campaignId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        const campaign = await Campaign.findOne(
          withTenantFilter(input.scope, { _id: campaignObjId, isDeleted: false })
        )
          .select("currency")
          .session(session)
          .lean();
        if (!campaign) {
          throw ApiError.notFound("Campaign not found");
        }
        if (campaign.currency !== input.dto.currency) {
          throw ApiError.badRequest(
            `Expense currency must match campaign currency (${campaign.currency})`,
            ERROR_CODES.VALIDATION_ERROR
          );
        }

        const [created] = await CampaignExpense.create(
          [
            {
              campaignId: campaignObjId,
              ngoProfileId: input.scope.ngoProfileId,
              category: input.dto.category,
              amountMinor: input.dto.amountMinor,
              currency: input.dto.currency,
              description: input.dto.description,
              ...(input.dto.vendorName
                ? { vendorName: input.dto.vendorName }
                : {}),
              expenseDate: input.dto.expenseDate,
              ...(input.dto.receiptUrl
                ? { receiptUrl: input.dto.receiptUrl }
                : {}),
              submittedBy: actorObjId,
              verificationStatus: "PENDING",
              status: "ACTIVE",
            },
          ],
          { session }
        );

        await Campaign.updateOne(
          withTenantFilter(input.scope, { _id: campaignObjId }),
          { $inc: { totalSpentMinor: input.dto.amountMinor } },
          { session }
        );

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "CAMPAIGN_EXPENSE_CREATED",
          entityType: "CampaignExpense",
          entityId: created._id,
          metadata: {
            campaignId: campaignObjId.toHexString(),
            amountMinor: input.dto.amountMinor,
            currency: input.dto.currency,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        // Explicitly omit receiptUrl from standard DTO.
        const obj = created.toObject() as unknown as Record<string, unknown>;
        delete obj.receiptUrl;
        return obj;
      });

      return tx.value;
    },

    async listTenantExpenses(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: {
        campaignId?: string;
        verificationStatus?: ExpenseVerificationStatus;
      } = {}
    ) {
      const filter: Record<string, unknown> = {};
      if (filters.campaignId && isValidObjectIdString(filters.campaignId)) {
        filter.campaignId = new Types.ObjectId(filters.campaignId);
      }
      if (filters.verificationStatus) {
        filter.verificationStatus = filters.verificationStatus;
      }
      const scoped = withTenantFilter(scope, filter);

      const [rows, total] = await Promise.all([
        CampaignExpense.find(scoped)
          .select("-receiptUrl")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        CampaignExpense.countDocuments(scoped),
      ]);

      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async getExpenseReceipt(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      expenseId: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.expenseId, "expenseId");
      const doc = await CampaignExpense.findOne(
        withTenantFilter(input.scope, { _id: id })
      )
        .select("_id campaignId ngoProfileId +receiptUrl")
        .lean();
      if (!doc) {
        throw ApiError.notFound("Campaign expense not found");
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "EXPENSE_RECEIPT_ACCESSED",
        entityType: "CampaignExpense",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return {
        expenseId: doc._id.toString(),
        receiptUrl: doc.receiptUrl ?? null,
      };
    },

    async voidExpense(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      expenseId: string;
      dto: VoidExpenseDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.expenseId, "expenseId");

      const tx = await runInTransaction(startSession, async (session) => {
        const voided = await CampaignExpense.findOneAndUpdate(
          withTenantFilter(input.scope, { _id: id, status: "ACTIVE" }),
          {
            $set: {
              status: "VOIDED",
              voidReason: input.dto.voidReason,
            },
          },
          { returnDocument: "after", session }
        )
          .select("-receiptUrl")
          .lean();

        if (!voided) {
          const exists = await CampaignExpense.findOne(
            withTenantFilter(input.scope, { _id: id })
          )
            .select("status")
            .session(session)
            .lean();
          if (!exists) throw ApiError.notFound("Campaign expense not found");
          throw ApiError.conflict(
            "Expense is already voided",
            ERROR_CODES.CONFLICT
          );
        }

        const decRes = await Campaign.updateOne(
          withTenantFilter(input.scope, {
            _id: voided.campaignId,
            totalSpentMinor: { $gte: voided.amountMinor },
          }),
          { $inc: { totalSpentMinor: -voided.amountMinor } },
          { session }
        );
        if (decRes.matchedCount !== 1) {
          throw ApiError.conflict(
            "Campaign spent aggregate inconsistency prevented voiding",
            ERROR_CODES.CONFLICT
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "CAMPAIGN_EXPENSE_VOIDED",
          entityType: "CampaignExpense",
          entityId: id,
          metadata: {
            campaignId: voided.campaignId.toString(),
            amountMinor: voided.amountMinor,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return voided;
      });

      return tx.value;
    },

    /**
     * Platform moderation queue for campaign expenses.
     * Excludes voided expenses, excludes records submitted by the requesting
     * moderator (SoD), and strictly omits `receiptUrl` from list DTOs.
     */
    async listModerationExpenses(
      actor: AuthenticatedUser,
      pagination: ParsedPagination,
      filters: {
        ngoProfileId?: string;
        campaignId?: string;
        verificationStatus?: ExpenseVerificationStatus;
      } = {}
    ) {
      const actorObjId = parseId(actor.id, "actor userId");
      const query: Record<string, unknown> = {
        status: "ACTIVE",
        submittedBy: { $ne: actorObjId },
      };
      if (filters.verificationStatus) {
        query.verificationStatus = filters.verificationStatus;
      }
      if (filters.ngoProfileId && isValidObjectIdString(filters.ngoProfileId)) {
        query.ngoProfileId = new Types.ObjectId(filters.ngoProfileId);
      }
      if (filters.campaignId && isValidObjectIdString(filters.campaignId)) {
        query.campaignId = new Types.ObjectId(filters.campaignId);
      }

      const [rows, total] = await Promise.all([
        CampaignExpense.find(query)
          .select("-receiptUrl -submittedBy")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        CampaignExpense.countDocuments(query),
      ]);

      const campIds = Array.from(new Set(rows.map((r) => r.campaignId.toString())));
      const ngoIds = Array.from(new Set(rows.map((r) => r.ngoProfileId.toString())));
      const [campaigns, ngos] = await Promise.all([
        campIds.length > 0
          ? Campaign.find({ _id: { $in: campIds }, isDeleted: false })
              .select("title status")
              .lean()
          : [],
        ngoIds.length > 0
          ? NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName verificationStatus")
              .lean()
          : [],
      ]);
      const campMap = new Map(campaigns.map((c) => [c._id.toString(), c]));
      const ngoMap = new Map(ngos.map((n) => [n._id.toString(), n]));

      const items = rows.map((row) => {
        const camp = campMap.get(row.campaignId.toString());
        const ngo = ngoMap.get(row.ngoProfileId.toString());
        return {
          id: row._id.toString(),
          campaignId: row.campaignId.toString(),
          ngoProfileId: row.ngoProfileId.toString(),
          category: row.category,
          amountMinor: row.amountMinor,
          currency: row.currency,
          description: row.description,
          ...(row.vendorName ? { vendorName: row.vendorName } : {}),
          expenseDate: row.expenseDate,
          verificationStatus: row.verificationStatus,
          ...(row.verifiedBy ? { verifiedBy: row.verifiedBy.toString() } : {}),
          status: row.status,
          ...(row.createdAt ? { createdAt: row.createdAt } : {}),
          ...(camp
            ? {
                campaign: {
                  id: camp._id.toString(),
                  title: camp.title,
                  status: camp.status,
                },
              }
            : {}),
          ...(ngo
            ? {
                ngo: {
                  id: ngo._id.toString(),
                  organizationName: ngo.organizationName,
                  verificationStatus: ngo.verificationStatus,
                },
              }
            : {}),
        };
      });

      return buildPaginatedResult(items, total, pagination.page, pagination.limit);
    },

    /**
     * Platform-scoped audited receipt access for moderators and platform admins.
     * Enforces Separation of Duties so actors cannot inspect receipts for
     * expenses they submitted themselves.
     */
    async getModerationExpenseReceipt(input: {
      actor: AuthenticatedUser;
      expenseId: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.expenseId, "expenseId");
      const doc = await CampaignExpense.findById(id)
        .select("_id ngoProfileId submittedBy +receiptUrl")
        .lean();
      if (!doc) {
        throw ApiError.notFound("Campaign expense not found");
      }

      const sod = evaluateSeparationOfDuties({
        actorUserId: input.actor.id,
        resourceOwnerOrSubmitterId: doc.submittedBy.toString(),
        action: "VERIFY_EXPENSE",
      });
      if (!sod.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot access the receipt for an expense you submitted",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: doc.ngoProfileId,
        action: "EXPENSE_RECEIPT_ACCESSED",
        entityType: "CampaignExpense",
        entityId: id,
        metadata: { accessScope: "PLATFORM_MODERATION" },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return {
        expenseId: doc._id.toString(),
        receiptUrl: doc.receiptUrl ?? null,
      };
    },

    async verifyExpense(input: {
      actor: AuthenticatedUser;
      expenseId: string;
      dto: VerifyExpenseDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.expenseId, "expenseId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const existing = await CampaignExpense.findById(id)
        .select("ngoProfileId submittedBy status verificationStatus")
        .lean();
      if (!existing) {
        throw ApiError.notFound("Campaign expense not found");
      }
      if (existing.status !== "ACTIVE") {
        throw ApiError.conflict(
          "Voided expenses cannot be verified",
          ERROR_CODES.CONFLICT
        );
      }

      const sod = evaluateSeparationOfDuties({
        actorUserId: input.actor.id,
        resourceOwnerOrSubmitterId: existing.submittedBy.toString(),
        action: "VERIFY_EXPENSE",
      });
      if (!sod.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot verify an expense you submitted",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      const updated = await CampaignExpense.findOneAndUpdate(
        { _id: id, status: "ACTIVE", verificationStatus: "PENDING" },
        {
          $set: {
            verificationStatus: input.dto.decision,
            verifiedBy: actorObjId,
          },
        },
        { returnDocument: "after" }
      )
        .select("-receiptUrl")
        .lean();

      if (!updated) {
        throw ApiError.conflict(
          "Only PENDING active expenses may be verified",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: existing.ngoProfileId,
        action: `CAMPAIGN_EXPENSE_${input.dto.decision}`,
        entityType: "CampaignExpense",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      const decisionLabel = input.dto.decision.toLowerCase();
      await notificationService.emitNotificationSafe({
        recipientUserId: existing.submittedBy.toString(),
        type: "MODERATION",
        title: `Expense ${decisionLabel}`,
        message: `Your submitted campaign expense was marked ${input.dto.decision} by moderation.`,
        relatedEntityType: "CampaignExpense",
        relatedEntityId: updated._id.toString(),
      });

      return {
        id: updated._id.toString(),
        ...(updated.campaignId ? { campaignId: updated.campaignId.toString() } : {}),
        ...(updated.ngoProfileId ? { ngoProfileId: updated.ngoProfileId.toString() } : {}),
        category: updated.category,
        description: updated.description,
        amountMinor: updated.amountMinor,
        currency: updated.currency,
        ...(updated.vendorName ? { vendorName: updated.vendorName } : {}),
        expenseDate: updated.expenseDate,
        status: updated.status,
        verificationStatus: updated.verificationStatus,
        ...(updated.verifiedBy ? { verifiedBy: updated.verifiedBy.toString() } : {}),
        ...(updated.createdAt ? { createdAt: updated.createdAt } : {}),
        ...(updated.updatedAt ? { updatedAt: updated.updatedAt } : {}),
      };
    },

    // --- ImpactReport ---

    async listPublicImpactReports(
      campaignId: string,
      pagination: ParsedPagination
    ) {
      const objId = parseId(campaignId, "campaignId");
      const query = {
        campaignId: objId,
        verificationStatus: "VERIFIED" as const,
      };
      const [rows, total] = await Promise.all([
        ImpactReport.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ImpactReport.countDocuments(query),
      ]);
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async createImpactReport(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateImpactReportDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const campaignObjId = parseId(input.dto.campaignId, "campaignId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const campaign = await Campaign.findOne(
        withTenantFilter(input.scope, { _id: campaignObjId, isDeleted: false })
      )
        .select("_id")
        .lean();
      if (!campaign) {
        throw ApiError.notFound("Campaign not found for this NGO");
      }

      const verifiedConsentIds = await verifyActiveConsentRecordIds({
        consentRecordIds: input.dto.consentRecordIds,
        campaignId: campaignObjId,
      });

      const created = await ImpactReport.create({
        campaignId: campaignObjId,
        ngoProfileId: input.scope.ngoProfileId,
        title: input.dto.title,
        beneficiariesReached: input.dto.beneficiariesReached,
        resourcesDistributed: input.dto.resourcesDistributed,
        outcomesAchieved: input.dto.outcomesAchieved,
        supportingEvidenceUrls: input.dto.supportingEvidenceUrls,
        consentRecordIds: verifiedConsentIds,
        reportingPeriodStart: input.dto.reportingPeriodStart,
        reportingPeriodEnd: input.dto.reportingPeriodEnd,
        currency: input.dto.currency,
        fundsReceivedMinor: input.dto.fundsReceivedMinor,
        fundsSpentMinor: input.dto.fundsSpentMinor,
        verificationStatus: "DRAFT",
        createdBy: actorObjId,
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "IMPACT_REPORT_CREATED",
        entityType: "ImpactReport",
        entityId: created._id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return created.toObject();
    },

    async listTenantImpactReports(
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: {
        campaignId?: string;
        verificationStatus?: ImpactReportStatus;
      } = {}
    ) {
      const filter: Record<string, unknown> = {};
      if (filters.campaignId && isValidObjectIdString(filters.campaignId)) {
        filter.campaignId = new Types.ObjectId(filters.campaignId);
      }
      if (filters.verificationStatus) {
        filter.verificationStatus = filters.verificationStatus;
      }
      const scoped = withTenantFilter(scope, filter);

      const [rows, total] = await Promise.all([
        ImpactReport.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ImpactReport.countDocuments(scoped),
      ]);
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async updateImpactReport(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      reportId: string;
      dto: UpdateImpactReportDto;
    }) {
      const id = parseId(input.reportId, "reportId");
      const updateSet: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.dto)) {
        if (v !== undefined) updateSet[k] = v;
      }

      const updated = await ImpactReport.findOneAndUpdate(
        withTenantFilter(input.scope, {
          _id: id,
          verificationStatus: { $in: ["DRAFT", "REJECTED"] },
        }),
        { $set: updateSet },
        { returnDocument: "after", runValidators: true }
      ).lean();

      if (!updated) {
        const exists = await ImpactReport.findOne(
          withTenantFilter(input.scope, { _id: id })
        )
          .select("verificationStatus")
          .lean();
        if (!exists) throw ApiError.notFound("Impact report not found");
        throw ApiError.conflict(
          "Only DRAFT or REJECTED impact reports may be edited",
          ERROR_CODES.CONFLICT
        );
      }
      return updated;
    },

    async submitImpactReport(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      reportId: string;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.reportId, "reportId");
      const current = await ImpactReport.findOne(
        withTenantFilter(input.scope, { _id: id })
      )
        .select("verificationStatus campaignId consentRecordIds")
        .lean();
      if (!current) {
        throw ApiError.notFound("Impact report not found");
      }
      if (
        current.verificationStatus !== "DRAFT" &&
        current.verificationStatus !== "REJECTED"
      ) {
        throw ApiError.conflict(
          "Only DRAFT or REJECTED impact reports may be submitted",
          ERROR_CODES.CONFLICT
        );
      }

      // Re-verify linked consent records at submission time so consents
      // withdrawn after drafting cannot be submitted for moderation.
      if (current.consentRecordIds?.length && current.campaignId) {
        await verifyActiveConsentRecordIds({
          consentRecordIds: current.consentRecordIds.map((c) => c.toString()),
          campaignId: current.campaignId,
        });
      }

      const updated = await ImpactReport.findOneAndUpdate(
        withTenantFilter(input.scope, {
          _id: id,
          verificationStatus: { $in: ["DRAFT", "REJECTED"] },
        }),
        { $set: { verificationStatus: "PENDING" } },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        throw ApiError.conflict(
          "Only DRAFT or REJECTED impact reports may be submitted",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "IMPACT_REPORT_SUBMITTED",
        entityType: "ImpactReport",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return updated;
    },

    /**
     * Platform moderation queue for submitted impact reports.
     * Excludes private NGO `DRAFT` reports and records created by the
     * requesting moderator (SoD).
     */
    async listModerationImpactReports(
      actor: AuthenticatedUser,
      pagination: ParsedPagination,
      filters: {
        ngoProfileId?: string;
        campaignId?: string;
        verificationStatus?: Exclude<ImpactReportStatus, "DRAFT">;
      } = {}
    ) {
      const actorObjId = parseId(actor.id, "actor userId");
      const query: Record<string, unknown> = {
        createdBy: { $ne: actorObjId },
        verificationStatus: filters.verificationStatus ?? { $ne: "DRAFT" },
      };
      if (filters.ngoProfileId && isValidObjectIdString(filters.ngoProfileId)) {
        query.ngoProfileId = new Types.ObjectId(filters.ngoProfileId);
      }
      if (filters.campaignId && isValidObjectIdString(filters.campaignId)) {
        query.campaignId = new Types.ObjectId(filters.campaignId);
      }

      const [rows, total] = await Promise.all([
        ImpactReport.find(query)
          .select(
            "campaignId ngoProfileId title beneficiariesReached resourcesDistributed outcomesAchieved supportingEvidenceUrls reportingPeriodStart reportingPeriodEnd currency fundsReceivedMinor fundsSpentMinor verificationStatus verifiedBy publishedAt createdAt"
          )
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ImpactReport.countDocuments(query),
      ]);

      const campIds = Array.from(new Set(rows.map((r) => r.campaignId.toString())));
      const ngoIds = Array.from(new Set(rows.map((r) => r.ngoProfileId.toString())));
      const [campaigns, ngos] = await Promise.all([
        campIds.length > 0
          ? Campaign.find({ _id: { $in: campIds }, isDeleted: false })
              .select("title status")
              .lean()
          : [],
        ngoIds.length > 0
          ? NGOProfile.find({ _id: { $in: ngoIds }, isDeleted: false })
              .select("organizationName verificationStatus")
              .lean()
          : [],
      ]);
      const campMap = new Map(campaigns.map((c) => [c._id.toString(), c]));
      const ngoMap = new Map(ngos.map((n) => [n._id.toString(), n]));

      const items = rows.map((row) => {
        const camp = campMap.get(row.campaignId.toString());
        const ngo = ngoMap.get(row.ngoProfileId.toString());
        return {
          id: row._id.toString(),
          campaignId: row.campaignId.toString(),
          ngoProfileId: row.ngoProfileId.toString(),
          title: row.title,
          beneficiariesReached: row.beneficiariesReached,
          resourcesDistributed: row.resourcesDistributed ?? [],
          outcomesAchieved: row.outcomesAchieved,
          supportingEvidenceUrls: row.supportingEvidenceUrls ?? [],
          reportingPeriodStart: row.reportingPeriodStart,
          reportingPeriodEnd: row.reportingPeriodEnd,
          currency: row.currency,
          fundsReceivedMinor: row.fundsReceivedMinor,
          fundsSpentMinor: row.fundsSpentMinor,
          verificationStatus: row.verificationStatus,
          ...(row.verifiedBy ? { verifiedBy: row.verifiedBy.toString() } : {}),
          ...(row.publishedAt ? { publishedAt: row.publishedAt } : {}),
          ...(row.createdAt ? { createdAt: row.createdAt } : {}),
          ...(camp
            ? {
                campaign: {
                  id: camp._id.toString(),
                  title: camp.title,
                  status: camp.status,
                },
              }
            : {}),
          ...(ngo
            ? {
                ngo: {
                  id: ngo._id.toString(),
                  organizationName: ngo.organizationName,
                  verificationStatus: ngo.verificationStatus,
                },
              }
            : {}),
        };
      });

      return buildPaginatedResult(items, total, pagination.page, pagination.limit);
    },

    async verifyImpactReport(input: {
      actor: AuthenticatedUser;
      reportId: string;
      dto: VerifyImpactReportDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const id = parseId(input.reportId, "reportId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const existing = await ImpactReport.findById(id)
        .select("ngoProfileId createdBy verificationStatus")
        .lean();
      if (!existing) {
        throw ApiError.notFound("Impact report not found");
      }

      const sod = evaluateSeparationOfDuties({
        actorUserId: input.actor.id,
        resourceOwnerOrSubmitterId: existing.createdBy.toString(),
        action: "VERIFY_IMPACT_REPORT",
      });
      if (!sod.allowed) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You cannot verify an impact report you created",
          ERROR_CODES.SOD_VIOLATION
        );
      }

      const now = nowFn();
      const updated = await ImpactReport.findOneAndUpdate(
        { _id: id, verificationStatus: "PENDING" },
        {
          $set: {
            verificationStatus: input.dto.decision,
            verifiedBy: actorObjId,
            ...(input.dto.decision === "VERIFIED" ? { publishedAt: now } : {}),
          },
        },
        { returnDocument: "after" }
      ).lean();

      if (!updated) {
        throw ApiError.conflict(
          "Only PENDING impact reports may be verified",
          ERROR_CODES.CONFLICT
        );
      }

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: existing.ngoProfileId,
        action: `IMPACT_REPORT_${input.dto.decision}`,
        entityType: "ImpactReport",
        entityId: id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      const safeTitle = updated.title.slice(0, 120);
      const decisionLabel = input.dto.decision.toLowerCase();
      await notificationService.emitNotificationSafe({
        recipientUserId: existing.createdBy.toString(),
        type: "MODERATION",
        title: `Impact report ${decisionLabel}`,
        message: `Your impact report "${safeTitle}" was marked ${input.dto.decision} by moderation.`,
        relatedEntityType: "ImpactReport",
        relatedEntityId: updated._id.toString(),
      });

      return {
        id: updated._id.toString(),
        ...(updated.campaignId ? { campaignId: updated.campaignId.toString() } : {}),
        ...(updated.ngoProfileId ? { ngoProfileId: updated.ngoProfileId.toString() } : {}),
        title: updated.title,
        beneficiariesReached: updated.beneficiariesReached,
        resourcesDistributed: updated.resourcesDistributed,
        outcomesAchieved: updated.outcomesAchieved,
        supportingEvidenceUrls: updated.supportingEvidenceUrls ?? [],
        reportingPeriodStart: updated.reportingPeriodStart,
        reportingPeriodEnd: updated.reportingPeriodEnd,
        currency: updated.currency,
        fundsReceivedMinor: updated.fundsReceivedMinor,
        fundsSpentMinor: updated.fundsSpentMinor,
        verificationStatus: updated.verificationStatus,
        ...(updated.verifiedBy ? { verifiedBy: updated.verifiedBy.toString() } : {}),
        ...(updated.publishedAt ? { publishedAt: updated.publishedAt } : {}),
        ...(updated.createdAt ? { createdAt: updated.createdAt } : {}),
        ...(updated.updatedAt ? { updatedAt: updated.updatedAt } : {}),
      };
    },

    // --- Notifications (strictly recipient-scoped) ---

    async listMyNotifications(
      actor: AuthenticatedUser,
      pagination: ParsedPagination,
      filters: { isRead?: boolean; type?: NotificationType } = {}
    ) {
      const userObjId = parseId(actor.id, "actor userId");
      const query: Record<string, unknown> = { recipientUserId: userObjId };
      if (filters.isRead !== undefined) query.isRead = filters.isRead;
      if (filters.type !== undefined) query.type = filters.type;

      const [rows, total] = await Promise.all([
        Notification.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Notification.countDocuments(query),
      ]);
      const safeItems = rows.map((row) =>
        toSafeNotificationDto(row as Parameters<typeof toSafeNotificationDto>[0])
      );
      return buildPaginatedResult(
        safeItems,
        total,
        pagination.page,
        pagination.limit
      );
    },

    async getMyUnreadCount(actor: AuthenticatedUser): Promise<number> {
      const userObjId = parseId(actor.id, "actor userId");
      return Notification.countDocuments({
        recipientUserId: userObjId,
        isRead: false,
      });
    },

    async markNotificationRead(actor: AuthenticatedUser, notificationId: string) {
      const userObjId = parseId(actor.id, "actor userId");
      const id = parseId(notificationId, "notificationId");

      const updated = await Notification.findOneAndUpdate(
        { _id: id, recipientUserId: userObjId, isRead: false },
        { $set: { isRead: true, readAt: nowFn() } },
        { returnDocument: "after" }
      ).lean();
      if (updated) {
        return toSafeNotificationDto(
          updated as Parameters<typeof toSafeNotificationDto>[0]
        );
      }

      const existing = await Notification.findOne({
        _id: id,
        recipientUserId: userObjId,
      }).lean();
      if (!existing) {
        throw ApiError.notFound("Notification not found");
      }
      return toSafeNotificationDto(
        existing as Parameters<typeof toSafeNotificationDto>[0]
      );
    },

    async markAllNotificationsRead(actor: AuthenticatedUser): Promise<number> {
      const userObjId = parseId(actor.id, "actor userId");
      const res = await Notification.updateMany(
        { recipientUserId: userObjId, isRead: false },
        { $set: { isRead: true, readAt: nowFn() } }
      );
      return res.modifiedCount;
    },

    // --- ConsentRecord (strictly append-only per M-03) ---

    async recordMyConsent(input: {
      actor: AuthenticatedUser;
      dto: CreateConsentDto;
      requestId?: string;
      ipAddress?: string;
    }) {
      const userObjId = parseId(input.actor.id, "actor userId");
      const now = nowFn();

      const created = await ConsentRecord.create({
        userId: userObjId,
        consentType: input.dto.consentType,
        status: input.dto.status,
        policyVersion: input.dto.policyVersion,
        consentedAt: now,
        ...(input.dto.status === "WITHDRAWN" ? { withdrawnAt: now } : {}),
        ...(input.dto.campaignId
          ? { campaignId: parseId(input.dto.campaignId, "campaignId") }
          : {}),
        ...(input.dto.notes ? { notes: input.dto.notes } : {}),
      });

      await recordAuditLog({
        actor: input.actor,
        action: `CONSENT_${input.dto.status}`,
        entityType: "ConsentRecord",
        entityId: created._id,
        metadata: { consentType: input.dto.consentType },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return created.toObject();
    },

    async listMyConsents(actor: AuthenticatedUser, pagination: ParsedPagination) {
      const userObjId = parseId(actor.id, "actor userId");
      const query = { userId: userObjId };
      const [rows, total] = await Promise.all([
        ConsentRecord.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ConsentRecord.countDocuments(query),
      ]);
      return buildPaginatedResult(rows, total, pagination.page, pagination.limit);
    },

    async listCampaignConsents(
      actor: AuthenticatedUser,
      campaignId: string,
      pagination: ParsedPagination,
      filters: { consentType?: ConsentType; status?: ConsentStatus } = {}
    ) {
      const actorObjId = parseId(actor.id, "actor userId");
      const campaignObjId = parseId(campaignId, "campaignId");

      const campaign = await Campaign.findOne({
        _id: campaignObjId,
        isDeleted: false,
      })
        .select("_id ngoProfileId")
        .lean();
      if (!campaign) {
        throw ApiError.notFound("Campaign not found");
      }

      const isPlatformAuthorized = resolvePlatformRolePermissions(
        actor.role
      ).has(PERMISSIONS.CONSENT_RECORD_BENEFICIARY);

      if (!isPlatformAuthorized) {
        const membership = await NGOMembership.findOne({
          userId: actorObjId,
          ngoProfileId: campaign.ngoProfileId,
          status: "ACTIVE",
        })
          .select("role")
          .lean();
        const isTenantAuthorized =
          Boolean(membership) &&
          resolveNgoRolePermissions(membership!.role).has(
            PERMISSIONS.CONSENT_RECORD_BENEFICIARY
          );
        if (!isTenantAuthorized) {
          throw ApiError.forbidden(
            "You do not have permission to view consent records for this campaign",
            ERROR_CODES.INSUFFICIENT_PERMISSION
          );
        }
      }

      const query: Record<string, unknown> = { campaignId: campaignObjId };
      if (filters.consentType) query.consentType = filters.consentType;
      if (filters.status) query.status = filters.status;

      const [rows, total] = await Promise.all([
        ConsentRecord.find(query)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        ConsentRecord.countDocuments(query),
      ]);
      const items = rows.map((row) =>
        toSafeConsentRecordDto(
          row as unknown as IConsentRecord & { _id: { toString(): string } }
        )
      );
      return buildPaginatedResult(items, total, pagination.page, pagination.limit);
    },

    async recordBeneficiaryConsent(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateBeneficiaryConsentDto;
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

      const now = nowFn();
      const created = await ConsentRecord.create({
        userId: parseId(input.dto.subjectUserId, "subjectUserId"),
        consentType: input.dto.consentType,
        status: input.dto.status,
        policyVersion: input.dto.policyVersion,
        consentedAt: now,
        ...(input.dto.status === "WITHDRAWN" ? { withdrawnAt: now } : {}),
        ...(campaignObjId ? { campaignId: campaignObjId } : {}),
        ...(input.dto.notes ? { notes: input.dto.notes } : {}),
      });

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: input.scope.ngoProfileId,
        action: "BENEFICIARY_CONSENT_RECORDED",
        entityType: "ConsentRecord",
        entityId: created._id,
        metadata: {
          consentType: input.dto.consentType,
          status: input.dto.status,
        },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return created.toObject();
    },
  };
}

export type FinanceService = ReturnType<typeof createFinanceService>;
