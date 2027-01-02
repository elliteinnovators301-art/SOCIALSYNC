import { z } from "zod";
import { VERIFICATION_STATUSES } from "../constants/enums";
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

const addressSchema = z
  .object({
    line1: z.string().trim().min(2).max(200),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    postalCode: z.string().trim().max(20).optional(),
    country: z.string().trim().min(2).max(80),
  })
  .strict();

const verificationDocumentSchema = z
  .object({
    docType: z.string().trim().min(2).max(80),
    fileUrl: safeUrlSchema,
  })
  .strict();

export const ngoIdParamSchema = z.object({
  ngoId: objectIdSchema,
});

export const userIdParamSchema = z.object({
  userId: objectIdSchema,
});

export const createNgoSchema = z
  .object({
    organizationName: z.string().trim().min(3).max(160),
    registrationNumber: z.string().trim().min(2).max(80),
    description: z.string().trim().min(10).max(2000),
    focusAreas: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    address: addressSchema,
    contactEmail: z.string().trim().email().max(254),
    contactPhone: z.string().trim().max(24).optional(),
    websiteUrl: safeUrlSchema.optional(),
    logoUrl: safeUrlSchema.optional(),
  })
  .strict();

export const updateNgoSchema = z
  .object({
    organizationName: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().min(10).max(2000).optional(),
    focusAreas: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    address: addressSchema.optional(),
    contactEmail: z.string().trim().email().max(254).optional(),
    contactPhone: z.string().trim().max(24).optional(),
    websiteUrl: safeUrlSchema.optional(),
    logoUrl: safeUrlSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one updatable field must be provided",
  });

export const submitVerificationDocsSchema = z
  .object({
    documents: z.array(verificationDocumentSchema).min(1).max(10),
  })
  .strict();

export const decideNgoVerificationSchema = z
  .object({
    decision: z.enum(["VERIFIED", "REJECTED", "SUSPENDED"]),
    notes: z.string().trim().min(3).max(1000),
  })
  .strict();

export const publicListNgosQuerySchema = paginationQuerySchema.extend({
  city: z.string().trim().max(80).optional(),
  focusArea: z.string().trim().max(60).optional(),
  search: z.string().trim().max(120).optional(),
});

export const moderationListNgosQuerySchema = paginationQuerySchema.extend({
  verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
  city: z.string().trim().max(80).optional(),
});

export const auditLogsQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(80).optional(),
  ngoProfileId: objectIdSchema.optional(),
  actorUserId: objectIdSchema.optional(),
  entityId: objectIdSchema.optional(),
  fromDate: z.coerce.date().optional(),
  toDate: z.coerce.date().optional(),
});

export const adminListUsersQuerySchema = paginationQuerySchema.extend({
  role: z
    .enum(["PLATFORM_ADMIN", "MODERATOR", "NGO_ADMIN", "DONOR", "VOLUNTEER"])
    .optional(),
  accountStatus: z
    .enum(["ACTIVE", "PENDING_VERIFICATION", "SUSPENDED", "DEACTIVATED"])
    .optional(),
  search: z.string().trim().max(120).optional(),
});

export const updateUserPlatformRoleSchema = z
  .object({
    role: z.enum([
      "PLATFORM_ADMIN",
      "MODERATOR",
      "NGO_ADMIN",
      "DONOR",
      "VOLUNTEER",
    ]),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const updateUserAccountStatusSchema = z
  .object({
    accountStatus: z.enum(["ACTIVE", "SUSPENDED", "DEACTIVATED"]),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export type CreateNgoDto = z.infer<typeof createNgoSchema>;
export type UpdateNgoDto = z.infer<typeof updateNgoSchema>;
export type SubmitVerificationDocsDto = z.infer<
  typeof submitVerificationDocsSchema
>;
export type DecideNgoVerificationDto = z.infer<
  typeof decideNgoVerificationSchema
>;
export type UpdateUserPlatformRoleDto = z.infer<
  typeof updateUserPlatformRoleSchema
>;
export type UpdateUserAccountStatusDto = z.infer<
  typeof updateUserAccountStatusSchema
>;
