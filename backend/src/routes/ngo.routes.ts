import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createNgoController } from "../controllers/ngo.controller";
import { requirePermission } from "../middleware/requirePermission";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import { createNgoService, type NgoService } from "../services/ngo.service";
import {
  auditLogsQuerySchema,
  createNgoSchema,
  ngoIdParamSchema,
  publicListNgosQuerySchema,
  submitVerificationDocsSchema,
  updateNgoSchema,
} from "../validators/ngo.validators";

export interface CreateNgoRouterOptions {
  authenticate: RequestHandler;
  ngoService?: NgoService;
  resolveTenantContext?: RequestHandler;
}

export function createNgoRouter(options: CreateNgoRouterOptions): Router {
  const router = Router();
  const ngoService = options.ngoService ?? createNgoService();
  const controller = createNgoController(ngoService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // Public discovery — VERIFIED and non-deleted NGOs only.
  router.get(
    "/",
    validateRequest({ query: publicListNgosQuerySchema }),
    controller.listPublicNgos
  );

  // Authenticated NGO creation (SELF-scoped; atomically bootstraps NGO_OWNER).
  router.post(
    "/",
    options.authenticate,
    requirePermission(PERMISSIONS.NGO_CREATE, "SELF"),
    validateRequest({ body: createNgoSchema }),
    controller.createNgo
  );

  // Tenant-scoped NGO management (C-01 Option B uniform 404 for non-members/missing/deleted).
  router.get(
    "/:ngoId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.NGO_READ_TENANT, "NGO"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.getTenantNgo
  );

  router.patch(
    "/:ngoId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.NGO_UPDATE_PROFILE, "NGO"),
    validateRequest({ params: ngoIdParamSchema, body: updateNgoSchema }),
    controller.updateTenantNgo
  );

  router.get(
    "/:ngoId/verification",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.NGO_READ_VERIFICATION_DOCS, "NGO"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.getTenantVerification
  );

  router.post(
    "/:ngoId/verification",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.NGO_UPDATE_PROFILE, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: submitVerificationDocsSchema,
    }),
    controller.submitVerificationDocs
  );

  router.delete(
    "/:ngoId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.NGO_ARCHIVE, "NGO"),
    validateRequest({ params: ngoIdParamSchema }),
    controller.archiveTenantNgo
  );

  router.get(
    "/:ngoId/audit-logs",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.AUDIT_READ_TENANT, "NGO"),
    validateRequest({ params: ngoIdParamSchema, query: auditLogsQuerySchema }),
    controller.listTenantAuditLogs
  );

  return router;
}
