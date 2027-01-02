import type { NextFunction, Request, Response } from "express";
import type { AccountStatus, UserRole, VerificationStatus } from "../constants/enums";
import { HTTP_STATUS } from "../constants/httpStatus";
import {
  listPlatformAuditLogs,
  listTenantAuditLogs,
} from "../services/audit.service";
import type { NgoService } from "../services/ngo.service";
import { parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  CreateNgoDto,
  DecideNgoVerificationDto,
  SubmitVerificationDocsDto,
  UpdateNgoDto,
  UpdateUserAccountStatusDto,
  UpdateUserPlatformRoleDto,
} from "../validators/ngo.validators";

export function createNgoController(ngoService: NgoService) {
  return {
    async createNgo(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await ngoService.createNgo({
          actor: req.user!,
          dto: req.body as CreateNgoDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "NGO profile created and pending verification",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listPublicNgos(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["organizationName", "createdAt", "verifiedAt"],
          "verifiedAt",
          "desc"
        );
        const result = await ngoService.listPublicNgos(pagination, {
          city: typeof req.query.city === "string" ? req.query.city : undefined,
          focusArea:
            typeof req.query.focusArea === "string" ? req.query.focusArea : undefined,
          search:
            typeof req.query.search === "string" ? req.query.search : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Verified NGOs retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getTenantNgo(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const ngo = await ngoService.getTenantNgo(scope);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO profile retrieved",
          requestId: req.requestId,
          data: { ngo },
        });
      } catch (err) {
        next(err);
      }
    },

    async updateTenantNgo(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const ngo = await ngoService.updateTenantNgo({
          actor: req.user!,
          scope,
          dto: req.body as UpdateNgoDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO profile updated",
          requestId: req.requestId,
          data: { ngo },
        });
      } catch (err) {
        next(err);
      }
    },

    async getTenantVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const verification = await ngoService.getNgoVerificationDetails(
          scope.ngoProfileId
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO verification details retrieved",
          requestId: req.requestId,
          data: { verification },
        });
      } catch (err) {
        next(err);
      }
    },

    async submitVerificationDocs(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const verification = await ngoService.submitVerificationDocuments({
          actor: req.user!,
          scope,
          dto: req.body as SubmitVerificationDocsDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Verification documents submitted",
          requestId: req.requestId,
          data: { verification },
        });
      } catch (err) {
        next(err);
      }
    },

    async archiveTenantNgo(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const result = await ngoService.archiveNgo({
          actor: req.user!,
          ngoId: scope.ngoProfileId.toHexString(),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO archived successfully",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["timestamp"],
          "timestamp",
          "desc"
        );
        const result = await listTenantAuditLogs(scope, pagination, {
          action: typeof req.query.action === "string" ? req.query.action : undefined,
          entityType:
            typeof req.query.entityType === "string"
              ? req.query.entityType
              : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO audit logs retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    // --- Platform / Moderation ---

    async listModerationNgos(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "organizationName", "verificationStatus"],
          "createdAt",
          "desc"
        );
        const result = await ngoService.listAllNgosForModeration(pagination, {
          verificationStatus:
            typeof req.query.verificationStatus === "string"
              ? (req.query.verificationStatus as VerificationStatus)
              : undefined,
          city: typeof req.query.city === "string" ? req.query.city : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGOs retrieved for moderation",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getModerationNgo(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const verification = await ngoService.getNgoVerificationDetails(
          String(req.params.ngoId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO verification record retrieved",
          requestId: req.requestId,
          data: { verification },
        });
      } catch (err) {
        next(err);
      }
    },

    async decideNgoVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const verification = await ngoService.decideNgoVerification({
          actor: req.user!,
          ngoId: String(req.params.ngoId),
          dto: req.body as DecideNgoVerificationDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO verification decision recorded",
          requestId: req.requestId,
          data: { verification },
        });
      } catch (err) {
        next(err);
      }
    },

    async archiveNgoAsAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await ngoService.archiveNgo({
          actor: req.user!,
          ngoId: String(req.params.ngoId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO archived by platform admin",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listAdminUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "email", "fullName"],
          "createdAt",
          "desc"
        );
        const result = await ngoService.listUsersForAdmin(pagination, {
          role:
            typeof req.query.role === "string"
              ? (req.query.role as UserRole)
              : undefined,
          accountStatus:
            typeof req.query.accountStatus === "string"
              ? (req.query.accountStatus as AccountStatus)
              : undefined,
          search:
            typeof req.query.search === "string" && req.query.search.trim()
              ? req.query.search.trim()
              : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Users retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateUserPlatformRole(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const user = await ngoService.updateUserPlatformRole({
          actor: req.user!,
          targetUserId: String(req.params.userId),
          dto: req.body as UpdateUserPlatformRoleDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "User platform role updated",
          requestId: req.requestId,
          data: { user },
        });
      } catch (err) {
        next(err);
      }
    },

    async updateUserAccountStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const user = await ngoService.updateUserAccountStatus({
          actor: req.user!,
          targetUserId: String(req.params.userId),
          dto: req.body as UpdateUserAccountStatusDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "User account status updated",
          requestId: req.requestId,
          data: { user },
        });
      } catch (err) {
        next(err);
      }
    },

    async listPlatformAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["timestamp"],
          "timestamp",
          "desc"
        );
        const result = await listPlatformAuditLogs(pagination, {
          action: typeof req.query.action === "string" ? req.query.action : undefined,
          entityType:
            typeof req.query.entityType === "string"
              ? req.query.entityType
              : undefined,
          ngoProfileId:
            typeof req.query.ngoProfileId === "string"
              ? req.query.ngoProfileId
              : undefined,
          actorUserId:
            typeof req.query.actorUserId === "string"
              ? req.query.actorUserId
              : undefined,
          entityId:
            typeof req.query.entityId === "string"
              ? req.query.entityId
              : undefined,
          fromDate:
            req.query.fromDate instanceof Date
              ? req.query.fromDate
              : typeof req.query.fromDate === "string" && req.query.fromDate
                ? new Date(req.query.fromDate)
                : undefined,
          toDate:
            req.query.toDate instanceof Date
              ? req.query.toDate
              : typeof req.query.toDate === "string" && req.query.toDate
                ? new Date(req.query.toDate)
                : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Platform audit logs retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
