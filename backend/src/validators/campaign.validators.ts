import { z } from "zod";
import {
  CAMPAIGN_CATEGORIES,
  CAMPAIGN_STATUSES,
  MODERATION_DECISIONS,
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

const imageSchema = z
  .object({
    url: safeUrlSchema,
    altText: z.string().trim().max(200).optional(),
    isCover: z.boolean().default(false),
  })
  .strict();

const locationSchema = z
  .object({
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    country: z.string().trim().min(2).max(80),
  })
  .strict();

export const campaignIdParamSchema = z.object({
  campaignId: objectIdSchema,
});

export const ngoCampaignParamsSchema = z.object({
  ngoId: objectIdSchema,
  campaignId: objectIdSchema,
});

export const createCampaignSchema = z
  .object({
    title: z.string().trim().min(5).max(160),
    summary: z.string().trim().min(10).max(300),
    description: z.string().trim().min(20).max(10000),
    category: z.enum(CAMPAIGN_CATEGORIES),
    images: z.array(imageSchema).max(5).optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code")
      .default("INR"),
    goalAmountMinor: z.number().int().positive(),
    location: locationSchema,
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
  })
  .strict()
  .refine((data) => data.endDate > data.startDate, {
    message: "endDate must be later than startDate",
    path: ["endDate"],
  });

export const updateCampaignSchema = z
  .object({
    title: z.string().trim().min(5).max(160).optional(),
    summary: z.string().trim().min(10).max(300).optional(),
    description: z.string().trim().min(20).max(10000).optional(),
    category: z.enum(CAMPAIGN_CATEGORIES).optional(),
    images: z.array(imageSchema).max(5).optional(),
    goalAmountMinor: z.number().int().positive().optional(),
    location: locationSchema.optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  })
  .refine(
    (data) =>
      !data.startDate || !data.endDate || data.endDate > data.startDate,
    {
      message: "endDate must be later than startDate",
      path: ["endDate"],
    }
  );

export const closeCampaignSchema = z
  .object({
    status: z.enum(["COMPLETED", "CANCELLED"]),
  })
  .strict();

export const moderateCampaignSchema = z
  .object({
    decision: z.enum(MODERATION_DECISIONS),
    notes: z.string().trim().min(3).max(1000),
  })
  .strict();

export const createCampaignUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(5).max(5000),
    milestoneLabel: z.string().trim().max(120).optional(),
    mediaUrls: z.array(safeUrlSchema).max(5).optional(),
    consentRecordIds: z.array(objectIdSchema).max(20).optional(),
  })
  .strict();

export const listPublicCampaignsQuerySchema = paginationQuerySchema.extend({
  category: z.enum(CAMPAIGN_CATEGORIES).optional(),
  city: z.string().trim().max(80).optional(),
  search: z.string().trim().max(120).optional(),
  ngoProfileId: objectIdSchema.optional(),
});

export const listTenantCampaignsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(CAMPAIGN_STATUSES).optional(),
  category: z.enum(CAMPAIGN_CATEGORIES).optional(),
});

export type CreateCampaignDto = z.infer<typeof createCampaignSchema>;
export type UpdateCampaignDto = z.infer<typeof updateCampaignSchema>;
export type CloseCampaignDto = z.infer<typeof closeCampaignSchema>;
export type ModerateCampaignDto = z.infer<typeof moderateCampaignSchema>;
export type CreateCampaignUpdateDto = z.infer<
  typeof createCampaignUpdateSchema
>;
