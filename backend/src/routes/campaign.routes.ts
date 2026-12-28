import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createCampaignController } from "../controllers/campaign.controller";
import { requirePermission } from "../middleware/requirePermission";
import { requireSystemRole } from "../middleware/requireSystemRole";
import { requireVerifiedNgo } from "../middleware/requireVerifiedNgo";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import {
  createCampaignService,
  type CampaignService,
} from "../services/campaign.service";
import {
  campaignIdParamSchema,
  closeCampaignSchema,
  createCampaignSchema,
  createCampaignUpdateSchema,
  listPublicCampaignsQuerySchema,
  listTenantCampaignsQuerySchema,
  moderateCampaignSchema,
  ngoCampaignParamsSchema,
  updateCampaignSchema,
} from "../validators/campaign.validators";
import { ngoIdParamSchema } from "../validators/ngo.validators";

export interface CreateCampaignRouterOptions {
  authenticate: RequestHandler;
  campaignService?: CampaignService;
  resolveTenantContext?: RequestHandler;
}

export function createCampaignRouter(
  options: CreateCampaignRouterOptions
): Router {
  const router = Router();
  const campaignService = options.campaignService ?? createCampaignService();
  const controller = createCampaignController(campaignService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // Public discovery (APPROVED / ACTIVE / COMPLETED only)
  router.get(
    "/campaigns",
    validateRequest({ query: listPublicCampaignsQuerySchema }),
    controller.listPublic
  );
  router.get(
    "/campaigns/:campaignId",
    validateRequest({ params: campaignIdParamSchema }),
    controller.getPublic
  );

  // Tenant-scoped campaign management
  router.post(
    "/ngos/:ngoId/campaigns",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CAMPAIGN_CREATE, "NGO"),
    validateRequest({ params: ngoIdParamSchema, body: createCampaignSchema }),
    controller.create
  );

  router.get(
    "/ngos/:ngoId/campaigns",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CAMPAIGN_READ_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listTenantCampaignsQuerySchema,
    }),
    controller.listTenant
  );

  router.get(
    "/ngos/:ngoId/campaigns/:campaignId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CAMPAIGN_READ_TENANT, "NGO"),
    validateRequest({ params: ngoCampaignParamsSchema }),
    controller.getTenant
  );

  router.patch(
    "/ngos/:ngoId/campaigns/:campaignId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CAMPAIGN_UPDATE, "NGO"),
    validateRequest({
      params: ngoCampaignParamsSchema,
      body: updateCampaignSchema,
    }),
    controller.updateTenant
  );

  // Verified-only operations (C-02 Option A)
  router.post(
    "/ngos/:ngoId/campaigns/:campaignId/submit",
    options.authenticate,
    resolveTenant,
    requireVerifiedNgo,
    requirePermission(PERMISSIONS.CAMPAIGN_SUBMIT, "NGO"),
    validateRequest({ params: ngoCampaignParamsSchema }),
    controller.submit
  );

  router.post(
    "/ngos/:ngoId/campaigns/:campaignId/publish",
    options.authenticate,
    resolveTenant,
    requireVerifiedNgo,
    requirePermission(PERMISSIONS.CAMPAIGN_UPDATE, "NGO"),
    validateRequest({ params: ngoCampaignParamsSchema }),
    controller.publish
  );

  router.post(
    "/ngos/:ngoId/campaigns/:campaignId/close",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CAMPAIGN_CANCEL, "NGO"),
    validateRequest({
      params: ngoCampaignParamsSchema,
      body: closeCampaignSchema,
    }),
    controller.close
  );

  router.post(
    "/ngos/:ngoId/campaigns/:campaignId/updates",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CAMPAIGN_UPDATE_CREATE, "NGO"),
    validateRequest({
      params: ngoCampaignParamsSchema,
      body: createCampaignUpdateSchema,
    }),
    controller.createUpdate
  );

  // Platform moderation (SoD enforced in service)
  router.get(
    "/moderation/campaigns",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.CAMPAIGN_READ_ANY, "PLATFORM"),
    validateRequest({ query: listTenantCampaignsQuerySchema }),
    controller.listModeration
  );

  router.get(
    "/moderation/campaigns/:campaignId",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.CAMPAIGN_READ_ANY, "PLATFORM"),
    validateRequest({ params: campaignIdParamSchema }),
    controller.getModeration
  );

  router.post(
    "/moderation/campaigns/:campaignId/decide",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.CAMPAIGN_MODERATE, "PLATFORM"),
    validateRequest({
      params: campaignIdParamSchema,
      body: moderateCampaignSchema,
    }),
    controller.moderate
  );

  return router;
}
