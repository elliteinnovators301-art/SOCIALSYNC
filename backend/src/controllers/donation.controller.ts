import type { NextFunction, Request, Response } from "express";
import type {
  ContributionStatus,
  ContributionType,
  DonationStatus,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { DonationService } from "../services/donation.service";
import { ApiError } from "../utils/ApiError";
import { parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  CreateContributionDto,
  CreateSandboxDonationDto,
  ReverseDonationDto,
  UpdateContributionStatusDto,
} from "../validators/donation.validators";

export function createDonationController(donationService: DonationService) {
  return {
    async createSandboxDonation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const dto = req.body as CreateSandboxDonationDto;
        const headerKey =
          typeof req.headers["idempotency-key"] === "string"
            ? req.headers["idempotency-key"]
            : undefined;
        const idempotencyKey = headerKey ?? dto.idempotencyKey;
        if (!idempotencyKey) {
          throw ApiError.badRequest(
            "Idempotency-Key header or idempotencyKey body field is required",
            ERROR_CODES.VALIDATION_ERROR
          );
        }

        const result = await donationService.createSandboxDonation({
          actor: req.user!,
          campaignId: String(req.params.campaignId),
          idempotencyKey,
          dto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });

        res
          .status(result.replayed ? HTTP_STATUS.OK : HTTP_STATUS.CREATED)
          .json({
            success: true,
            message: result.replayed
              ? "Existing sandbox donation returned (idempotent replay)"
              : "Sandbox donation processed",
            requestId: req.requestId,
            data: result,
          });
      } catch (err) {
        next(err);
      }
    },

    async listMyDonations(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["donationDate", "amountMinor", "status"],
          "donationDate",
          "desc"
        );
        const rawFrom =
          typeof req.query.fromDate === "string" ? new Date(req.query.fromDate) : undefined;
        const rawTo =
          typeof req.query.toDate === "string" ? new Date(req.query.toDate) : undefined;
        const result = await donationService.listMyDonations(
          req.user!,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as DonationStatus)
                : undefined,
            campaignId:
              typeof req.query.campaignId === "string"
                ? req.query.campaignId
                : undefined,
            fromDate:
              rawFrom && !Number.isNaN(rawFrom.getTime()) ? rawFrom : undefined,
            toDate: rawTo && !Number.isNaN(rawTo.getTime()) ? rawTo : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Your donations retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getMyDonationSummary(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const summary = await donationService.getMyDonationSummary(req.user!);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Your donation summary retrieved",
          requestId: req.requestId,
          data: { summary },
        });
      } catch (err) {
        next(err);
      }
    },

    async getMyDonation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const donation = await donationService.getMyDonationById(
          req.user!,
          String(req.params.donationId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Donation details retrieved",
          requestId: req.requestId,
          data: { donation },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantDonations(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["donationDate", "amountMinor", "status"],
          "donationDate",
          "desc"
        );
        const result = await donationService.listTenantDonations(
          req.user!,
          scope,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as DonationStatus)
                : undefined,
            campaignId:
              typeof req.query.campaignId === "string"
                ? req.query.campaignId
                : undefined,
          },
          req.tenantContext
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO donations retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getTenantDonation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const donation = await donationService.getTenantDonationById(
          req.user!,
          scope,
          String(req.params.donationId),
          req.tenantContext
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Donation retrieved",
          requestId: req.requestId,
          data: { donation },
        });
      } catch (err) {
        next(err);
      }
    },

    async reverseDonation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const donation = await donationService.reverseDonation({
          actor: req.user!,
          donationId: String(req.params.donationId),
          dto: req.body as ReverseDonationDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Sandbox donation reversed",
          requestId: req.requestId,
          data: { donation },
        });
      } catch (err) {
        next(err);
      }
    },

    async unmaskDonation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const donation = await donationService.unmaskAnonymousDonation({
          actor: req.user!,
          donationId: String(req.params.donationId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Donation donor identity retrieved (audited)",
          requestId: req.requestId,
          data: { donation },
        });
      } catch (err) {
        next(err);
      }
    },

    async listEligibleDonationOptions(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const items = await donationService.listEligibleDonationOptions(scope);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Eligible sandbox donation options retrieved",
          requestId: req.requestId,
          data: { items },
        });
      } catch (err) {
        next(err);
      }
    },

    async createContribution(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const contribution = await donationService.createContribution({
          actor: req.user!,
          scope,
          dto: req.body as CreateContributionDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Contribution recorded",
          requestId: req.requestId,
          data: { contribution },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantContributions(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["contributionDate", "quantity", "status"],
          "contributionDate",
          "desc"
        );
        const result = await donationService.listTenantContributions(
          req.user!,
          scope,
          pagination,
          {
            requirementId:
              typeof req.query.requirementId === "string"
                ? req.query.requirementId
                : undefined,
            status:
              typeof req.query.status === "string"
                ? (req.query.status as ContributionStatus)
                : undefined,
            contributionType:
              typeof req.query.contributionType === "string"
                ? (req.query.contributionType as ContributionType)
                : undefined,
          },
          req.tenantContext
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO contributions retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateContributionStatus(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const contribution = await donationService.updateContributionStatus({
          actor: req.user!,
          scope,
          contributionId: String(req.params.contributionId),
          dto: req.body as UpdateContributionStatusDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Contribution status updated",
          requestId: req.requestId,
          data: { contribution },
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
