import type { NextFunction, Request, Response } from "express";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { ApiError } from "../utils/ApiError";

/**
 * Selectively restricts verified-only NGO operations (e.g., publishing campaigns,
 * receiving donations, inter-NGO resource transfers) to `VERIFIED` NGOs.
 *
 * Security invariants (C-02 Option A):
 * - MUST be chained after `authenticate()` and `resolveTenantContext()`.
 * - Fails closed with `403 TENANT_CONTEXT_REQUIRED` if `req.tenantContext` is absent.
 * - Rejects `PENDING`, `REJECTED`, and `SUSPENDED` NGOs with `403 NGO_NOT_VERIFIED`.
 * - Performs zero database queries (reads trusted `req.tenantContext`).
 * - Do NOT attach globally to all NGO routes; `PENDING` NGOs may still manage
 *   permitted draft/profile/member workflows.
 */
export function requireVerifiedNgo(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.tenantContext) {
    next(
      new ApiError(
        HTTP_STATUS.FORBIDDEN,
        "Verified NGO tenant context is required",
        ERROR_CODES.TENANT_CONTEXT_REQUIRED
      )
    );
    return;
  }

  if (req.tenantContext.verificationStatus !== "VERIFIED") {
    next(
      new ApiError(
        HTTP_STATUS.FORBIDDEN,
        "NGO must be verified to perform this action",
        ERROR_CODES.NGO_NOT_VERIFIED
      )
    );
    return;
  }

  next();
}
