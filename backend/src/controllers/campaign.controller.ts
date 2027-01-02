import type { NextFunction, Request, Response } from "express";
import type { CampaignCategory, CampaignStatus } from "../constants/enums";
import { HTTP_STATUS } from "../constants/httpStatus";
import type { CampaignService } from "../services/campaign.service";
import { parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  CloseCampaignDto,
  CreateCampaignDto,
  CreateCampaignUpdateDto,
  ModerateCampaignDto,
  UpdateCampaignDto,
} from "../validators/campaign.validators";

export function createCampaignController(campaignService: CampaignService) {
  return {
    async listPublic(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "endDate", "totalRaisedMinor", "goalAmountMinor"],
          "createdAt",
          "desc"
        );
        const result = await campaignService.listPublicCampaigns(pagination, {
          category:
            typeof req.query.category === "string"
              ? (req.query.category as CampaignCategory)
              : undefined,
          city: typeof req.query.city === "string" ? req.query.city : undefined,
          search:
            typeof req.query.search === "string" ? req.query.search : undefined,
          ngoProfileId:
            typeof req.query.ngoProfileId === "string"
              ? req.query.ngoProfileId
              : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaigns retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getPublic(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await campaignService.getPublicCampaignById(
          String(req.params.campaignId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const campaign = await campaignService.createCampaign({
          actor: req.user!,
          scope,
          dto: req.body as CreateCampaignDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Campaign draft created",
          requestId: req.requestId,
          data: { campaign },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenant(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "endDate", "status", "totalRaisedMinor"],
          "createdAt",
          "desc"
        );
        const result = await campaignService.listTenantCampaigns(scope, pagination, {
          status:
            typeof req.query.status === "string"
              ? (req.query.status as CampaignStatus)
              : undefined,
          category:
            typeof req.query.category === "string"
              ? (req.query.category as CampaignCategory)
              : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO campaigns retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getTenant(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const result = await campaignService.getTenantCampaignById(
          scope,
          String(req.params.campaignId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO campaign retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateTenant(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const campaign = await campaignService.updateTenantCampaign({
          actor: req.user!,
          scope,
          campaignId: String(req.params.campaignId),
          dto: req.body as UpdateCampaignDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign updated",
          requestId: req.requestId,
          data: { campaign },
        });
      } catch (err) {
        next(err);
      }
    },

    async submit(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const campaign = await campaignService.submitCampaign({
          actor: req.user!,
          scope,
          campaignId: String(req.params.campaignId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign submitted for moderation",
          requestId: req.requestId,
          data: { campaign },
        });
      } catch (err) {
        next(err);
      }
    },

    async publish(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const campaign = await campaignService.publishCampaign({
          actor: req.user!,
          scope,
          campaignId: String(req.params.campaignId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign published",
          requestId: req.requestId,
          data: { campaign },
        });
      } catch (err) {
        next(err);
      }
    },

    async close(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const campaign = await campaignService.closeCampaign({
          actor: req.user!,
          scope,
          campaignId: String(req.params.campaignId),
          dto: req.body as CloseCampaignDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign status updated",
          requestId: req.requestId,
          data: { campaign },
        });
      } catch (err) {
        next(err);
      }
    },

    async createUpdate(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const update = await campaignService.createCampaignUpdate({
          actor: req.user!,
          scope,
          campaignId: String(req.params.campaignId),
          dto: req.body as CreateCampaignUpdateDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Campaign update published",
          requestId: req.requestId,
          data: { update },
        });
      } catch (err) {
        next(err);
      }
    },

    async listModeration(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "submittedAt", "status"],
          "createdAt",
          "desc"
        );
        const result = await campaignService.listModerationCampaigns(pagination, {
          status:
            typeof req.query.status === "string"
              ? (req.query.status as CampaignStatus)
              : undefined,
          category:
            typeof req.query.category === "string"
              ? (req.query.category as CampaignCategory)
              : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaigns retrieved for moderation",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getModeration(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await campaignService.getModerationCampaignById(
          req.user!,
          String(req.params.campaignId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign retrieved for moderation review",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async moderate(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const campaign = await campaignService.moderateCampaign({
          actor: req.user!,
          campaignId: String(req.params.campaignId),
          dto: req.body as ModerateCampaignDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign moderation decision recorded",
          requestId: req.requestId,
          data: { campaign },
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
