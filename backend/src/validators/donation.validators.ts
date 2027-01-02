import { z } from "zod";
import {
  CONTRIBUTION_STATUSES,
  CONTRIBUTION_TYPES,
  DONATION_STATUSES,
  DONATION_TYPES,
} from "../constants/enums";
import { paginationQuerySchema } from "../utils/pagination";
import { isValidObjectIdString } from "../utils/tenantQuery";

const objectIdSchema = z
  .string()
  .refine(isValidObjectIdString, "Must be a valid ObjectId");

export const donationIdParamSchema = z.object({
  donationId: objectIdSchema,
});

export const ngoDonationParamsSchema = z.object({
  ngoId: objectIdSchema,
  donationId: objectIdSchema,
});

export const ngoContributionParamsSchema = z.object({
  ngoId: objectIdSchema,
  contributionId: objectIdSchema,
});

export const updateContributionStatusSchema = z
  .object({
    status: z.enum(["IN_TRANSIT", "DELIVERED", "CANCELLED"]),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const createSandboxDonationSchema = z
  .object({
    amountMinor: z.number().int().positive().max(1_000_000_000),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code")
      .default("INR"),
    donationType: z.enum(DONATION_TYPES).default("CAMPAIGN_SUPPORT"),
    requirementId: objectIdSchema.optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    isAnonymous: z.boolean().default(false),
    donorMessage: z.string().trim().max(500).optional(),
    simulateOutcome: z.enum(["SUCCEEDED", "FAILED"]).default("SUCCEEDED"),
  })
  .strict();

export const reverseDonationSchema = z
  .object({
    reversalReason: z.string().trim().min(5).max(500),
  })
  .strict();

export const listTenantDonationsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(DONATION_STATUSES).optional(),
  campaignId: objectIdSchema.optional(),
});

export const listMyDonationsQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(DONATION_STATUSES).optional(),
    campaignId: objectIdSchema.optional(),
    fromDate: z.coerce.date().optional(),
    toDate: z.coerce.date().optional(),
  })
  .refine((d) => !d.fromDate || !d.toDate || d.toDate >= d.fromDate, {
    message: "toDate must be greater than or equal to fromDate",
    path: ["toDate"],
  });

export const createContributionSchema = z
  .object({
    requirementId: objectIdSchema,
    contributionType: z.enum(CONTRIBUTION_TYPES),
    quantity: z.number().int().positive().max(1_000_000),
    unit: z.string().trim().min(1).max(40),
    donationId: objectIdSchema.optional(),
    isAnonymous: z.boolean().default(false),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.contributionType !== "MONETARY_SANDBOX" || Boolean(data.donationId),
    {
      message: "donationId is required for MONETARY_SANDBOX contributions",
      path: ["donationId"],
    }
  );

export const listTenantContributionsQuerySchema = paginationQuerySchema.extend({
  requirementId: objectIdSchema.optional(),
  status: z.enum(CONTRIBUTION_STATUSES).optional(),
  contributionType: z.enum(CONTRIBUTION_TYPES).optional(),
});

export type CreateSandboxDonationDto = z.infer<
  typeof createSandboxDonationSchema
>;
export type ReverseDonationDto = z.infer<typeof reverseDonationSchema>;
export type CreateContributionDto = z.infer<typeof createContributionSchema>;
export type UpdateContributionStatusDto = z.infer<
  typeof updateContributionStatusSchema
>;
