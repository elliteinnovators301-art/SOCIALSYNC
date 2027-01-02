import type { NextFunction, Request, Response } from "express";
import type {
  FulfillmentVerificationStatus,
  RequirementStatus,
  ResourceCategory,
  ResourceListingStatus,
  ResourceRequestApprovalStatus,
  ResourceTransferStatus,
  UrgencyLevel,
} from "../constants/enums";
import { HTTP_STATUS } from "../constants/httpStatus";
import type { ResourceService } from "../services/resource.service";
import { parsePagination } from "../utils/pagination";
import { toTenantScope } from "../utils/tenantQuery";
import type {
  CreateFulfillmentDto,
  CreateRequirementDto,
  CreateResourceListingDto,
  CreateResourceRequestDto,
  DecideResourceRequestDto,
  UpdateRequirementDto,
  UpdateResourceListingDto,
  UpdateTransferStatusDto,
  VerifyFulfillmentDto,
} from "../validators/resource.validators";

export function createResourceController(resourceService: ResourceService) {
  return {
    async listPublicRequirements(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["urgency", "shortageQuantity", "requiredByDate", "createdAt"],
          "shortageQuantity",
          "desc"
        );
        const result = await resourceService.listPublicRequirements(pagination, {
          category:
            typeof req.query.category === "string"
              ? (req.query.category as ResourceCategory)
              : undefined,
          urgency:
            typeof req.query.urgency === "string"
              ? (req.query.urgency as UrgencyLevel)
              : undefined,
          city: typeof req.query.city === "string" ? req.query.city : undefined,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Active NGO requirements retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async createRequirement(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const requirement = await resourceService.createRequirement({
          actor: req.user!,
          scope,
          dto: req.body as CreateRequirementDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "NGO requirement created",
          requestId: req.requestId,
          data: { requirement },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantRequirements(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "requiredByDate", "shortageQuantity", "status"],
          "createdAt",
          "desc"
        );
        const result = await resourceService.listTenantRequirements(
          scope,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as RequirementStatus)
                : undefined,
            category:
              typeof req.query.category === "string"
                ? (req.query.category as ResourceCategory)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO requirements retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listEligibleRequirementOptions(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const items = await resourceService.listEligibleRequirementOptions(scope);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Eligible NGO requirement options retrieved",
          requestId: req.requestId,
          data: { items },
        });
      } catch (err) {
        next(err);
      }
    },

    async updateRequirement(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const requirement = await resourceService.updateRequirement({
          actor: req.user!,
          scope,
          requirementId: String(req.params.requirementId),
          dto: req.body as UpdateRequirementDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO requirement updated",
          requestId: req.requestId,
          data: { requirement },
        });
      } catch (err) {
        next(err);
      }
    },

    async listPublicListings(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "availableQuantity"],
          "availableQuantity",
          "desc"
        );
        const result = await resourceService.listPublicResourceListings(
          pagination,
          {
            category:
              typeof req.query.category === "string"
                ? (req.query.category as ResourceCategory)
                : undefined,
            city: typeof req.query.city === "string" ? req.query.city : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Available surplus listings retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async createListing(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const listing = await resourceService.createResourceListing({
          actor: req.user!,
          scope,
          dto: req.body as CreateResourceListingDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Resource listing created",
          requestId: req.requestId,
          data: { listing },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantListings(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["createdAt", "availableQuantity", "status"],
          "createdAt",
          "desc"
        );
        const result = await resourceService.listTenantResourceListings(
          scope,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as ResourceListingStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO resource listings retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateListing(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const listing = await resourceService.updateResourceListing({
          actor: req.user!,
          scope,
          listingId: String(req.params.listingId),
          dto: req.body as UpdateResourceListingDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Resource listing updated",
          requestId: req.requestId,
          data: { listing },
        });
      } catch (err) {
        next(err);
      }
    },

    async createRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const request = await resourceService.createResourceRequest({
          actor: req.user!,
          scope,
          dto: req.body as CreateResourceRequestDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Resource request submitted",
          requestId: req.requestId,
          data: { request },
        });
      } catch (err) {
        next(err);
      }
    },

    async listRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["requestDate", "createdAt", "approvalStatus"],
          "requestDate",
          "desc"
        );
        const result = await resourceService.listParticipantResourceRequests(
          scope,
          pagination,
          {
            approvalStatus:
              typeof req.query.approvalStatus === "string"
                ? (req.query.approvalStatus as ResourceRequestApprovalStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Participant resource requests retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async decideRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const result = await resourceService.decideResourceRequest({
          actor: req.user!,
          scope,
          requestIdStr: String(req.params.requestId),
          dto: req.body as DecideResourceRequestDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Resource request decision recorded",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async cancelRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const request = await resourceService.cancelResourceRequest({
          actor: req.user!,
          scope,
          requestIdStr: String(req.params.requestId),
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Resource request cancelled",
          requestId: req.requestId,
          data: { request },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTransfers(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["transferDate", "createdAt", "status"],
          "transferDate",
          "desc"
        );
        const result = await resourceService.listParticipantTransfers(
          scope,
          pagination,
          {
            status:
              typeof req.query.status === "string"
                ? (req.query.status as ResourceTransferStatus)
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Participant resource transfers retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async updateTransferStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const transfer = await resourceService.updateTransferSourceStatus({
          actor: req.user!,
          scope,
          transferId: String(req.params.transferId),
          dto: req.body as UpdateTransferStatusDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Resource transfer status updated",
          requestId: req.requestId,
          data: { transfer },
        });
      } catch (err) {
        next(err);
      }
    },

    async confirmTransfer(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const body = (req.body ?? {}) as { trackingNotes?: string };
        const transfer = await resourceService.confirmTransferReceipt({
          actor: req.user!,
          scope,
          transferId: String(req.params.transferId),
          trackingNotes: body.trackingNotes,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Resource transfer receipt confirmed",
          requestId: req.requestId,
          data: { transfer },
        });
      } catch (err) {
        next(err);
      }
    },

    async createFulfillment(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const fulfillment = await resourceService.createFulfillment({
          actor: req.user!,
          scope,
          requirementId: String(req.params.requirementId),
          dto: req.body as CreateFulfillmentDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message: "Fulfillment record submitted for verification",
          requestId: req.requestId,
          data: { fulfillment },
        });
      } catch (err) {
        next(err);
      }
    },

    async listTenantFulfillments(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scope = toTenantScope(req.tenantContext);
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["fulfillmentDate", "createdAt", "verificationStatus"],
          "createdAt",
          "desc"
        );
        const result = await resourceService.listTenantFulfillments(
          scope,
          pagination,
          {
            verificationStatus:
              typeof req.query.verificationStatus === "string"
                ? (req.query.verificationStatus as FulfillmentVerificationStatus)
                : undefined,
            requirementId:
              typeof req.query.requirementId === "string"
                ? req.query.requirementId
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "NGO fulfillments retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async listModerationFulfillments(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const pagination = parsePagination(
          req.query as Record<string, unknown>,
          ["fulfillmentDate", "createdAt", "verificationStatus"],
          "createdAt",
          "desc"
        );
        const result = await resourceService.listModerationFulfillments(
          req.user!,
          pagination,
          {
            verificationStatus:
              typeof req.query.verificationStatus === "string"
                ? (req.query.verificationStatus as FulfillmentVerificationStatus)
                : undefined,
            requirementId:
              typeof req.query.requirementId === "string"
                ? req.query.requirementId
                : undefined,
            ngoProfileId:
              typeof req.query.ngoProfileId === "string"
                ? req.query.ngoProfileId
                : undefined,
          }
        );
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Fulfillment verification queue retrieved",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },

    async verifyFulfillment(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await resourceService.verifyFulfillment({
          actor: req.user!,
          fulfillmentId: String(req.params.fulfillmentId),
          dto: req.body as VerifyFulfillmentDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Fulfillment verification decision recorded",
          requestId: req.requestId,
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
