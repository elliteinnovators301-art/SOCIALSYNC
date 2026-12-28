import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createNgoController } from "../controllers/ngo.controller";
import { requirePermission } from "../middleware/requirePermission";
import { requireSystemRole } from "../middleware/requireSystemRole";
import { validateRequest } from "../middleware/validate";
import { createNgoService, type NgoService } from "../services/ngo.service";
import {
  adminListUsersQuerySchema,
  auditLogsQuerySchema,
  decideNgoVerificationSchema,
  moderationListNgosQuerySchema,
  ngoIdParamSchema,
  updateUserAccountStatusSchema,
  updateUserPlatformRoleSchema,
  userIdParamSchema,
} from "../validators/ngo.validators";

export interface CreatePlatformRouterOptions {
  authenticate: RequestHandler;
  ngoService?: NgoService;
}

/**
 * Mounts strictly PLATFORM-scoped governance routes at `/api/v1`.
 * - `/moderation/*`: MODERATOR or PLATFORM_ADMIN
 * - `/admin/*`: PLATFORM_ADMIN (or explicit permission)
 */
export function createPlatformRouter(
  options: CreatePlatformRouterOptions
): Router {
  const router = Router();
  const ngoService = options.ngoService ?? createNgoService();
  const controller = createNgoController(ngoService);

  // Moderation: NGO verification
  router.get(
    "/moderation/ngos",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.NGO_READ_TENANT, "PLATFORM"),
    validateRequest({ query: moderationListNgosQuerySchema }),
    controller.listModerationNgos
  );

  router.get(
    "/moderation/ngos/:ngoId",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.NGO_READ_VERIFICATION_DOCS, "PLATFORM"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.getModerationNgo
  );

  router.post(
    "/moderation/ngos/:ngoId/verify",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.NGO_VERIFY, "PLATFORM"),
    validateRequest({
      params: ngoIdParamSchema,
      body: decideNgoVerificationSchema,
    }),
    controller.decideNgoVerification
  );

  // Admin: NGO archive, users, roles, account status, platform audit logs
  router.delete(
    "/admin/ngos/:ngoId",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN"),
    requirePermission(PERMISSIONS.NGO_ARCHIVE, "PLATFORM"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.archiveNgoAsAdmin
  );

  router.get(
    "/admin/users",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.USER_READ_ANY, "PLATFORM"),
    validateRequest({ query: adminListUsersQuerySchema }),
    controller.listAdminUsers
  );

  router.patch(
    "/admin/users/:userId/role",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN"),
    requirePermission(PERMISSIONS.USER_ASSIGN_PLATFORM_ROLE, "PLATFORM"),
    validateRequest({
      params: userIdParamSchema,
      body: updateUserPlatformRoleSchema,
    }),
    controller.updateUserPlatformRole
  );

  router.patch(
    "/admin/users/:userId/status",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.USER_MANAGE_STATUS, "PLATFORM"),
    validateRequest({
      params: userIdParamSchema,
      body: updateUserAccountStatusSchema,
    }),
    controller.updateUserAccountStatus
  );

  router.get(
    "/admin/audit-logs",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.AUDIT_READ_PLATFORM, "PLATFORM"),
    validateRequest({ query: auditLogsQuerySchema }),
    controller.listPlatformAuditLogs
  );

  return router;
}
