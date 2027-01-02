import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createMembershipController } from "../controllers/membership.controller";
import { requirePermission } from "../middleware/requirePermission";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import type { DevEmailOutbox } from "../services/devEmailOutbox";
import {
  createMembershipService,
  type MembershipService,
} from "../services/membership.service";
import { paginationQuerySchema } from "../utils/pagination";
import {
  acceptInvitationSchema,
  createInvitationSchema,
  memberActionReasonSchema,
  ngoInvitationParamsSchema,
  ngoMembershipParamsSchema,
  revokeInvitationSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
} from "../validators/membership.validators";
import { ngoIdParamSchema } from "../validators/ngo.validators";

export interface CreateMembershipRouterOptions {
  authenticate: RequestHandler;
  membershipService?: MembershipService;
  resolveTenantContext?: RequestHandler;
  /** Optional development-only in-memory email outbox (never active in production). */
  devOutbox?: DevEmailOutbox;
}

/**
 * Mounts SELF-scoped and NGO-tenant-scoped membership & invitation routes at `/api/v1`.
 * NOTE: Initial owner bootstrap is intentionally NOT exposed on any HTTP route (FIN-02).
 */
export function createMembershipRouter(
  options: CreateMembershipRouterOptions
): Router {
  const router = Router();
  const membershipService =
    options.membershipService ??
    createMembershipService({
      ...(options.devOutbox ? { devOutbox: options.devOutbox } : {}),
    });
  const controller = createMembershipController(membershipService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // SELF-scoped routes
  router.get(
    "/me/memberships",
    options.authenticate,
    controller.listMyMemberships
  );

  router.post(
    "/invitations/accept",
    options.authenticate,
    requirePermission(PERMISSIONS.INVITATION_ACCEPT_SELF, "SELF"),
    validateRequest({ body: acceptInvitationSchema }),
    controller.acceptInvitation
  );

  // Tenant-scoped member routes (404 for non-members/suspended/revoked/missing NGO)
  router.get(
    "/ngos/:ngoId/members",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.MEMBER_READ, "NGO"),
    validateRequest({ params: ngoIdParamSchema, query: paginationQuerySchema }),
    controller.listNgoMembers
  );

  router.patch(
    "/ngos/:ngoId/members/:membershipId/role",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.MEMBER_UPDATE_ROLE, "NGO"),
    validateRequest({
      params: ngoMembershipParamsSchema,
      body: updateMemberRoleSchema,
    }),
    controller.updateMemberRole
  );

  router.post(
    "/ngos/:ngoId/members/:membershipId/suspend",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.MEMBER_REMOVE, "NGO"),
    validateRequest({
      params: ngoMembershipParamsSchema,
      body: memberActionReasonSchema,
    }),
    controller.suspendMember
  );

  router.delete(
    "/ngos/:ngoId/members/:membershipId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.MEMBER_REMOVE, "NGO"),
    validateRequest({
      params: ngoMembershipParamsSchema,
      body: memberActionReasonSchema,
    }),
    controller.revokeMember
  );

  router.post(
    "/ngos/:ngoId/ownership/transfer",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.MEMBER_TRANSFER_OWNERSHIP, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: transferOwnershipSchema,
    }),
    controller.transferOwnership
  );

  // Tenant-scoped invitation routes
  router.get(
    "/ngos/:ngoId/invitations",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.INVITATION_READ, "NGO"),
    validateRequest({ params: ngoIdParamSchema, query: paginationQuerySchema }),
    controller.listInvitations
  );

  router.post(
    "/ngos/:ngoId/invitations",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.INVITATION_CREATE, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: createInvitationSchema,
    }),
    controller.createInvitation
  );

  router.post(
    "/ngos/:ngoId/invitations/:invitationId/reissue",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.INVITATION_CREATE, "NGO"),
    validateRequest({ params: ngoInvitationParamsSchema }),
    controller.reissueInvitation
  );

  router.post(
    "/ngos/:ngoId/invitations/:invitationId/revoke",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.INVITATION_REVOKE, "NGO"),
    validateRequest({
      params: ngoInvitationParamsSchema,
      body: revokeInvitationSchema,
    }),
    controller.revokeInvitation
  );

  return router;
}
