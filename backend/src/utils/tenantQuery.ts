import { Types } from "mongoose";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { TenantContext, TenantScope } from "../types/authz.types";
import { ApiError } from "./ApiError";

const OBJECT_ID_HEX_REGEX = /^[0-9a-fA-F]{24}$/;

/** Strict 24-hex ObjectId format validation. */
export function isValidObjectIdString(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_HEX_REGEX.test(value);
}

/**
 * Converts a server-verified `TenantContext` into a compile-time `TenantScope`
 * carrying a validated `Types.ObjectId`. Fails closed with `403 TENANT_CONTEXT_REQUIRED`
 * if context is missing or malformed.
 */
export function toTenantScope(
  ctx: Pick<TenantContext, "ngoProfileId"> | undefined
): TenantScope {
  if (!ctx || !isValidObjectIdString(ctx.ngoProfileId)) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "Verified NGO tenant context is required",
      ERROR_CODES.TENANT_CONTEXT_REQUIRED
    );
  }
  return Object.freeze({
    ngoProfileId: new Types.ObjectId(ctx.ngoProfileId),
  });
}

/**
 * Merges `ngoProfileId: scope.ngoProfileId` LAST so no caller-supplied filter
 * property can ever overwrite or escape the tenant boundary.
 */
export function withTenantFilter<const T extends Record<string, unknown>>(
  scope: TenantScope,
  filter: T
): Omit<T, "ngoProfileId"> & { ngoProfileId: Types.ObjectId } {
  return {
    ...filter,
    ngoProfileId: scope.ngoProfileId,
  };
}

/**
 * Builds a dual-tenant participant filter (e.g., ResourceRequest or
 * ResourceTransfer) wrapped in `$and` so caller filters cannot override the
 * participant constraint.
 */
export function withDualTenantFilter<const T extends Record<string, unknown>>(
  scope: TenantScope,
  partyFieldA: string,
  partyFieldB: string,
  filter: T
): { $and: [Record<string, unknown>, T] } {
  return {
    $and: [
      {
        $or: [
          { [partyFieldA]: scope.ngoProfileId },
          { [partyFieldB]: scope.ngoProfileId },
        ],
      },
      filter,
    ],
  };
}
