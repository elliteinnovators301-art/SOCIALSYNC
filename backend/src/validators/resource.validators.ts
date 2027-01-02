import { z } from "zod";
import {
  FULFILLMENT_VERIFICATION_STATUSES,
  REQUIREMENT_STATUSES,
  RESOURCE_CATEGORIES,
  RESOURCE_CONDITIONS,
  RESOURCE_LISTING_STATUSES,
  RESOURCE_REQUEST_APPROVAL_STATUSES,
  RESOURCE_TRANSFER_STATUSES,
  URGENCY_LEVELS,
} from "../constants/enums";
import { paginationQuerySchema } from "../utils/pagination";
import { isValidObjectIdString } from "../utils/tenantQuery";
import { isSafeUrlOrUploadPath } from "../utils/urlValidator";

const objectIdSchema = z
  .string()
  .refine(isValidObjectIdString, "Must be a valid ObjectId");

const safeUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    isSafeUrlOrUploadPath,
    "Must be a valid http(s) URL or safe /uploads/ path"
  );

export const ngoRequirementParamsSchema = z.object({
  ngoId: objectIdSchema,
  requirementId: objectIdSchema,
});

export const ngoListingParamsSchema = z.object({
  ngoId: objectIdSchema,
  listingId: objectIdSchema,
});

export const ngoRequestParamsSchema = z.object({
  ngoId: objectIdSchema,
  requestId: objectIdSchema,
});

export const ngoTransferParamsSchema = z.object({
  ngoId: objectIdSchema,
  transferId: objectIdSchema,
});

export const fulfillmentIdParamSchema = z.object({
  fulfillmentId: objectIdSchema,
});

export const createRequirementSchema = z
  .object({
    campaignId: objectIdSchema.optional(),
    category: z.enum(RESOURCE_CATEGORIES),
    resourceName: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    unit: z.string().trim().min(1).max(40).default("units"),
    requiredQuantity: z.number().int().positive().max(10_000_000),
    onHandQuantity: z.number().int().min(0).max(10_000_000).default(0),
    urgency: z.enum(URGENCY_LEVELS).default("MEDIUM"),
    requiredSkills: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    location: z
      .object({
        city: z.string().trim().min(2).max(80),
        state: z.string().trim().min(2).max(80),
        country: z.string().trim().min(2).max(80),
        serviceArea: z.string().trim().max(120).optional(),
      })
      .strict(),
    requiredByDate: z.coerce.date(),
  })
  .strict()
  .refine((d) => d.onHandQuantity <= d.requiredQuantity, {
    message: "onHandQuantity cannot exceed requiredQuantity",
    path: ["onHandQuantity"],
  });

export const updateRequirementSchema = z
  .object({
    requiredQuantity: z.number().int().positive().max(10_000_000).optional(),
    onHandQuantity: z.number().int().min(0).max(10_000_000).optional(),
    urgency: z.enum(URGENCY_LEVELS).optional(),
    description: z.string().trim().max(2000).optional(),
    status: z.enum(["CANCELLED", "EXPIRED"]).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable field must be provided",
  });

export const createResourceListingSchema = z
  .object({
    category: z.enum(RESOURCE_CATEGORIES),
    resourceName: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    totalQuantity: z.number().int().positive().max(10_000_000),
    unit: z.string().trim().min(1).max(40),
    condition: z.enum(RESOURCE_CONDITIONS).default("NEW"),
    location: z
      .object({
        city: z.string().trim().min(2).max(80),
        state: z.string().trim().min(2).max(80),
        country: z.string().trim().min(2).max(80),
        addressLine: z.string().trim().max(200).optional(),
      })
      .strict(),
    expiryDate: z.coerce.date().optional(),
  })
  .strict();

export const updateResourceListingSchema = z
  .object({
    description: z.string().trim().max(2000).optional(),
    totalQuantity: z.number().int().positive().max(10_000_000).optional(),
    status: z.enum(["WITHDRAWN", "EXPIRED"]).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable field must be provided",
  });

export const createResourceRequestSchema = z
  .object({
    resourceListingId: objectIdSchema,
    linkedRequirementId: objectIdSchema.optional(),
    requestedQuantity: z.number().int().positive().max(10_000_000),
    justification: z.string().trim().max(1000).optional(),
  })
  .strict();

export const decideResourceRequestSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    decisionNotes: z.string().trim().max(500).optional(),
  })
  .strict();

export const updateTransferStatusSchema = z
  .object({
    status: z.enum(["IN_TRANSIT", "DELIVERED", "CANCELLED"]),
    trackingNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const confirmTransferSchema = z
  .object({
    trackingNotes: z.string().trim().max(1000).optional(),
  })
  .strict()
  .optional();

export const createFulfillmentSchema = z
  .object({
    contributionId: objectIdSchema.optional(),
    resourceTransferId: objectIdSchema.optional(),
    fulfilledQuantity: z.number().int().positive().max(10_000_000),
    unit: z.string().trim().min(1).max(40),
    evidenceUrls: z.array(safeUrlSchema).max(10).default([]),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine(
    (d) =>
      (Boolean(d.contributionId) && !d.resourceTransferId) ||
      (!d.contributionId && Boolean(d.resourceTransferId)),
    {
      message:
        "Provide exactly one of contributionId or resourceTransferId",
    }
  );

export const verifyFulfillmentSchema = z
  .object({
    decision: z.enum(["VERIFIED", "DISPUTED", "REJECTED"]),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const listRequirementsQuerySchema = paginationQuerySchema.extend({
  category: z.enum(RESOURCE_CATEGORIES).optional(),
  urgency: z.enum(URGENCY_LEVELS).optional(),
  status: z.enum(REQUIREMENT_STATUSES).optional(),
  city: z.string().trim().max(80).optional(),
});

export const listListingsQuerySchema = paginationQuerySchema.extend({
  category: z.enum(RESOURCE_CATEGORIES).optional(),
  status: z.enum(RESOURCE_LISTING_STATUSES).optional(),
  city: z.string().trim().max(80).optional(),
});

export const listResourceRequestsQuerySchema = paginationQuerySchema.extend({
  approvalStatus: z.enum(RESOURCE_REQUEST_APPROVAL_STATUSES).optional(),
});

export const listTransfersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(RESOURCE_TRANSFER_STATUSES).optional(),
});

export const listModerationFulfillmentsQuerySchema =
  paginationQuerySchema.extend({
    verificationStatus: z.enum(FULFILLMENT_VERIFICATION_STATUSES).optional(),
    requirementId: objectIdSchema.optional(),
    ngoProfileId: objectIdSchema.optional(),
  });

export const listTenantFulfillmentsQuerySchema =
  paginationQuerySchema.extend({
    verificationStatus: z.enum(FULFILLMENT_VERIFICATION_STATUSES).optional(),
    requirementId: objectIdSchema.optional(),
  });

export type CreateRequirementDto = z.infer<typeof createRequirementSchema>;
export type UpdateRequirementDto = z.infer<typeof updateRequirementSchema>;
export type CreateResourceListingDto = z.infer<
  typeof createResourceListingSchema
>;
export type UpdateResourceListingDto = z.infer<
  typeof updateResourceListingSchema
>;
export type CreateResourceRequestDto = z.infer<
  typeof createResourceRequestSchema
>;
export type DecideResourceRequestDto = z.infer<
  typeof decideResourceRequestSchema
>;
export type UpdateTransferStatusDto = z.infer<
  typeof updateTransferStatusSchema
>;
export type CreateFulfillmentDto = z.infer<typeof createFulfillmentSchema>;
export type VerifyFulfillmentDto = z.infer<typeof verifyFulfillmentSchema>;
