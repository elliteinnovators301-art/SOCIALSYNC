import type { NextFunction, Request, Response } from "express";
import { HTTP_STATUS } from "../constants/httpStatus";
import { recordAuditLog } from "../services/audit.service";
import type { MembershipService } from "../services/membership.service";
import { buildPaginatedResult, parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  AcceptInvitationDto,
  CreateInvitationDto,
  MemberActionReasonDto,
  RevokeInvitationDto,
  TransferOwnershipDto,
  UpdateMemberRoleDto,
} from "../validators/membership.validators";

export function createMembershipController(membershipService: MembershipService) {
  return {
    async listMyMemberships(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const memberships = await membershipService.listMembershipsForUser({
          actor: req.user!,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Memberships retrieved",
          requestId: req.requestId,
          data: { memberships },
        });
      } catch (err) {
        next(err);
      }
    },

    async acceptInvitation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const dto = req.body as AcceptInvitationDto;
        const result = await membershipService.acceptInvitation({
          actor: req.user!,
          rawToken: dto.token,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: result.membership.ngoProfileId,
          action: "NGO_INVITATION_ACCEPTED",
          entityType: "NGOMembership",
          entityId: result.membership.id,
          metadata: { role: result.membership.role },
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Invitation accepted",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listNgoMembers(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["joinedAt"],
          "joinedAt",
          "asc"
        );
        const all = await membershipService.listMembersForNgo({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
        });
        const sliced = all.slice(
          pagination.skip,
          pagination.skip + pagination.limit
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO members retrieved",
          requestId: req.requestId,
          data: buildPaginatedResult(
            sliced,
            all.length,
            pagination.page,
            pagination.limit
          ),
        });
      } catch (err) {
        next(err);
      }
    },

    async updateMemberRole(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const dto = req.body as UpdateMemberRoleDto;
        const membership = await membershipService.updateMemberRole({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          targetMembershipId: String(req.params.membershipId),
          newRole: dto.newRole,
          expectedVersion: dto.expectedVersion,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_MEMBER_ROLE_UPDATED",
          entityType: "NGOMembership",
          entityId: membership.id,
          metadata: { newRole: membership.role },
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Member role updated",
          requestId: req.requestId,
          data: { membership },
        });
      } catch (err) {
        next(err);
      }
    },

    async suspendMember(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const dto = req.body as MemberActionReasonDto;
        const membership = await membershipService.suspendMember({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          targetMembershipId: String(req.params.membershipId),
          reason: dto.reason,
          expectedVersion: dto.expectedVersion,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_MEMBER_SUSPENDED",
          entityType: "NGOMembership",
          entityId: membership.id,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Member suspended",
          requestId: req.requestId,
          data: { membership },
        });
      } catch (err) {
        next(err);
      }
    },

    async revokeMember(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const dto = req.body as MemberActionReasonDto;
        const membership = await membershipService.revokeMember({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          targetMembershipId: String(req.params.membershipId),
          reason: dto.reason,
          expectedVersion: dto.expectedVersion,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_MEMBER_REVOKED",
          entityType: "NGOMembership",
          entityId: membership.id,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Member revoked",
          requestId: req.requestId,
          data: { membership },
        });
      } catch (err) {
        next(err);
      }
    },

    async transferOwnership(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const dto = req.body as TransferOwnershipDto;
        const result = await membershipService.transferOwnership({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          targetMemberUserId: dto.targetMemberUserId,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_OWNERSHIP_TRANSFERRED",
          entityType: "NGOMembership",
          entityId: result.newOwner.id,
          metadata: {
            newOwnerUserId: result.newOwner.userId,
            previousOwnerUserId: result.previousOwner.userId,
          },
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Ownership transferred",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listInvitations(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt"],
          "createdAt",
          "desc"
        );
        const all = await membershipService.listInvitationsForNgo({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
        });
        const sliced = all.slice(
          pagination.skip,
          pagination.skip + pagination.limit
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Invitations retrieved",
          requestId: req.requestId,
          data: buildPaginatedResult(
            sliced,
            all.length,
            pagination.page,
            pagination.limit
          ),
        });
      } catch (err) {
        next(err);
      }
    },

    async createInvitation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const dto = req.body as CreateInvitationDto;
        const result = await membershipService.createInvitation({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          email: dto.email,
          role: dto.role,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_INVITATION_CREATED",
          entityType: "NGOInvitation",
          entityId: result.invitation.id,
          metadata: {
            role: result.invitation.role,
            emailDeliveryStatus: result.invitation.emailDeliveryStatus,
          },
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Invitation created",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async reissueInvitation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const result = await membershipService.reissueInvitation({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          invitationId: String(req.params.invitationId),
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_INVITATION_REISSUED",
          entityType: "NGOInvitation",
          entityId: result.invitation.id,
          metadata: {
            tokenVersion: result.invitation.tokenVersion,
            emailDeliveryStatus: result.invitation.emailDeliveryStatus,
          },
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Invitation reissued",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async revokeInvitation(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const dto = (req.body ?? {}) as RevokeInvitationDto;
        const invitation = await membershipService.revokeInvitation({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId.toHexString(),
          invitationId: String(req.params.invitationId),
          reason: dto.reason,
        });
        await recordAuditLog({
          actor: req.user!,
          ngoProfileId: scope.ngoProfileId,
          action: "NGO_INVITATION_REVOKED",
          entityType: "NGOInvitation",
          entityId: invitation.id,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Invitation revoked",
          requestId: req.requestId,
          data: { invitation },
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
