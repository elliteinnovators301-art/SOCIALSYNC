import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createResourceController } from "../controllers/resource.controller";
import { requirePermission } from "../middleware/requirePermission";
import { requireSystemRole } from "../middleware/requireSystemRole";
import { requireVerifiedNgo } from "../middleware/requireVerifiedNgo";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import {
  createResourceService,
  type ResourceService,
} from "../services/resource.service";
import { ngoIdParamSchema } from "../validators/ngo.validators";
import {
  confirmTransferSchema,
  createFulfillmentSchema,
  createRequirementSchema,
  createResourceListingSchema,
  createResourceRequestSchema,
  decideResourceRequestSchema,
  fulfillmentIdParamSchema,
  listListingsQuerySchema,
  listModerationFulfillmentsQuerySchema,
  listRequirementsQuerySchema,
  listResourceRequestsQuerySchema,
  listTenantFulfillmentsQuerySchema,
  listTransfersQuerySchema,
  ngoListingParamsSchema,
  ngoRequestParamsSchema,
  ngoRequirementParamsSchema,
  ngoTransferParamsSchema,
  updateRequirementSchema,
  updateResourceListingSchema,
  updateTransferStatusSchema,
  verifyFulfillmentSchema,
} from "../validators/resource.validators";

export interface CreateResourceRouterOptions {
  authenticate: RequestHandler;
  resourceService?: ResourceService;
  resolveTenantContext?: RequestHandler;
}

export function createResourceRouter(
  options: CreateResourceRouterOptions
): Router {
  const router = Router();
  const resourceService = options.resourceService ?? createResourceService();
  const controller = createResourceController(resourceService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // Public discovery
  router.get(
    "/requirements",
    validateRequest({ query: listRequirementsQuerySchema }),
    controller.listPublicRequirements
  );
  router.get(
    "/resource-listings",
    validateRequest({ query: listListingsQuerySchema }),
    controller.listPublicListings
  );

  // Tenant NGORequirement routes
  router.post(
    "/ngos/:ngoId/requirements",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.REQUIREMENT_MANAGE_TENANT, "NGO"),
    validateRequest({ params: ngoIdParamSchema, body: createRequirementSchema }),
    controller.createRequirement
  );
  router.get(
    "/ngos/:ngoId/requirements",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.REQUIREMENT_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listRequirementsQuerySchema,
    }),
    controller.listTenantRequirements
  );
  router.get(
    "/ngos/:ngoId/requirements/eligible-options",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.FULFILLMENT_MANAGE_TENANT, "NGO"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.listEligibleRequirementOptions
  );
  router.patch(
    "/ngos/:ngoId/requirements/:requirementId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.REQUIREMENT_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoRequirementParamsSchema,
      body: updateRequirementSchema,
    }),
    controller.updateRequirement
  );

  // Tenant ResourceListing routes
  router.post(
    "/ngos/:ngoId/resource-listings",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.LISTING_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: createResourceListingSchema,
    }),
    controller.createListing
  );
  router.get(
    "/ngos/:ngoId/resource-listings",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.LISTING_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listListingsQuerySchema,
    }),
    controller.listTenantListings
  );
  router.patch(
    "/ngos/:ngoId/resource-listings/:listingId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.LISTING_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoListingParamsSchema,
      body: updateResourceListingSchema,
    }),
    controller.updateListing
  );

  // Dual-tenant ResourceRequest routes
  router.post(
    "/ngos/:ngoId/resource-requests",
    options.authenticate,
    resolveTenant,
    requireVerifiedNgo,
    requirePermission(PERMISSIONS.RESOURCE_REQUEST_CREATE, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: createResourceRequestSchema,
    }),
    controller.createRequest
  );
  router.get(
    "/ngos/:ngoId/resource-requests",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.RESOURCE_REQUEST_READ_PARTICIPANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listResourceRequestsQuerySchema,
    }),
    controller.listRequests
  );
  router.post(
    "/ngos/:ngoId/resource-requests/:requestId/decide",
    options.authenticate,
    resolveTenant,
    requireVerifiedNgo,
    requirePermission(PERMISSIONS.RESOURCE_REQUEST_DECIDE_OWNER, "NGO"),
    validateRequest({
      params: ngoRequestParamsSchema,
      body: decideResourceRequestSchema,
    }),
    controller.decideRequest
  );
  router.post(
    "/ngos/:ngoId/resource-requests/:requestId/cancel",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.RESOURCE_REQUEST_CANCEL_REQUESTER, "NGO"),
    validateRequest({ params: ngoRequestParamsSchema }),
    controller.cancelRequest
  );

  // Dual-tenant ResourceTransfer routes
  router.get(
    "/ngos/:ngoId/resource-transfers",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.RESOURCE_REQUEST_READ_PARTICIPANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listTransfersQuerySchema,
    }),
    controller.listTransfers
  );
  router.post(
    "/ngos/:ngoId/resource-transfers/:transferId/status",
    options.authenticate,
    resolveTenant,
    requireVerifiedNgo,
    requirePermission(PERMISSIONS.RESOURCE_TRANSFER_UPDATE_SOURCE, "NGO"),
    validateRequest({
      params: ngoTransferParamsSchema,
      body: updateTransferStatusSchema,
    }),
    controller.updateTransferStatus
  );
  router.post(
    "/ngos/:ngoId/resource-transfers/:transferId/confirm",
    options.authenticate,
    resolveTenant,
    requireVerifiedNgo,
    requirePermission(PERMISSIONS.RESOURCE_TRANSFER_CONFIRM_RECEIVER, "NGO"),
    validateRequest({
      params: ngoTransferParamsSchema,
      body: confirmTransferSchema,
    }),
    controller.confirmTransfer
  );

  // Fulfillments
  router.get(
    "/ngos/:ngoId/fulfillments",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.FULFILLMENT_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listTenantFulfillmentsQuerySchema,
    }),
    controller.listTenantFulfillments
  );
  router.post(
    "/ngos/:ngoId/requirements/:requirementId/fulfillments",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.FULFILLMENT_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoRequirementParamsSchema,
      body: createFulfillmentSchema,
    }),
    controller.createFulfillment
  );
  router.get(
    "/moderation/fulfillments",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.FULFILLMENT_VERIFY, "PLATFORM"),
    validateRequest({ query: listModerationFulfillmentsQuerySchema }),
    controller.listModerationFulfillments
  );
  router.post(
    "/moderation/fulfillments/:fulfillmentId/verify",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.FULFILLMENT_VERIFY, "PLATFORM"),
    validateRequest({
      params: fulfillmentIdParamSchema,
      body: verifyFulfillmentSchema,
    }),
    controller.verifyFulfillment
  );

  return router;
}
