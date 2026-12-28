/**
 * Integer minor-unit monetary helpers (e.g., INR paise, USD cents).
 * SOCIALSYNC never stores IEEE 754 floating-point currency values in MongoDB.
 */

const ISO_4217_REGEX = /^[A-Z]{3}$/;

export function isPositiveMinorInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isNonNegativeMinorInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isValidCurrencyCode(value: unknown): value is string {
  return typeof value === "string" && ISO_4217_REGEX.test(value);
}

/** Validates minor integer currency value strictly; throws RangeError if invalid. */
export function assertMinorAmount(
  amountMinor: number,
  options: { allowZero?: boolean } = {}
): void {
  const valid = options.allowZero
    ? isNonNegativeMinorInt(amountMinor)
    : isPositiveMinorInt(amountMinor);
  if (!valid) {
    throw new RangeError(
      options.allowZero
        ? "Amount in minor units must be a non-negative safe integer"
        : "Amount in minor units must be a positive safe integer"
    );
  }
}
