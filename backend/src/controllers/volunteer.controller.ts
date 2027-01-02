import type { NextFunction, Request, Response } from "express";
import type { OpportunityStatus, RegistrationStatus } from "../constants/enums";
import { HTTP_STATUS } from "../constants/httpStatus";
import type { VolunteerService } from "../services/volunteer.service";
import { parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  CreateOpportunityDto,
  CreateShiftDto,
  RecordAttendanceDto,
  UpdateOpportunityDto,
  UpdateRegistrationStatusDto,
  UpsertVolunteerProfileDto,
} from "../validators/volunteer.validators";

export function createVolunteerController(volunteerService: VolunteerService) {
  return {
    async upsertMyProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const profile = await volunteerService.upsertMyProfile(
          req.user!,
          req.body as UpsertVolunteerProfileDto
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Volunteer profile saved",
          requestId: req.requestId,
          data: { profile },
        });
      } catch (err) {
        next(err);
      }
    },

    async getMyProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const profile = await volunteerService.getMyProfile(req.user!);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Volunteer profile retrieved",
          requestId: req.requestId,
          data: { profile },
        });
      } catch (err) {
        next(err);
      }
    },

    async listPublicOpportunities(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "title"],
          "createdAt",
          "desc"
        );
        const result = await volunteerService.listPublicOpportunities(pagination, {
          city: typeof req.query.city === "string" ? req.query.city : undefined,
          skill: typeof req.query.skill === "string" ? req.query.skill : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Open volunteer opportunities retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async getPublicOpportunity(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await volunteerService.getPublicOpportunityById(
          String(req.params.opportunityId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Volunteer opportunity retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listPublicOpportunityShifts(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await volunteerService.listPublicOpportunityShifts(
          String(req.params.opportunityId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Volunteer opportunity shifts retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async createOpportunity(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const opportunity = await volunteerService.createOpportunity({
          actor: req.user!,
          scope,
          dto: req.body as CreateOpportunityDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Volunteer opportunity created",
          requestId: req.requestId,
          data: { opportunity },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantOpportunities(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "status", "title"],
          "createdAt",
          "desc"
        );
        const result = await volunteerService.listTenantOpportunities(
          scope,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as OpportunityStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO volunteer opportunities retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateOpportunity(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const opportunity = await volunteerService.updateOpportunity({
          actor: req.user!,
          scope,
          opportunityId: String(req.params.opportunityId),
          dto: req.body as UpdateOpportunityDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Volunteer opportunity updated",
          requestId: req.requestId,
          data: { opportunity },
        });
      } catch (err) {
        next(err);
      }
    },

    async createShift(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const shift = await volunteerService.createShift({
          actor: req.user!,
          scope,
          opportunityId: String(req.params.opportunityId),
          dto: req.body as CreateShiftDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Volunteer shift created",
          requestId: req.requestId,
          data: { shift },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantOpportunityShifts(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const result = await volunteerService.listTenantOpportunityShifts(
          scope,
          String(req.params.opportunityId)
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Volunteer shifts retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async registerForShift(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const registration = await volunteerService.registerForShift({
          actor: req.user!,
          opportunityId: String(req.params.opportunityId),
          shiftId: String(req.params.shiftId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message:
            registration.status === "PENDING"
              ? "Volunteer registration submitted for NGO approval"
              : "Registered for volunteer shift",
          requestId: req.requestId,
          data: { registration },
        });
      } catch (err) {
        next(err);
      }
    },

    async listMyRegistrations(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["applicationDate", "status"],
          "applicationDate",
          "desc"
        );
        const result = await volunteerService.listMyRegistrations(
          req.user!,
          pagination
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Your registrations retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listMyAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["verifiedAt", "status"],
          "verifiedAt",
          "desc"
        );
        const result = await volunteerService.listMyAttendance(
          req.user!,
          pagination
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Your attendance records retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async withdrawMyRegistration(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const body = (req.body ?? {}) as { reason?: string };
        const registration = await volunteerService.withdrawMyRegistration({
          actor: req.user!,
          registrationId: String(req.params.registrationId),
          reason: body.reason,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Registration withdrawn",
          requestId: req.requestId,
          data: { registration },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantRegistrations(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["applicationDate", "status"],
          "applicationDate",
          "desc"
        );
        const result = await volunteerService.listTenantRegistrations(
          scope,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as RegistrationStatus)
                : undefined,
            shiftId:
              typeof req.query.shiftId === "string" ? req.query.shiftId : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO volunteer registrations retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateRegistrationStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const registration = await volunteerService.updateRegistrationStatus({
          actor: req.user!,
          scope,
          registrationId: String(req.params.registrationId),
          dto: req.body as UpdateRegistrationStatusDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Registration status updated",
          requestId: req.requestId,
          data: { registration },
        });
      } catch (err) {
        next(err);
      }
    },

    async recordAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const attendance = await volunteerService.recordAttendance({
          actor: req.user!,
          scope,
          registrationId: String(req.params.registrationId),
          dto: req.body as RecordAttendanceDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Attendance recorded",
          requestId: req.requestId,
          data: { attendance },
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
