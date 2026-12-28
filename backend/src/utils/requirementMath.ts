import type { RequirementStatus } from "../constants/enums";

export interface RequirementQuantityInput {
  requiredQuantity: number;
  onHandQuantity: number;
  fulfilledQuantity: number;
  currentStatus?: RequirementStatus;
}

export interface ComputedRequirementState {
  coveredQuantity: number;
  shortageQuantity: number;
  status: RequirementStatus;
}

/**
 * Pure deterministic calculator enforcing the approved Phase 2 invariants:
 * - onHandQuantity: pre-existing NGO stock (NOT listed as outgoing surplus)
 * - fulfilledQuantity: verified new quantity from append-only requirementFulfillments
 * - onHandQuantity + fulfilledQuantity <= requiredQuantity
 * - shortageQuantity = max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))
 * - EXPIRED and CANCELLED remain terminal and are never auto-reopened here.
 */
export function computeRequirementState(
  input: RequirementQuantityInput
): ComputedRequirementState {
  const { requiredQuantity, onHandQuantity, fulfilledQuantity, currentStatus } =
    input;

  if (!Number.isInteger(requiredQuantity) || requiredQuantity < 1) {
    throw new RangeError("requiredQuantity must be an integer >= 1");
  }
  if (!Number.isInteger(onHandQuantity) || onHandQuantity < 0) {
    throw new RangeError("onHandQuantity must be an integer >= 0");
  }
  if (!Number.isInteger(fulfilledQuantity) || fulfilledQuantity < 0) {
    throw new RangeError("fulfilledQuantity must be an integer >= 0");
  }

  const coveredQuantity = onHandQuantity + fulfilledQuantity;
  if (coveredQuantity > requiredQuantity) {
    throw new RangeError(
      `onHandQuantity (${onHandQuantity}) + fulfilledQuantity (${fulfilledQuantity}) cannot exceed requiredQuantity (${requiredQuantity})`
    );
  }

  const shortageQuantity = Math.max(0, requiredQuantity - coveredQuantity);

  if (currentStatus === "EXPIRED" || currentStatus === "CANCELLED") {
    return { coveredQuantity, shortageQuantity, status: currentStatus };
  }

  let status: RequirementStatus;
  if (coveredQuantity === 0) {
    status = "OPEN";
  } else if (coveredQuantity < requiredQuantity) {
    status = "PARTIALLY_FULFILLED";
  } else {
    status = "FULFILLED";
  }

  return { coveredQuantity, shortageQuantity, status };
}

/**
 * Normalizes a quantity unit string for exact cross-source comparison
 * (prevents fulfilling "10 kits" with "10 kg").
 */
export function normalizeUnit(unit: string): string {
  return unit.trim().toLowerCase().replace(/\s+/g, " ");
}
