import { Router, type RequestHandler } from "express";
import { PERMISSIONS } from "../constants/permissions";
import { createFinanceController } from "../controllers/finance.controller";
import { requirePermission } from "../middleware/requirePermission";
import { requireSystemRole } from "../middleware/requireSystemRole";
import { createResolveTenantContext } from "../middleware/resolveTenantContext";
import { validateRequest } from "../middleware/validate";
import {
  createFinanceService,
  type FinanceService,
} from "../services/finance.service";
import { paginationQuerySchema } from "../utils/pagination";
import {
  campaignIdParamSchema,
  ngoCampaignParamsSchema,
} from "../validators/campaign.validators";
import {
  createBeneficiaryConsentSchema,
  createConsentSchema,
  createExpenseSchema,
  createImpactReportSchema,
  emptyNotificationActionBodySchema,
  expenseIdParamSchema,
  impactReportIdParamSchema,
  listCampaignConsentsQuerySchema,
  listExpensesQuerySchema,
  listImpactReportsQuerySchema,
  listModerationExpensesQuerySchema,
  listModerationImpactReportsQuerySchema,
  listNotificationsQuerySchema,
  ngoExpenseParamsSchema,
  ngoImpactReportParamsSchema,
  notificationIdParamSchema,
  updateImpactReportSchema,
  verifyExpenseSchema,
  verifyImpactReportSchema,
  voidExpenseSchema,
} from "../validators/finance.validators";
import { ngoIdParamSchema } from "../validators/ngo.validators";

export interface CreateFinanceRouterOptions {
  authenticate: RequestHandler;
  financeService?: FinanceService;
  resolveTenantContext?: RequestHandler;
}

export function createFinanceRouter(
  options: CreateFinanceRouterOptions
): Router {
  const router = Router();
  const financeService = options.financeService ?? createFinanceService();
  const controller = createFinanceController(financeService);
  const resolveTenant =
    options.resolveTenantContext ?? createResolveTenantContext();

  // Campaign Expenses (receiptUrl strictly excluded from list DTOs)
  router.post(
    "/ngos/:ngoId/campaigns/:campaignId/expenses",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.EXPENSE_CREATE, "NGO"),
    validateRequest({
      params: ngoCampaignParamsSchema,
      body: createExpenseSchema,
    }),
    controller.createExpense
  );
  router.get(
    "/ngos/:ngoId/expenses",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.EXPENSE_READ_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listExpensesQuerySchema,
    }),
    controller.listExpenses
  );
  router.get(
    "/ngos/:ngoId/expenses/:expenseId/receipt",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.EXPENSE_READ_RECEIPT, "NGO"),
    validateRequest({ params: ngoExpenseParamsSchema }),
    controller.getExpenseReceipt
  );
  router.post(
    "/ngos/:ngoId/expenses/:expenseId/void",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.EXPENSE_VOID, "NGO"),
    validateRequest({
      params: ngoExpenseParamsSchema,
      body: voidExpenseSchema,
    }),
    controller.voidExpense
  );
  router.get(
    "/moderation/expenses",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.EXPENSE_VERIFY, "PLATFORM"),
    validateRequest({ query: listModerationExpensesQuerySchema }),
    controller.listModerationExpenses
  );
  router.get(
    "/moderation/expenses/:expenseId/receipt",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.EXPENSE_READ_RECEIPT, "PLATFORM"),
    validateRequest({ params: expenseIdParamSchema }),
    controller.getModerationExpenseReceipt
  );
  router.post(
    "/moderation/expenses/:expenseId/verify",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.EXPENSE_VERIFY, "PLATFORM"),
    validateRequest({
      params: expenseIdParamSchema,
      body: verifyExpenseSchema,
    }),
    controller.verifyExpense
  );

  // Impact Reports
  router.get(
    "/campaigns/:campaignId/impact-reports",
    validateRequest({
      params: campaignIdParamSchema,
      query: paginationQuerySchema,
    }),
    controller.listPublicImpactReports
  );
  router.post(
    "/ngos/:ngoId/impact-reports",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.IMPACT_MANAGE, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: createImpactReportSchema,
    }),
    controller.createImpactReport
  );
  router.get(
    "/ngos/:ngoId/impact-reports",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.IMPACT_READ_TENANT, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      query: listImpactReportsQuerySchema,
    }),
    controller.listTenantImpactReports
  );
  router.patch(
    "/ngos/:ngoId/impact-reports/:reportId",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.IMPACT_MANAGE, "NGO"),
    validateRequest({
      params: ngoImpactReportParamsSchema,
      body: updateImpactReportSchema,
    }),
    controller.updateImpactReport
  );
  router.post(
    "/ngos/:ngoId/impact-reports/:reportId/submit",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.IMPACT_SUBMIT, "NGO"),
    validateRequest({ params: ngoImpactReportParamsSchema }),
    controller.submitImpactReport
  );
  router.get(
    "/moderation/impact-reports",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.IMPACT_VERIFY, "PLATFORM"),
    validateRequest({ query: listModerationImpactReportsQuerySchema }),
    controller.listModerationImpactReports
  );
  router.post(
    "/moderation/impact-reports/:reportId/verify",
    options.authenticate,
    requireSystemRole("PLATFORM_ADMIN", "MODERATOR"),
    requirePermission(PERMISSIONS.IMPACT_VERIFY, "PLATFORM"),
    validateRequest({
      params: impactReportIdParamSchema,
      body: verifyImpactReportSchema,
    }),
    controller.verifyImpactReport
  );

  // Notifications (strictly recipient-scoped)
  router.get(
    "/notifications",
    options.authenticate,
    requirePermission(PERMISSIONS.NOTIFICATION_MANAGE_SELF, "SELF"),
    validateRequest({ query: listNotificationsQuerySchema }),
    controller.listMyNotifications
  );
  router.get(
    "/notifications/unread-count",
    options.authenticate,
    requirePermission(PERMISSIONS.NOTIFICATION_MANAGE_SELF, "SELF"),
    controller.getUnreadCount
  );
  router.patch(
    "/notifications/:notificationId/read",
    options.authenticate,
    requirePermission(PERMISSIONS.NOTIFICATION_MANAGE_SELF, "SELF"),
    validateRequest({
      params: notificationIdParamSchema,
      body: emptyNotificationActionBodySchema,
    }),
    controller.markNotificationRead
  );
  router.post(
    "/notifications/read-all",
    options.authenticate,
    requirePermission(PERMISSIONS.NOTIFICATION_MANAGE_SELF, "SELF"),
    validateRequest({ body: emptyNotificationActionBodySchema }),
    controller.markAllRead
  );

  // Consent Records (append-only per M-03)
  router.post(
    "/consents",
    options.authenticate,
    requirePermission(PERMISSIONS.CONSENT_MANAGE_SELF, "SELF"),
    validateRequest({ body: createConsentSchema }),
    controller.recordMyConsent
  );
  router.get(
    "/consents/me",
    options.authenticate,
    requirePermission(PERMISSIONS.CONSENT_MANAGE_SELF, "SELF"),
    validateRequest({ query: paginationQuerySchema }),
    controller.listMyConsents
  );
  router.get(
    "/consents/campaign/:campaignId",
    options.authenticate,
    validateRequest({
      params: campaignIdParamSchema,
      query: listCampaignConsentsQuerySchema,
    }),
    controller.listCampaignConsents
  );
  router.post(
    "/ngos/:ngoId/consents/beneficiary",
    options.authenticate,
    resolveTenant,
    requirePermission(PERMISSIONS.CONSENT_RECORD_BENEFICIARY, "NGO"),
    validateRequest({
      params: ngoIdParamSchema,
      body: createBeneficiaryConsentSchema,
    }),
    controller.recordBeneficiaryConsent
  );

  return router;
}
