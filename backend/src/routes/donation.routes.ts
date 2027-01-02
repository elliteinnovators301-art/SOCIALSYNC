import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createDonationController } from "../controllers/donation.controller";
import { requirePermission } from "../middleware/requirePermission";
import { requireSystemRole } from "../middleware/requireSystemRole";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import {
  createDonationService,
  type DonationService,
} from "../services/donation.service";
import { campaignIdParamSchema } from "../validators/campaign.validators";
import {
  createContributionSchema,
  createSandboxDonationSchema,
  donationIdParamSchema,
  listMyDonationsQuerySchema,
  listTenantContributionsQuerySchema,
  listTenantDonationsQuerySchema,
  ngoContributionParamsSchema,
  ngoDonationParamsSchema,
  reverseDonationSchema,
  updateContributionStatusSchema,
} from "../validators/donation.validators";
import { ngoIdParamSchema } from "../validators/ngo.validators";

export interface CreateDonationRouterOptions {
  authenticate: RequestHandler;
  donationService?: DonationService;
  resolveTenantContext?: RequestHandler;
}

export function createDonationRouter(
  options: CreateDonationRouterOptions
): Router {
  const router = Router();
  const donationService = options.donationService ?? createDonationService();
  const controller = createDonationController(donationService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // Donor SELF-scoped routes (sandbox only — no real payment gateway)
  router.post(
    "/campaigns/:campaignId/donations",
    options.authenticate,
    requirePermission(PERMISSIONS.DONATION_CREATE, "SELF"),
    validateRequest({
      params: campaignIdParamSchema,
      body: createSandboxDonationSchema,
    }),
    controller.createSandboxDonation
  );

  // Registered strictly BEFORE /donations/:donationId to prevent route-matching conflicts.
  router.get(
    "/donations/me/summary",
    options.authenticate,
    requirePermission(PERMISSIONS.DONATION_READ_SELF, "SELF"),
    controller.getMyDonationSummary
  );

  router.get(
    "/donations/me",
    options.authenticate,
    requirePermission(PERMISSIONS.DONATION_READ_SELF, "SELF"),
    validateRequest({ query: listMyDonationsQuerySchema }),
    controller.listMyDonations
  );

  // Registered strictly AFTER /donations/me to prevent route-matching conflicts.
  router.get(
    "/donations/:donationId",
    options.authenticate,
    requirePermission(PERMISSIONS.DONATION_READ_SELF, "SELF"),
    validateRequest({ params: donationIdParamSchema }),
    controller.getMyDonation
  );

  // Tenant-scoped donation reads (anonymous donor identities masked)
  router.get(
    "/ngos/:ngoId/donations/eligible-options",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.FULFILLMENT_MANAGE_TENANT, "NGO"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.listEligibleDonationOptions
  );

  router.get(
    "/ngos/:ngoId/donations",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.DONATION_READ_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listTenantDonationsQuerySchema,
    }),
    controller.listTenantDonations
  );

  router.get(
    "/ngos/:ngoId/donations/:donationId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.DONATION_READ_TENANT, "NGO"),
    validateRequest({ params: ngoDonationParamsSchema }),
    controller.getTenantDonation
  );

  // Platform moderation/admin: donation reversal & audited anonymous unmask
  router.post(
    "/moderation/donations/:donationId/reverse",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.DONATION_REVERSE, "PLATFORM"),
    validateRequest({
      params: donationIdParamSchema,
      body: reverseDonationSchema,
    }),
    controller.reverseDonation
  );

  router.get(
    "/moderation/donations/:donationId/unmask",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN"),
    requirePermission(PERMISSIONS.DONATION_READ_ANONYMOUS_IDENTITY, "PLATFORM"),
    validateRequest({ params: donationIdParamSchema }),
    controller.unmaskDonation
  );

  // Tenant-scoped contributions
  router.post(
    "/ngos/:ngoId/contributions",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.FULFILLMENT_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: createContributionSchema,
    }),
    controller.createContribution
  );

  router.get(
    "/ngos/:ngoId/contributions",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CONTRIBUTION_READ_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listTenantContributionsQuerySchema,
    }),
    controller.listTenantContributions
  );

  router.patch(
    "/ngos/:ngoId/contributions/:contributionId/status",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.FULFILLMENT_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoContributionParamsSchema,
      body: updateContributionStatusSchema,
    }),
    controller.updateContributionStatus
  );

  return router;
}
