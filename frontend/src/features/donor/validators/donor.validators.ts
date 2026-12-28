import { z } from "zod";

/**
 * Matches backend `createSandboxDonationSchema` bounds (amountMinor: 1 .. 1_000_000_000).
 * Converts major currency input (e.g. INR rupees) safely into integer minor units (paise).
 */
export const MAX_AMOUNT_MINOR = 1_000_000_000;

export const sandboxDonationFormSchema = z.object({
  amountMajor: z
    .string()
    .trim()
    .min(1, "Please enter a donation amount")
    .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
      message: "Enter a valid positive amount (up to 2 decimal places)",
    })
    .transform((val) => Math.round(Number(val) * 100))
    .refine((minor) => Number.isSafeInteger(minor) && minor > 0, {
      message: "Donation amount must be greater than zero",
    })
    .refine((minor) => minor <= MAX_AMOUNT_MINOR, {
      message: "Amount exceeds the maximum permitted sandbox limit",
    }),
  donorMessage: z
    .string()
    .trim()
    .max(500, "Message must be at most 500 characters")
    .optional(),
  isAnonymous: z.boolean().default(false),
  simulateOutcome: z.enum(["SUCCEEDED", "FAILED"]).default("SUCCEEDED"),
});

export type SandboxDonationFormInput = z.input<typeof sandboxDonationFormSchema>;
export type SandboxDonationFormParsed = z.output<typeof sandboxDonationFormSchema>;

/** Safely computes requirement fulfillment percentage clamped to [0, 100]. */
export function computeRequirementProgress(
  onHandQuantity: number,
  fulfilledQuantity: number,
  requiredQuantity: number
): number {
  if (!requiredQuantity || requiredQuantity <= 0) return 0;
  const covered = Math.max(0, (onHandQuantity || 0) + (fulfilledQuantity || 0));
  return Math.min(100, Math.round((covered / requiredQuantity) * 100));
}

export const REQUIREMENT_CATEGORY_LABELS: Record<string, string> = {
  FOOD_KITS: "Food Kits",
  BLANKETS: "Blankets",
  MEDICAL_SUPPLIES: "Medical Supplies",
  CLOTHING: "Clothing",
  EDUCATIONAL_MATERIALS: "Educational Materials",
  ESSENTIAL_SUPPLIES: "Essential Supplies",
  SHELTER_MATERIALS: "Shelter Materials",
  HYGIENE_KITS: "Hygiene Kits",
  OTHER: "Other",
};
