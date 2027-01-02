import type { NextFunction, Request, Response } from "express";
import type {
  ConsentStatus,
  ConsentType,
  ExpenseVerificationStatus,
  ImpactReportStatus,
  NotificationType,
} from "../constants/enums";
import { HTTP_STATUS } from "../constants/httpStatus";
import type { FinanceService } from "../services/finance.service";
import { parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  CreateBeneficiaryConsentDto,
  CreateConsentDto,
  CreateExpenseDto,
  CreateImpactReportDto,
  UpdateImpactReportDto,
  VerifyExpenseDto,
  VerifyImpactReportDto,
  VoidExpenseDto,
} from "../validators/finance.validators";

export function createFinanceController(financeService: FinanceService) {
  return {
    async createExpense(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const expense = await financeService.createExpense({
          actor: req.user!,
          scope,
          campaignId: String(req.params.campaignId),
          dto: req.body as CreateExpenseDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Campaign expense recorded",
          requestId: req.requestId,
          data: { expense },
        });
      } catch (err) {
        next(err);
      }
    },

    async listExpenses(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["expenseDate", "amountMinor", "createdAt"],
          "expenseDate",
          "desc"
        );
        const result = await financeService.listTenantExpenses(scope, pagination, {
          campaignId:
            typeof req.query.campaignId === "string"
              ? req.query.campaignId
              : undefined,
          verificationStatus:
            typeof req.query.verificationStatus === "string"
              ? (req.query.verificationStatus as ExpenseVerificationStatus)
              : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO expenses retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getExpenseReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const receipt = await financeService.getExpenseReceipt({
          actor: req.user!,
          scope,
          expenseId: String(req.params.expenseId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Expense receipt retrieved (audited)",
          requestId: req.requestId,
          data: receipt,
        });
      } catch (err) {
        next(err);
      }
    },

    async voidExpense(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const expense = await financeService.voidExpense({
          actor: req.user!,
          scope,
          expenseId: String(req.params.expenseId),
          dto: req.body as VoidExpenseDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign expense voided",
          requestId: req.requestId,
          data: { expense },
        });
      } catch (err) {
        next(err);
      }
    },

    async listModerationExpenses(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["expenseDate", "amountMinor", "createdAt", "verificationStatus"],
          "createdAt",
          "desc"
        );
        const result = await financeService.listModerationExpenses(
          req.user!,
          pagination,
          {
            ngoProfileId:
              typeof req.query.ngoProfileId === "string"
                ? req.query.ngoProfileId
                : undefined,
            campaignId:
              typeof req.query.campaignId === "string"
                ? req.query.campaignId
                : undefined,
            verificationStatus:
              typeof req.query.verificationStatus === "string"
                ? (req.query.verificationStatus as ExpenseVerificationStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Expense verification queue retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getModerationExpenseReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const receipt = await financeService.getModerationExpenseReceipt({
          actor: req.user!,
          expenseId: String(req.params.expenseId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Expense receipt retrieved (audited)",
          requestId: req.requestId,
          data: receipt,
        });
      } catch (err) {
        next(err);
      }
    },

    async verifyExpense(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const expense = await financeService.verifyExpense({
          actor: req.user!,
          expenseId: String(req.params.expenseId),
          dto: req.body as VerifyExpenseDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Expense verification recorded",
          requestId: req.requestId,
          data: { expense },
        });
      } catch (err) {
        next(err);
      }
    },

    async listPublicImpactReports(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["publishedAt", "createdAt"],
          "publishedAt",
          "desc"
        );
        const result = await financeService.listPublicImpactReports(
          String(req.params.campaignId),
          pagination
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Verified impact reports retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async createImpactReport(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const report = await financeService.createImpactReport({
          actor: req.user!,
          scope,
          dto: req.body as CreateImpactReportDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Impact report draft created",
          requestId: req.requestId,
          data: { report },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantImpactReports(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "publishedAt", "verificationStatus"],
          "createdAt",
          "desc"
        );
        const result = await financeService.listTenantImpactReports(
          scope,
          pagination,
          {
            campaignId:
              typeof req.query.campaignId === "string"
                ? req.query.campaignId
                : undefined,
            verificationStatus:
              typeof req.query.verificationStatus === "string"
                ? (req.query.verificationStatus as ImpactReportStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO impact reports retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateImpactReport(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const report = await financeService.updateImpactReport({
          actor: req.user!,
          scope,
          reportId: String(req.params.reportId),
          dto: req.body as UpdateImpactReportDto,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Impact report updated",
          requestId: req.requestId,
          data: { report },
        });
      } catch (err) {
        next(err);
      }
    },

    async submitImpactReport(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const report = await financeService.submitImpactReport({
          actor: req.user!,
          scope,
          reportId: String(req.params.reportId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Impact report submitted for verification",
          requestId: req.requestId,
          data: { report },
        });
      } catch (err) {
        next(err);
      }
    },

    async listModerationImpactReports(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "publishedAt", "verificationStatus"],
          "createdAt",
          "desc"
        );
        const statusParam =
          typeof req.query.verificationStatus === "string"
            ? (req.query.verificationStatus as Exclude<ImpactReportStatus, "DRAFT">)
            : undefined;
        const result = await financeService.listModerationImpactReports(
          req.user!,
          pagination,
          {
            ngoProfileId:
              typeof req.query.ngoProfileId === "string"
                ? req.query.ngoProfileId
                : undefined,
            campaignId:
              typeof req.query.campaignId === "string"
                ? req.query.campaignId
                : undefined,
            verificationStatus: statusParam,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Impact report verification queue retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async verifyImpactReport(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const report = await financeService.verifyImpactReport({
          actor: req.user!,
          reportId: String(req.params.reportId),
          dto: req.body as VerifyImpactReportDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Impact report verification recorded",
          requestId: req.requestId,
          data: { report },
        });
      } catch (err) {
        next(err);
      }
    },

    async listMyNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt"],
          "createdAt",
          "desc"
        );
        const isRead =
          req.query.isRead === "true"
            ? true
            : req.query.isRead === "false"
              ? false
              : undefined;
        const type =
          typeof req.query.type === "string"
            ? (req.query.type as NotificationType)
            : undefined;
        const result = await financeService.listMyNotifications(
          req.user!,
          pagination,
          { isRead, type }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Notifications retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getUnreadCount(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const unreadCount = await financeService.getMyUnreadCount(req.user!);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Unread notification count retrieved",
          requestId: req.requestId,
          data: { unreadCount },
        });
      } catch (err) {
        next(err);
      }
    },

    async markNotificationRead(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const notification = await financeService.markNotificationRead(
          req.user!,
          String(req.params.notificationId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Notification marked as read",
          requestId: req.requestId,
          data: { notification },
        });
      } catch (err) {
        next(err);
      }
    },

    async markAllRead(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const updatedCount = await financeService.markAllNotificationsRead(
          req.user!
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "All notifications marked as read",
          requestId: req.requestId,
          data: { updatedCount },
        });
      } catch (err) {
        next(err);
      }
    },

    async recordMyConsent(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const consent = await financeService.recordMyConsent({
          actor: req.user!,
          dto: req.body as CreateConsentDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Consent record appended",
          requestId: req.requestId,
          data: { consent },
        });
      } catch (err) {
        next(err);
      }
    },

    async listMyConsents(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["consentedAt", "createdAt"],
          "consentedAt",
          "desc"
        );
        const result = await financeService.listMyConsents(req.user!, pagination);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Consent history retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listCampaignConsents(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["consentedAt", "createdAt"],
          "consentedAt",
          "desc"
        );
        const result = await financeService.listCampaignConsents(
          req.user!,
          String(req.params.campaignId),
          pagination,
          {
            consentType:
              typeof req.query.consentType === "string"
                ? (req.query.consentType as ConsentType)
                : undefined,
            status:
              typeof req.query.status === "string"
                ? (req.query.status as ConsentStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Campaign consent records retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async recordBeneficiaryConsent(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const consent = await financeService.recordBeneficiaryConsent({
          actor: req.user!,
          scope,
          dto: req.body as CreateBeneficiaryConsentDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Beneficiary consent record appended",
          requestId: req.requestId,
          data: { consent },
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
