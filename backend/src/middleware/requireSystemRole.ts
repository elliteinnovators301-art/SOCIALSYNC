import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { ApiError } from "../utils/ApiError";

/**
 * Restricts a route to specific global/platform account roles stored on
 * `req.user.role` (populated strictly by Phase 4.3 `authenticate` middleware).
 *
 * Security invariants:
 * - Denies unauthenticated requests with 401 UNAUTHENTICATED.
 * - NEVER inspects roles from request body, query params, or headers.
 * - Global role `NGO_ADMIN` does NOT imply membership in any NGO tenant.
 */
export function requireSystemRole(...allowedRoles: readonly UserRole[]) {
  const allowedSet = new Set<string>(allowedRoles);

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(
        new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authentication required",
          ERROR_CODES.UNAUTHENTICATED
        )
      );
      return;
    }

    if (!allowedSet.has(req.user.role)) {
      next(
        new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You do not have permission to access this resource",
          ERROR_CODES.INSUFFICIENT_PERMISSION
        )
      );
      return;
    }

    next();
  };
}
