import { z } from "zod";
import {
  CONSENT_STATUSES,
  CONSENT_TYPES,
  EXPENSE_CATEGORIES,
  EXPENSE_VERIFICATION_STATUSES,
  IMPACT_REPORT_STATUSES,
  NOTIFICATION_TYPES,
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

export const expenseIdParamSchema = z.object({
  expenseId: objectIdSchema,
});

export const ngoExpenseParamsSchema = z.object({
  ngoId: objectIdSchema,
  expenseId: objectIdSchema,
});

export const impactReportIdParamSchema = z.object({
  reportId: objectIdSchema,
});

export const ngoImpactReportParamsSchema = z.object({
  ngoId: objectIdSchema,
  reportId: objectIdSchema,
});

export const notificationIdParamSchema = z.object({
  notificationId: objectIdSchema,
});

export const createExpenseSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORIES),
    amountMinor: z.number().int().positive().max(1_000_000_000),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code")
      .default("INR"),
    description: z.string().trim().min(5).max(1000),
    vendorName: z.string().trim().max(160).optional(),
    expenseDate: z.coerce.date(),
    receiptUrl: safeUrlSchema.optional(),
  })
  .strict();

export const voidExpenseSchema = z
  .object({
    voidReason: z.string().trim().min(5).max(500),
  })
  .strict();

export const verifyExpenseSchema = z
  .object({
    decision: z.enum(["VERIFIED", "REJECTED"]),
  })
  .strict();

export const listExpensesQuerySchema = paginationQuerySchema.extend({
  campaignId: objectIdSchema.optional(),
  verificationStatus: z.enum(EXPENSE_VERIFICATION_STATUSES).optional(),
});

export const listModerationExpensesQuerySchema = paginationQuerySchema.extend({
  ngoProfileId: objectIdSchema.optional(),
  campaignId: objectIdSchema.optional(),
  verificationStatus: z.enum(EXPENSE_VERIFICATION_STATUSES).optional(),
});

const distributedItemSchema = z
  .object({
    resourceName: z.string().trim().min(2).max(160),
    quantity: z.number().int().positive().max(10_000_000),
    unit: z.string().trim().min(1).max(40),
  })
  .strict();

export const createImpactReportSchema = z
  .object({
    campaignId: objectIdSchema,
    title: z.string().trim().min(3).max(160),
    beneficiariesReached: z.number().int().min(0).max(100_000_000).default(0),
    resourcesDistributed: z.array(distributedItemSchema).max(50).default([]),
    outcomesAchieved: z.string().trim().min(10).max(4000),
    supportingEvidenceUrls: z.array(safeUrlSchema).max(10).default([]),
    consentRecordIds: z.array(objectIdSchema).max(30).default([]),
    reportingPeriodStart: z.coerce.date(),
    reportingPeriodEnd: z.coerce.date(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/)
      .default("INR"),
    fundsReceivedMinor: z.number().int().min(0).default(0),
    fundsSpentMinor: z.number().int().min(0).default(0),
  })
  .strict()
  .refine((d) => d.reportingPeriodEnd >= d.reportingPeriodStart, {
    message: "reportingPeriodEnd must be >= reportingPeriodStart",
    path: ["reportingPeriodEnd"],
  });

export const updateImpactReportSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    beneficiariesReached: z.number().int().min(0).max(100_000_000).optional(),
    resourcesDistributed: z.array(distributedItemSchema).max(50).optional(),
    outcomesAchieved: z.string().trim().min(10).max(4000).optional(),
    supportingEvidenceUrls: z.array(safeUrlSchema).max(10).optional(),
    fundsReceivedMinor: z.number().int().min(0).optional(),
    fundsSpentMinor: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable field must be provided",
  });

export const verifyImpactReportSchema = z
  .object({
    decision: z.enum(["VERIFIED", "REJECTED"]),
  })
  .strict();

export const listImpactReportsQuerySchema = paginationQuerySchema.extend({
  campaignId: objectIdSchema.optional(),
  verificationStatus: z.enum(IMPACT_REPORT_STATUSES).optional(),
});

/**
 * Moderation queue excludes private NGO `DRAFT` impact reports so unsubmitted
 * drafts cannot be enumerated before submission.
 */
export const listModerationImpactReportsQuerySchema =
  paginationQuerySchema.extend({
    ngoProfileId: objectIdSchema.optional(),
    campaignId: objectIdSchema.optional(),
    verificationStatus: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional(),
  });

export const listNotificationsQuerySchema = paginationQuerySchema
  .extend({
    isRead: z.enum(["true", "false"]).optional(),
    type: z.enum(NOTIFICATION_TYPES).optional(),
  })
  .strict();

export const emptyNotificationActionBodySchema = z.object({}).strict().optional();

export const createConsentSchema = z
  .object({
    consentType: z.enum(CONSENT_TYPES),
    status: z.enum(CONSENT_STATUSES),
    policyVersion: z.string().trim().min(1).max(20).default("1.0"),
    campaignId: objectIdSchema.optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const createBeneficiaryConsentSchema = createConsentSchema.extend({
  subjectUserId: objectIdSchema,
});

export const listCampaignConsentsQuerySchema = paginationQuerySchema
  .extend({
    consentType: z.enum(CONSENT_TYPES).optional(),
    status: z.enum(CONSENT_STATUSES).optional(),
  })
  .strict();

export type CreateExpenseDto = z.infer<typeof createExpenseSchema>;
export type VoidExpenseDto = z.infer<typeof voidExpenseSchema>;
export type VerifyExpenseDto = z.infer<typeof verifyExpenseSchema>;
export type CreateImpactReportDto = z.infer<typeof createImpactReportSchema>;
export type UpdateImpactReportDto = z.infer<typeof updateImpactReportSchema>;
export type VerifyImpactReportDto = z.infer<typeof verifyImpactReportSchema>;
export type CreateConsentDto = z.infer<typeof createConsentSchema>;
export type CreateBeneficiaryConsentDto = z.infer<
  typeof createBeneficiaryConsentSchema
>;
