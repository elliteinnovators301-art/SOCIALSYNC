import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createVolunteerController } from "../controllers/volunteer.controller";
import { requirePermission } from "../middleware/requirePermission";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import {
  createVolunteerService,
  type VolunteerService,
} from "../services/volunteer.service";
import { paginationQuerySchema } from "../utils/pagination";
import { ngoIdParamSchema } from "../validators/ngo.validators";
import {
  createOpportunitySchema,
  createShiftSchema,
  listOpportunitiesQuerySchema,
  listRegistrationsQuerySchema,
  ngoOpportunityParamsSchema,
  ngoRegistrationParamsSchema,
  opportunityIdParamSchema,
  opportunityShiftParamsSchema,
  recordAttendanceSchema,
  registerShiftSchema,
  registrationIdParamSchema,
  updateOpportunitySchema,
  updateRegistrationStatusSchema,
  upsertVolunteerProfileSchema,
  withdrawRegistrationSchema,
} from "../validators/volunteer.validators";

export interface CreateVolunteerRouterOptions {
  authenticate: RequestHandler;
  volunteerService?: VolunteerService;
  resolveTenantContext?: RequestHandler;
}

export function createVolunteerRouter(
  options: CreateVolunteerRouterOptions
): Router {
  const router = Router();
  const volunteerService = options.volunteerService ?? createVolunteerService();
  const controller = createVolunteerController(volunteerService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // Public opportunity discovery (OPEN only)
  router.get(
    "/opportunities",
    validateRequest({ query: listOpportunitiesQuerySchema }),
    controller.listPublicOpportunities
  );
  router.get(
    "/opportunities/:opportunityId",
    validateRequest({ params: opportunityIdParamSchema }),
    controller.getPublicOpportunity
  );
  router.get(
    "/opportunities/:opportunityId/shifts",
    validateRequest({ params: opportunityIdParamSchema }),
    controller.listPublicOpportunityShifts
  );

  // Volunteer SELF routes
  router.put(
    "/volunteers/me/profile",
    options.authenticate,
    requirePermission(PERMISSIONS.VOLUNTEER_PROFILE_MANAGE_SELF, "SELF"),
    validateRequest({ body: upsertVolunteerProfileSchema }),
    controller.upsertMyProfile
  );
  router.get(
    "/volunteers/me/profile",
    options.authenticate,
    requirePermission(PERMISSIONS.VOLUNTEER_PROFILE_MANAGE_SELF, "SELF"),
    controller.getMyProfile
  );
  router.get(
    "/volunteers/me/registrations",
    options.authenticate,
    requirePermission(PERMISSIONS.REGISTRATION_READ_SELF, "SELF"),
    validateRequest({ query: paginationQuerySchema }),
    controller.listMyRegistrations
  );
  router.get(
    "/volunteers/me/attendance",
    options.authenticate,
    requirePermission(PERMISSIONS.ATTENDANCE_READ_SELF, "SELF"),
    validateRequest({ query: paginationQuerySchema }),
    controller.listMyAttendance
  );
  router.post(
    "/opportunities/:opportunityId/shifts/:shiftId/register",
    options.authenticate,
    requirePermission(PERMISSIONS.REGISTRATION_CREATE_SELF, "SELF"),
    validateRequest({
      params: opportunityShiftParamsSchema,
      body: registerShiftSchema,
    }),
    controller.registerForShift
  );
  router.post(
    "/volunteers/me/registrations/:registrationId/withdraw",
    options.authenticate,
    requirePermission(PERMISSIONS.REGISTRATION_CREATE_SELF, "SELF"),
    validateRequest({
      params: registrationIdParamSchema,
      body: withdrawRegistrationSchema,
    }),
    controller.withdrawMyRegistration
  );

  // Tenant-scoped volunteer management
  router.post(
    "/ngos/:ngoId/opportunities",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.OPPORTUNITY_MANAGE_TENANT, "NGO"),
    validateRequest({ params: ngoIdParamSchema, body: createOpportunitySchema }),
    controller.createOpportunity
  );
  router.get(
    "/ngos/:ngoId/opportunities",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.OPPORTUNITY_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listOpportunitiesQuerySchema,
    }),
    controller.listTenantOpportunities
  );
  router.patch(
    "/ngos/:ngoId/opportunities/:opportunityId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.OPPORTUNITY_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoOpportunityParamsSchema,
      body: updateOpportunitySchema,
    }),
    controller.updateOpportunity
  );
  router.post(
    "/ngos/:ngoId/opportunities/:opportunityId/shifts",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.OPPORTUNITY_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoOpportunityParamsSchema,
      body: createShiftSchema,
    }),
    controller.createShift
  );
  router.get(
    "/ngos/:ngoId/opportunities/:opportunityId/shifts",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.OPPORTUNITY_MANAGE_TENANT, "NGO"),
    validateRequest({ params: ngoOpportunityParamsSchema }),
    controller.listTenantOpportunityShifts
  );
  router.get(
    "/ngos/:ngoId/registrations",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.REGISTRATION_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listRegistrationsQuerySchema,
    }),
    controller.listTenantRegistrations
  );
  router.patch(
    "/ngos/:ngoId/registrations/:registrationId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.REGISTRATION_MANAGE_TENANT, "NGO"),
    validateRequest({
      params: ngoRegistrationParamsSchema,
      body: updateRegistrationStatusSchema,
    }),
    controller.updateRegistrationStatus
  );
  router.post(
    "/ngos/:ngoId/registrations/:registrationId/attendance",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.ATTENDANCE_RECORD_TENANT, "NGO"),
    validateRequest({
      params: ngoRegistrationParamsSchema,
      body: recordAttendanceSchema,
    }),
    controller.recordAttendance
  );

  return router;
}
