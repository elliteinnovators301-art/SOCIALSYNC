import crypto from "node:crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import type {
  ContributionStatus,
  ContributionType,
  DonationStatus,
  DonationType,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { Campaign } from "../models/Campaign";
import { Contribution, type IContribution } from "../models/Contribution";
import { Donation, type IDonation } from "../models/Donation";
import { NGOProfile } from "../models/NGOProfile";
import { NGORequirement } from "../models/NGORequirement";
import { RequirementFulfillment } from "../models/RequirementFulfillment";
import { User } from "../models/User";
import type { AuthenticatedUser } from "../types/auth.types";
import type { AuthorizationContext, TenantScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import {
  maskAnonymousContribution,
  maskAnonymousDonation,
} from "../utils/fieldMasking";
import {
  buildPaginatedResult,
  type PaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import { normalizeUnit } from "../utils/requirementMath";
import { isValidObjectIdString, withTenantFilter } from "../utils/tenantQuery";
import { runInTransaction } from "../utils/transaction";
import { recordAuditLog } from "./audit.service";
import {
  defaultNotificationService,
  type NotificationService,
} from "./notification.service";
import type {
  CreateContributionDto,
  CreateSandboxDonationDto,
  ReverseDonationDto,
  UpdateContributionStatusDto,
} from "../validators/donation.validators";

export interface SafeDonationDto {
  id: string;
  campaignId: string;
  ngoProfileId: string;
  requirementId?: string;
  donorUserId?: string;
  donorName?: string;
  amountMinor: number;
  currency: string;
  donationType: DonationType;
  isSandbox: boolean;
  sandboxTransactionRef: string;
  donationDate: Date;
  status: DonationStatus;
  failureReason?: string;
  isAnonymous: boolean;
  isIdentityMasked: boolean;
  donorMessage?: string;
  reversalReason?: string;
  reversedBy?: string;
  reversedAt?: Date;
}

export interface LinkedDonationSummaryDto {
  id: string;
  amountMinor: number;
  currency: string;
  status: DonationStatus;
  sandboxTransactionRef: string;
  isSandbox: true;
}

export interface SafeContributionDto {
  id: string;
  requirementId: string;
  requirementName?: string;
  ngoProfileId: string;
  contributorUserId?: string;
  contributorName?: string;
  contributionType: ContributionType;
  quantity: number;
  unit: string;
  donationId?: string;
  donation?: LinkedDonationSummaryDto;
  contributionDate: Date;
  status: ContributionStatus;
  isAnonymous: boolean;
  isIdentityMasked: boolean;
  notes?: string;
}

const ALLOWED_CONTRIBUTION_TRANSITIONS: Readonly<
  Record<ContributionStatus, readonly ("IN_TRANSIT" | "DELIVERED" | "CANCELLED")[]>
> = {
  PLEDGED: ["IN_TRANSIT", "CANCELLED"],
  IN_TRANSIT: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["CANCELLED"],
  VERIFIED: [],
  CANCELLED: [],
};

function toSafeDonationDto(
  doc: IDonation & { _id: { toString(): string } },
  viewerContext: AuthorizationContext,
  donorName?: string
): SafeDonationDto {
  const masked = maskAnonymousDonation(
    {
      isAnonymous: doc.isAnonymous,
      donorUserId: doc.donorUserId.toString(),
      donorName,
    },
    viewerContext
  );

  return {
    id: doc._id.toString(),
    campaignId: doc.campaignId.toString(),
    ngoProfileId: doc.ngoProfileId.toString(),
    ...(doc.requirementId ? { requirementId: doc.requirementId.toString() } : {}),
    ...(masked.donorUserId ? { donorUserId: String(masked.donorUserId) } : {}),
    ...(masked.donorName ? { donorName: masked.donorName } : {}),
    amountMinor: doc.amountMinor,
    currency: doc.currency,
    donationType: doc.donationType,
    isSandbox: true,
    sandboxTransactionRef: doc.sandboxTransactionRef,
    donationDate: doc.donationDate,
    status: doc.status,
    ...(doc.failureReason ? { failureReason: doc.failureReason } : {}),
    isAnonymous: doc.isAnonymous,
    isIdentityMasked: masked.isIdentityMasked,
    ...(doc.donorMessage ? { donorMessage: doc.donorMessage } : {}),
    ...(doc.reversalReason ? { reversalReason: doc.reversalReason } : {}),
    ...(doc.reversedBy ? { reversedBy: doc.reversedBy.toString() } : {}),
    ...(doc.reversedAt ? { reversedAt: doc.reversedAt } : {}),
  };
}

function toSafeContributionDto(
  doc: IContribution & { _id: { toString(): string } },
  viewerContext: AuthorizationContext,
  contributorName?: string
): SafeContributionDto {
  const masked = maskAnonymousContribution(
    {
      isAnonymous: doc.isAnonymous,
      contributorUserId: doc.contributorUserId.toString(),
      contributorName,
    },
    viewerContext
  );

  return {
    id: doc._id.toString(),
    requirementId: doc.requirementId.toString(),
    ngoProfileId: doc.ngoProfileId.toString(),
    ...(masked.contributorUserId
      ? { contributorUserId: String(masked.contributorUserId) }
      : {}),
    ...(masked.contributorName
      ? { contributorName: masked.contributorName }
      : {}),
    contributionType: doc.contributionType,
    quantity: doc.quantity,
    unit: doc.unit,
    ...(doc.donationId ? { donationId: doc.donationId.toString() } : {}),
    contributionDate: doc.contributionDate,
    status: doc.status,
    isAnonymous: doc.isAnonymous,
    isIdentityMasked: masked.isIdentityMasked,
    ...(doc.notes ? { notes: doc.notes } : {}),
  };
}

function parseId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

function buildSandboxRef(): string {
  return `SBX-${Date.now()}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
}

export interface DonationServiceDeps {
  startSession?: () => Promise<ClientSession>;
  now?: () => Date;
  notificationService?: Pick<NotificationService, "emitNotificationSafe">;
}

export interface DonationEnrichment {
  campaign?: {
    id: string;
    title: string;
    slug: string;
    category: string;
    status: string;
  };
  ngo?: {
    id: string;
    organizationName: string;
    verificationStatus: string;
    location?: { city: string; state: string; country: string };
  };
}

export interface DonorDonationSummary {
  totalDonations: number;
  succeededCount: number;
  pendingCount: number;
  failedCount: number;
  reversedCount: number;
  succeededTotalsByCurrency: Array<{
    currency: string;
    totalAmountMinor: number;
    count: number;
  }>;
}

export function createDonationService(deps: DonationServiceDeps = {}) {
  const startSession =
    deps.startSession ?? (() => mongoose.connection.startSession());
  const nowFn = deps.now ?? (() => new Date());
  const notificationService =
    deps.notificationService ?? defaultNotificationService;

  return {
    /**
     * Strictly SANDBOX donation creation (`isSandbox: true`).
     * Idempotent per `(donorUserId, idempotencyKey)` and atomically updates
     * `Campaign.totalRaisedMinor` + `successfulDonationCount` ONLY on `SUCCEEDED`.
     */
    async createSandboxDonation(input: {
      actor: AuthenticatedUser;
      campaignId: string;
      idempotencyKey: string;
      dto: CreateSandboxDonationDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<{ donation: SafeDonationDto; replayed: boolean }> {
      const donorObjId = parseId(input.actor.id, "actor userId");
      const campaignObjId = parseId(input.campaignId, "campaignId");
      const idempotencyKey = input.idempotencyKey.trim();
      if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        throw ApiError.badRequest(
          "Idempotency-Key must be between 8 and 128 characters",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const viewerContext: AuthorizationContext = { actor: input.actor };

      const assertReplayMatches = (existing: IDonation) => {
        const originalOutcome =
          existing.status === "FAILED" ? "FAILED" : "SUCCEEDED";
        const existingReqId = existing.requirementId?.toString() ?? "";
        const requestedReqId = input.dto.requirementId ?? "";
        const existingMsg = existing.donorMessage ?? "";
        const requestedMsg = input.dto.donorMessage ?? "";
        if (
          existing.campaignId.toString() !== campaignObjId.toHexString() ||
          existing.amountMinor !== input.dto.amountMinor ||
          existing.currency !== input.dto.currency ||
          existing.donationType !== input.dto.donationType ||
          existing.isAnonymous !== input.dto.isAnonymous ||
          existingReqId !== requestedReqId ||
          existingMsg !== requestedMsg ||
          originalOutcome !== input.dto.simulateOutcome
        ) {
          throw ApiError.conflict(
            "Idempotency-Key was already used with different donation parameters",
            ERROR_CODES.CONFLICT
          );
        }
      };

      // Fast-path replay check before opening a transaction.
      const existingReplay = await Donation.findOne({
        donorUserId: donorObjId,
        idempotencyKey,
      }).lean();
      if (existingReplay) {
        assertReplayMatches(existingReplay as unknown as IDonation);
        return {
          donation: toSafeDonationDto(
            existingReplay as unknown as IDonation & { _id: Types.ObjectId },
            viewerContext,
            input.actor.fullName
          ),
          replayed: true,
        };
      }

      try {
        const tx = await runInTransaction(startSession, async (session) => {
          const campaign = await Campaign.findOne({
            _id: campaignObjId,
            isDeleted: false,
            status: "ACTIVE",
          })
            .select("ngoProfileId currency status")
            .session(session)
            .lean();

          if (!campaign) {
            throw ApiError.notFound("Active campaign not found");
          }

          if (campaign.currency !== input.dto.currency) {
            throw ApiError.badRequest(
              `Donation currency must match campaign currency (${campaign.currency})`,
              ERROR_CODES.VALIDATION_ERROR
            );
          }

          const ngo = await NGOProfile.findOne({
            _id: campaign.ngoProfileId,
            isDeleted: false,
          })
            .select("verificationStatus")
            .session(session)
            .lean();
          if (!ngo || ngo.verificationStatus !== "VERIFIED") {
            throw new ApiError(
              HTTP_STATUS.FORBIDDEN,
              "Only verified NGOs may receive sandbox donations",
              ERROR_CODES.NGO_NOT_VERIFIED
            );
          }

          let reqObjId: Types.ObjectId | undefined;
          if (input.dto.requirementId) {
            reqObjId = parseId(input.dto.requirementId, "requirementId");
            const reqDoc = await NGORequirement.findOne({
              _id: reqObjId,
              ngoProfileId: campaign.ngoProfileId,
            })
              .select("_id status campaignId")
              .session(session)
              .lean();
            if (!reqDoc) {
              throw ApiError.notFound("Requirement not found for this NGO");
            }
            if (
              reqDoc.status !== "OPEN" &&
              reqDoc.status !== "PARTIALLY_FULFILLED"
            ) {
              throw ApiError.conflict(
                "Sandbox donations can only target OPEN or PARTIALLY_FULFILLED requirements",
                ERROR_CODES.CONFLICT
              );
            }
            if (
              reqDoc.campaignId &&
              reqDoc.campaignId.toString() !== campaignObjId.toHexString()
            ) {
              throw ApiError.badRequest(
                "Requirement belongs to a different campaign",
                ERROR_CODES.VALIDATION_ERROR
              );
            }
          }

          const outcomeStatus: DonationStatus =
            input.dto.simulateOutcome === "FAILED" ? "FAILED" : "SUCCEEDED";
          const now = nowFn();

          const [created] = await Donation.create(
            [
              {
                donorUserId: donorObjId,
                campaignId: campaignObjId,
                ngoProfileId: campaign.ngoProfileId,
                ...(reqObjId ? { requirementId: reqObjId } : {}),
                amountMinor: input.dto.amountMinor,
                currency: input.dto.currency,
                donationType: input.dto.donationType,
                isSandbox: true,
                sandboxTransactionRef: buildSandboxRef(),
                idempotencyKey,
                donationDate: now,
                status: outcomeStatus,
                ...(outcomeStatus === "FAILED"
                  ? { failureReason: "Simulated sandbox failure" }
                  : {}),
                isAnonymous: input.dto.isAnonymous,
                ...(input.dto.donorMessage
                  ? { donorMessage: input.dto.donorMessage }
                  : {}),
              },
            ],
            { session }
          );

          if (outcomeStatus === "SUCCEEDED") {
            const incRes = await Campaign.updateOne(
              { _id: campaignObjId, isDeleted: false, status: "ACTIVE" },
              {
                $inc: {
                  totalRaisedMinor: input.dto.amountMinor,
                  successfulDonationCount: 1,
                },
              },
              { session }
            );
            if (incRes.matchedCount !== 1) {
              throw ApiError.conflict(
                "Campaign is no longer accepting donations",
                ERROR_CODES.CONFLICT
              );
            }
          }

          await recordAuditLog({
            actor: input.actor,
            ngoProfileId: campaign.ngoProfileId,
            action:
              outcomeStatus === "SUCCEEDED"
                ? "DONATION_SANDBOX_SUCCEEDED"
                : "DONATION_SANDBOX_FAILED",
            entityType: "Donation",
            entityId: created._id,
            metadata: {
              campaignId: campaignObjId.toHexString(),
              amountMinor: input.dto.amountMinor,
              currency: input.dto.currency,
              isSandbox: true,
              isAnonymous: input.dto.isAnonymous,
            },
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            session,
          });

          return created.toObject() as unknown as IDonation & {
            _id: Types.ObjectId;
          };
        });

        // Post-commit non-blocking notification (never runs on idempotent replay or inside tx).
        const createdDoc = tx.value;
        await notificationService.emitNotificationSafe({
          recipientUserId: input.actor.id,
          type: "DONATION",
          title:
            createdDoc.status === "SUCCEEDED"
              ? "Sandbox donation succeeded"
              : "Sandbox donation failed",
          message:
            createdDoc.status === "SUCCEEDED"
              ? `Your simulated sandbox donation (${createdDoc.sandboxTransactionRef}) was recorded successfully.`
              : `Your simulated sandbox donation (${createdDoc.sandboxTransactionRef}) failed. Campaign totals were not modified.`,
          relatedEntityType: "Donation",
          relatedEntityId: createdDoc._id.toString(),
        });

        return {
          donation: toSafeDonationDto(
            createdDoc,
            viewerContext,
            input.actor.fullName
          ),
          replayed: false,
        };
      } catch (err) {
        // Concurrent duplicate key race on (donorUserId, idempotencyKey): replay safely!
        if ((err as { code?: number })?.code === 11000) {
          const replay = await Donation.findOne({
            donorUserId: donorObjId,
            idempotencyKey,
          }).lean();
          if (replay) {
            assertReplayMatches(replay as unknown as IDonation);
            return {
              donation: toSafeDonationDto(
                replay as unknown as IDonation & { _id: Types.ObjectId },
                viewerContext,
                input.actor.fullName
              ),
              replayed: true,
            };
          }
        }
        throw err;
      }
    },

    async listMyDonations(
      actor: AuthenticatedUser,
      pagination: ParsedPagination,
      filters: {
        status?: DonationStatus;
        campaignId?: string;
        fromDate?: Date;
        toDate?: Date;
      } = {}
    ): Promise<PaginatedResult<SafeDonationDto & DonationEnrichment>> {
      const donorObjId = parseId(actor.id, "actor userId");
      const query: Record<string, unknown> = { donorUserId: donorObjId };
      if (filters.status) query.status = filters.status;
      if (filters.campaignId && isValidObjectIdString(filters.campaignId)) {
        query.campaignId = new Types.ObjectId(filters.campaignId);
      }
      if (filters.fromDate || filters.toDate) {
        const range: Record<string, Date> = {};
        if (filters.fromDate) range.$gte = filters.fromDate;
        if (filters.toDate) range.$lte = filters.toDate;
        query.donationDate = range;
      }

      const viewerContext: AuthorizationContext = { actor };

      const [rows, total] = await Promise.all([
        Donation.find(query)
          .select("-idempotencyKey")
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Donation.countDocuments(query),
      ]);

      const campIds = Array.from(new Set(rows.map((r) => r.campaignId.toString())));
      const ngoIds = Array.from(new Set(rows.map((r) => r.ngoProfileId.toString())));

      const [campaigns, ngos] = await Promise.all([
        campIds.length > 0
          ? Campaign.find({ _id: { $in: campIds }, isDeleted: false })
              .select("title slug category status")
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

      return buildPaginatedResult(
        rows.map((r) => {
          const camp = campMap.get(r.campaignId.toString());
          const ngo = ngoMap.get(r.ngoProfileId.toString());
          return {
            ...toSafeDonationDto(
              r as unknown as IDonation & { _id: Types.ObjectId },
              viewerContext,
              actor.fullName
            ),
            ...(camp
              ? {
                  campaign: {
                    id: camp._id.toString(),
                    title: camp.title,
                    slug: camp.slug,
                    category: camp.category,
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
        }),
        total,
        pagination.page,
        pagination.limit
      );
    },

    /**
     * Authoritative lifetime donor-scoped summary computed across ALL matching
     * donations in MongoDB (never derived from a single paginated slice).
     */
    async getMyDonationSummary(
      actor: AuthenticatedUser
    ): Promise<DonorDonationSummary> {
      const donorObjId = parseId(actor.id, "actor userId");

      const [statusBuckets, currencyBuckets] = await Promise.all([
        Donation.aggregate<{ _id: DonationStatus; count: number }>([
          { $match: { donorUserId: donorObjId } },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        Donation.aggregate<{
          _id: string;
          totalAmountMinor: number;
          count: number;
        }>([
          { $match: { donorUserId: donorObjId, status: "SUCCEEDED" } },
          {
            $group: {
              _id: "$currency",
              totalAmountMinor: { $sum: "$amountMinor" },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ]),
      ]);

      const counts: Record<DonationStatus, number> = {
        PENDING: 0,
        SUCCEEDED: 0,
        FAILED: 0,
        REVERSED: 0,
      };
      let totalDonations = 0;
      for (const bucket of statusBuckets) {
        if (bucket._id in counts) {
          counts[bucket._id] = bucket.count;
          totalDonations += bucket.count;
        }
      }

      return {
        totalDonations,
        succeededCount: counts.SUCCEEDED,
        pendingCount: counts.PENDING,
        failedCount: counts.FAILED,
        reversedCount: counts.REVERSED,
        succeededTotalsByCurrency: currencyBuckets.map((b) => ({
          currency: b._id,
          totalAmountMinor: b.totalAmountMinor,
          count: b.count,
        })),
      };
    },

    /**
     * Strictly donor SELF-scoped single donation detail & receipt lookup.
     * Returns 404 for both missing donations and donations owned by another user
     * to prevent cross-donor enumeration.
     */
    async getMyDonationById(
      actor: AuthenticatedUser,
      donationId: string
    ): Promise<
      SafeDonationDto & {
        campaign?: {
          id: string;
          title: string;
          slug: string;
          category: string;
          status: string;
        };
        ngo?: {
          id: string;
          organizationName: string;
          verificationStatus: string;
          location: { city: string; state: string; country: string };
        };
      }
    > {
      const donorObjId = parseId(actor.id, "actor userId");
      const id = parseId(donationId, "donationId");

      const doc = await Donation.findOne({
        _id: id,
        donorUserId: donorObjId,
      })
        .select("-idempotencyKey")
        .lean();

      if (!doc) {
        throw ApiError.notFound("Donation not found");
      }

      const [campaign, ngo] = await Promise.all([
        Campaign.findOne({ _id: doc.campaignId, isDeleted: false })
          .select("title slug category status")
          .lean(),
        NGOProfile.findOne({ _id: doc.ngoProfileId, isDeleted: false })
          .select(
            "organizationName verificationStatus address.city address.state address.country"
          )
          .lean(),
      ]);

      return {
        ...toSafeDonationDto(
          doc as unknown as IDonation & { _id: Types.ObjectId },
          { actor },
          actor.fullName
        ),
        ...(campaign
          ? {
              campaign: {
                id: campaign._id.toString(),
                title: campaign.title,
                slug: campaign.slug,
                category: campaign.category,
                status: campaign.status,
              },
            }
          : {}),
        ...(ngo
          ? {
              ngo: {
                id: ngo._id.toString(),
                organizationName: ngo.organizationName,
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

    async listTenantDonations(
      actor: AuthenticatedUser,
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: { status?: DonationStatus; campaignId?: string } = {},
      tenantContext?: AuthorizationContext["tenantContext"]
    ): Promise<
      PaginatedResult<SafeDonationDto & { campaign?: { id: string; title: string } }>
    > {
      const filter: Record<string, unknown> = {};
      if (filters.status) filter.status = filters.status;
      if (filters.campaignId && isValidObjectIdString(filters.campaignId)) {
        filter.campaignId = new Types.ObjectId(filters.campaignId);
      }

      const scoped = withTenantFilter(scope, filter);
      const viewerContext: AuthorizationContext = { actor, tenantContext };

      const [rows, total] = await Promise.all([
        Donation.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Donation.countDocuments(scoped),
      ]);

      const campIds = Array.from(new Set(rows.map((r) => r.campaignId.toString())));
      // Only fetch User display names for non-anonymous donations (zero unnecessary PII lookup).
      const nonAnonDonorIds = Array.from(
        new Set(
          rows
            .filter((r) => !r.isAnonymous)
            .map((r) => r.donorUserId.toString())
        )
      );

      const [campaigns, donors] = await Promise.all([
        campIds.length > 0
          ? Campaign.find(
              withTenantFilter(scope, { _id: { $in: campIds }, isDeleted: false })
            )
              .select("title")
              .lean()
          : [],
        nonAnonDonorIds.length > 0
          ? User.find({ _id: { $in: nonAnonDonorIds }, isDeleted: false })
              .select("fullName")
              .lean()
          : [],
      ]);

      const campMap = new Map(campaigns.map((c) => [c._id.toString(), c]));
      const donorNameMap = new Map(
        donors.map((d) => [d._id.toString(), d.fullName])
      );

      return buildPaginatedResult(
        rows.map((r) => {
          const camp = campMap.get(r.campaignId.toString());
          const donorName = r.isAnonymous
            ? undefined
            : donorNameMap.get(r.donorUserId.toString());
          return {
            ...toSafeDonationDto(
              r as unknown as IDonation & { _id: Types.ObjectId },
              viewerContext,
              donorName
            ),
            ...(camp
              ? {
                  campaign: {
                    id: camp._id.toString(),
                    title: camp.title,
                  },
                }
              : {}),
          };
        }),
        total,
        pagination.page,
        pagination.limit
      );
    },

    async getTenantDonationById(
      actor: AuthenticatedUser,
      scope: TenantScope,
      donationId: string,
      tenantContext?: AuthorizationContext["tenantContext"]
    ): Promise<SafeDonationDto> {
      const id = parseId(donationId, "donationId");
      const doc = await Donation.findOne(
        withTenantFilter(scope, { _id: id })
      ).lean();
      if (!doc) {
        throw ApiError.notFound("Donation not found");
      }
      return toSafeDonationDto(
        doc as unknown as IDonation & { _id: Types.ObjectId },
        { actor, tenantContext }
      );
    },

    /**
     * Platform-scoped atomic donation reversal (per approved Phase 4.4A RBAC matrix).
     * Reverses `SUCCEEDED -> REVERSED` and decrements campaign aggregates atomically.
     */
    async reverseDonation(input: {
      actor: AuthenticatedUser;
      donationId: string;
      dto: ReverseDonationDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<SafeDonationDto> {
      const donationObjId = parseId(input.donationId, "donationId");
      const actorObjId = parseId(input.actor.id, "actor userId");

      const tx = await runInTransaction(startSession, async (session) => {
        const now = nowFn();
        const reversed = await Donation.findOneAndUpdate(
          { _id: donationObjId, status: "SUCCEEDED" },
          {
            $set: {
              status: "REVERSED",
              reversalReason: input.dto.reversalReason,
              reversedBy: actorObjId,
              reversedAt: now,
            },
          },
          { returnDocument: "after", session, runValidators: true }
        ).lean();

        if (!reversed) {
          const exists = await Donation.findById(donationObjId)
            .select("status")
            .session(session)
            .lean();
          if (!exists) throw ApiError.notFound("Donation not found");
          throw ApiError.conflict(
            `Only SUCCEEDED donations may be reversed (current: ${exists.status})`,
            ERROR_CODES.CONFLICT
          );
        }

        const decRes = await Campaign.updateOne(
          {
            _id: reversed.campaignId,
            totalRaisedMinor: { $gte: reversed.amountMinor },
            successfulDonationCount: { $gte: 1 },
          },
          {
            $inc: {
              totalRaisedMinor: -reversed.amountMinor,
              successfulDonationCount: -1,
            },
          },
          { session }
        );
        if (decRes.matchedCount !== 1) {
          throw ApiError.conflict(
            "Campaign aggregate inconsistency prevented donation reversal",
            ERROR_CODES.CONFLICT
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: reversed.ngoProfileId,
          action: "DONATION_REVERSED",
          entityType: "Donation",
          entityId: reversed._id,
          metadata: {
            campaignId: reversed.campaignId.toString(),
            amountMinor: reversed.amountMinor,
            currency: reversed.currency,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return reversed as unknown as IDonation & { _id: Types.ObjectId };
      });

      // Post-commit non-blocking notification to donor on reversal.
      await notificationService.emitNotificationSafe({
        recipientUserId: tx.value.donorUserId.toString(),
        type: "DONATION",
        title: "Sandbox donation reversed",
        message: `Your simulated sandbox donation (${tx.value.sandboxTransactionRef}) has been reversed by moderation.`,
        relatedEntityType: "Donation",
        relatedEntityId: tx.value._id.toString(),
      });

      return toSafeDonationDto(tx.value, { actor: input.actor });
    },

    /** Audited PLATFORM_ADMIN unmasking of an anonymous donation's donor identity. */
    async unmaskAnonymousDonation(input: {
      actor: AuthenticatedUser;
      donationId: string;
      requestId?: string;
      ipAddress?: string;
    }): Promise<SafeDonationDto & { donorEmail?: string }> {
      const id = parseId(input.donationId, "donationId");
      const doc = await Donation.findById(id).lean();
      if (!doc) {
        throw ApiError.notFound("Donation not found");
      }
      const donor = await User.findById(doc.donorUserId)
        .select("fullName email")
        .lean();

      await recordAuditLog({
        actor: input.actor,
        ngoProfileId: doc.ngoProfileId,
        action: "DONATION_IDENTITY_UNMASKED",
        entityType: "Donation",
        entityId: doc._id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return {
        ...toSafeDonationDto(
          doc as unknown as IDonation & { _id: Types.ObjectId },
          { actor: input.actor },
          donor?.fullName
        ),
        ...(donor?.email ? { donorEmail: donor.email } : {}),
      };
    },

    // --- Contributions ---

    async createContribution(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      dto: CreateContributionDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<SafeContributionDto> {
      const actorObjId = parseId(input.actor.id, "actor userId");
      const reqObjId = parseId(input.dto.requirementId, "requirementId");

      const requirement = await NGORequirement.findOne(
        withTenantFilter(input.scope, { _id: reqObjId })
      )
        .select("_id unit status")
        .lean();
      if (!requirement) {
        throw ApiError.notFound("NGO requirement not found");
      }

      if (input.dto.contributionType === "IN_KIND") {
        if (normalizeUnit(input.dto.unit) !== normalizeUnit(requirement.unit)) {
          throw ApiError.badRequest(
            `Unit mismatch: expected '${requirement.unit}'`,
            ERROR_CODES.VALIDATION_ERROR
          );
        }
      }

      let donationObjId: Types.ObjectId | undefined;
      if (input.dto.contributionType === "MONETARY_SANDBOX") {
        donationObjId = parseId(input.dto.donationId!, "donationId");
        const donation = await Donation.findOne(
          withTenantFilter(input.scope, {
            _id: donationObjId,
            status: "SUCCEEDED",
          })
        )
          .select("_id donorUserId")
          .lean();
        if (!donation) {
          throw ApiError.notFound(
            "Valid SUCCEEDED sandbox donation not found for this NGO"
          );
        }
      }

      try {
        const created = await Contribution.create({
          requirementId: reqObjId,
          ngoProfileId: input.scope.ngoProfileId,
          contributorUserId: actorObjId,
          contributionType: input.dto.contributionType,
          quantity: input.dto.quantity,
          unit: normalizeUnit(input.dto.unit),
          ...(donationObjId ? { donationId: donationObjId } : {}),
          contributionDate: nowFn(),
          status:
            input.dto.contributionType === "MONETARY_SANDBOX"
              ? "DELIVERED"
              : "PLEDGED",
          isAnonymous: input.dto.isAnonymous,
          ...(input.dto.notes ? { notes: input.dto.notes } : {}),
        });

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "CONTRIBUTION_CREATED",
          entityType: "Contribution",
          entityId: created._id,
          metadata: {
            requirementId: reqObjId.toHexString(),
            contributionType: input.dto.contributionType,
            quantity: input.dto.quantity,
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
        });

        return toSafeContributionDto(
          created.toObject() as unknown as IContribution & {
            _id: Types.ObjectId;
          },
          { actor: input.actor },
          input.actor.fullName
        );
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw ApiError.conflict(
            "This donation is already linked to a contribution",
            ERROR_CODES.DUPLICATE_KEY
          );
        }
        throw err;
      }
    },

    async listTenantContributions(
      actor: AuthenticatedUser,
      scope: TenantScope,
      pagination: ParsedPagination,
      filters: {
        requirementId?: string;
        status?: ContributionStatus;
        contributionType?: ContributionType;
      } = {},
      tenantContext?: AuthorizationContext["tenantContext"]
    ): Promise<PaginatedResult<SafeContributionDto>> {
      const filter: Record<string, unknown> = {};
      if (filters.requirementId && isValidObjectIdString(filters.requirementId)) {
        filter.requirementId = new Types.ObjectId(filters.requirementId);
      }
      if (filters.status) filter.status = filters.status;
      if (filters.contributionType) {
        filter.contributionType = filters.contributionType;
      }

      const scoped = withTenantFilter(scope, filter);
      const viewerContext: AuthorizationContext = { actor, tenantContext };

      const [rows, total] = await Promise.all([
        Contribution.find(scoped)
          .sort(pagination.sort)
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean(),
        Contribution.countDocuments(scoped),
      ]);

      // Batched enrichment: requirement names, non-anonymous contributor names, linked donation summaries.
      const reqIds = Array.from(
        new Set(rows.map((r) => r.requirementId.toString()))
      );
      const nonAnonContributorIds = Array.from(
        new Set(
          rows
            .filter((r) => !r.isAnonymous)
            .map((r) => r.contributorUserId.toString())
        )
      );
      const donationIds = Array.from(
        new Set(
          rows
            .map((r) => r.donationId?.toString())
            .filter((v): v is string => Boolean(v))
        )
      );

      const [requirements, contributors, donations] = await Promise.all([
        reqIds.length > 0
          ? NGORequirement.find(
              withTenantFilter(scope, { _id: { $in: reqIds } })
            )
              .select("resourceName")
              .lean()
          : [],
        nonAnonContributorIds.length > 0
          ? User.find({ _id: { $in: nonAnonContributorIds }, isDeleted: false })
              .select("fullName")
              .lean()
          : [],
        donationIds.length > 0
          ? Donation.find(
              withTenantFilter(scope, { _id: { $in: donationIds } })
            )
              .select("amountMinor currency status sandboxTransactionRef isSandbox")
              .lean()
          : [],
      ]);

      const reqMap = new Map(
        requirements.map((r) => [r._id.toString(), r.resourceName])
      );
      const contributorMap = new Map(
        contributors.map((u) => [u._id.toString(), u.fullName])
      );
      const donationMap = new Map<string, LinkedDonationSummaryDto>(
        donations.map((d) => [
          d._id.toString(),
          {
            id: d._id.toString(),
            amountMinor: d.amountMinor,
            currency: d.currency,
            status: d.status,
            sandboxTransactionRef: d.sandboxTransactionRef,
            isSandbox: true,
          },
        ])
      );

      return buildPaginatedResult(
        rows.map((r) => {
          const base = toSafeContributionDto(
            r as unknown as IContribution & { _id: Types.ObjectId },
            viewerContext,
            r.isAnonymous
              ? undefined
              : contributorMap.get(r.contributorUserId.toString())
          );
          const requirementName = reqMap.get(r.requirementId.toString());
          const donation = r.donationId
            ? donationMap.get(r.donationId.toString())
            : undefined;
          return {
            ...base,
            ...(requirementName ? { requirementName } : {}),
            ...(donation ? { donation } : {}),
          };
        }),
        total,
        pagination.page,
        pagination.limit
      );
    },

    /**
     * Tenant-scoped, transaction-safe contribution status transition.
     * Enforces:
     * - PLEDGED -> IN_TRANSIT | CANCELLED
     * - IN_TRANSIT -> DELIVERED | CANCELLED
     * - DELIVERED -> CANCELLED (IN_KIND only, and ONLY if no PENDING/VERIFIED fulfillment links to it)
     * - VERIFIED / CANCELLED are terminal
     * - VERIFIED cannot be set here (reserved for independent Stage 4 moderation verification)
     */
    async updateContributionStatus(input: {
      actor: AuthenticatedUser;
      scope: TenantScope;
      contributionId: string;
      dto: UpdateContributionStatusDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<SafeContributionDto> {
      const contribObjId = parseId(input.contributionId, "contributionId");

      const tx = await runInTransaction(startSession, async (session) => {
        const current = await Contribution.findOne(
          withTenantFilter(input.scope, { _id: contribObjId })
        )
          .session(session)
          .lean();

        if (!current) {
          throw ApiError.notFound("Contribution not found");
        }

        const allowedTargets = ALLOWED_CONTRIBUTION_TRANSITIONS[current.status];
        if (!allowedTargets.includes(input.dto.status)) {
          throw ApiError.conflict(
            `Invalid contribution transition: ${current.status} -> ${input.dto.status}`,
            ERROR_CODES.CONFLICT
          );
        }

        if (current.status === "DELIVERED" && input.dto.status === "CANCELLED") {
          if (current.contributionType === "MONETARY_SANDBOX") {
            throw ApiError.conflict(
              "MONETARY_SANDBOX contributions cannot be cancelled directly; use moderation donation reversal instead",
              ERROR_CODES.CONFLICT
            );
          }
          const linkedActiveFulfillment = await RequirementFulfillment.exists(
            withTenantFilter(input.scope, {
              contributionId: contribObjId,
              verificationStatus: { $in: ["PENDING", "VERIFIED", "DISPUTED"] },
            })
          ).session(session);
          if (linkedActiveFulfillment) {
            throw ApiError.conflict(
              "Cannot cancel a contribution that has a PENDING, VERIFIED, or DISPUTED fulfillment",
              ERROR_CODES.CONFLICT
            );
          }
        }

        const updated = await Contribution.findOneAndUpdate(
          withTenantFilter(input.scope, {
            _id: contribObjId,
            status: current.status,
          }),
          {
            $set: {
              status: input.dto.status,
              ...(input.dto.reason ? { notes: input.dto.reason } : {}),
            },
          },
          { returnDocument: "after", session, runValidators: true }
        ).lean();

        if (!updated) {
          throw ApiError.conflict(
            "Contribution status changed concurrently; please reload and retry",
            ERROR_CODES.CONFLICT
          );
        }

        await recordAuditLog({
          actor: input.actor,
          ngoProfileId: input.scope.ngoProfileId,
          action: "CONTRIBUTION_STATUS_UPDATED",
          entityType: "Contribution",
          entityId: contribObjId,
          metadata: {
            fromStatus: current.status,
            toStatus: input.dto.status,
            contributionType: current.contributionType,
            ...(input.dto.reason ? { reason: input.dto.reason } : {}),
          },
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          session,
        });

        return updated as unknown as IContribution & { _id: Types.ObjectId };
      });

      const [reqDoc, contributorDoc, donationDoc] = await Promise.all([
        NGORequirement.findOne(
          withTenantFilter(input.scope, { _id: tx.value.requirementId })
        )
          .select("resourceName")
          .lean(),
        !tx.value.isAnonymous
          ? User.findOne({ _id: tx.value.contributorUserId, isDeleted: false })
              .select("fullName")
              .lean()
          : null,
        tx.value.donationId
          ? Donation.findOne(
              withTenantFilter(input.scope, { _id: tx.value.donationId })
            )
              .select("amountMinor currency status sandboxTransactionRef isSandbox")
              .lean()
          : null,
      ]);

      return {
        ...toSafeContributionDto(
          tx.value,
          { actor: input.actor },
          contributorDoc?.fullName
        ),
        ...(reqDoc ? { requirementName: reqDoc.resourceName } : {}),
        ...(donationDoc
          ? {
              donation: {
                id: donationDoc._id.toString(),
                amountMinor: donationDoc.amountMinor,
                currency: donationDoc.currency,
                status: donationDoc.status,
                sandboxTransactionRef: donationDoc.sandboxTransactionRef,
                isSandbox: true,
              },
            }
          : {}),
      };
    },

    /**
     * Minimal non-PII eligible sandbox donation options for contribution linking.
     * Guarded by FULFILLMENT_MANAGE_TENANT so COORDINATOR can link donations
     * without receiving broader DONATION_READ_TENANT access.
     */
    async listEligibleDonationOptions(scope: TenantScope) {
      const linkedRows = await Contribution.find(
        withTenantFilter(scope, { donationId: { $type: "objectId" } })
      )
        .select("donationId")
        .lean();
      const linkedIds = linkedRows
        .map((r) => r.donationId)
        .filter((v): v is Types.ObjectId => Boolean(v));

      const query: Record<string, unknown> = withTenantFilter(scope, {
        status: "SUCCEEDED",
        ...(linkedIds.length > 0 ? { _id: { $nin: linkedIds } } : {}),
      });

      const donations = await Donation.find(query)
        .select("_id campaignId sandboxTransactionRef amountMinor currency donationDate")
        .sort({ donationDate: -1 })
        .limit(100)
        .lean();

      const campIds = Array.from(
        new Set(donations.map((d) => d.campaignId.toString()))
      );
      const campaigns =
        campIds.length > 0
          ? await Campaign.find({ _id: { $in: campIds } })
              .select("title")
              .lean()
          : [];
      const campMap = new Map(campaigns.map((c) => [c._id.toString(), c.title]));

      return donations.map((d) => ({
        id: d._id.toString(),
        sandboxTransactionRef: d.sandboxTransactionRef,
        amountMinor: d.amountMinor,
        currency: d.currency,
        donationDate: d.donationDate,
        campaignTitle: campMap.get(d.campaignId.toString()) ?? "Campaign",
      }));
    },
  };
}

export type DonationService = ReturnType<typeof createDonationService>;
