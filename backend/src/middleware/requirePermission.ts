import type { NextFunction, Request, Response } from "express";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { Permission } from "../constants/permissions";
import { checkPermission } from "../services/authorization.service";
import type { AuthorizationScope } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";

function toApiError(
  statusCode: 200 | 401 | 403,
  errorCode:
    | "UNAUTHENTICATED"
    | "INSUFFICIENT_PERMISSION"
    | "TENANT_CONTEXT_REQUIRED"
    | undefined
): ApiError {
  if (statusCode === HTTP_STATUS.UNAUTHORIZED) {
    return new ApiError(
      HTTP_STATUS.UNAUTHORIZED,
      "Authentication required",
      ERROR_CODES.UNAUTHENTICATED
    );
  }
  if (errorCode === "TENANT_CONTEXT_REQUIRED") {
    return new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "Verified NGO tenant context is required",
      ERROR_CODES.TENANT_CONTEXT_REQUIRED
    );
  }
  return new ApiError(
    HTTP_STATUS.FORBIDDEN,
    "You do not have permission to perform this action",
    ERROR_CODES.INSUFFICIENT_PERMISSION
  );
}

/**
 * Enforces a single explicit permission within an explicit authorization scope.
 *
 * Security invariants:
 * - Reuses Phase 4.3 `authenticate` (`req.user`) — never authenticates here.
 * - For `scope === "NGO"`, reads ONLY server-verified `req.tenantContext`
 *   (to be populated by trusted membership resolution in Subphase 4.4B/4.4C).
 *   If absent, denies with 403 TENANT_CONTEXT_REQUIRED — NO fake lookup.
 * - NEVER reads roles, permissions, or tenant IDs from body, query, or headers.
 */
export function requirePermission(
  permission: Permission,
  scope: AuthorizationScope
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = checkPermission(
      { actor: req.user, tenantContext: req.tenantContext },
      permission,
      scope
    );

    if (!result.allowed) {
      next(toApiError(result.statusCode, result.errorCode));
      return;
    }

    next();
  };
}

/** Enforces that ALL listed permissions hold within the given scope. */
export function requireAllPermissions(
  permissions: readonly Permission[],
  scope: AuthorizationScope
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (permissions.length === 0) {
      next(
        new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "You do not have permission to perform this action",
          ERROR_CODES.INSUFFICIENT_PERMISSION
        )
      );
      return;
    }

    for (const permission of permissions) {
      const result = checkPermission(
        { actor: req.user, tenantContext: req.tenantContext },
        permission,
        scope
      );
      if (!result.allowed) {
        next(toApiError(result.statusCode, result.errorCode));
        return;
      }
    }

    next();
  };
}

/** Enforces that AT LEAST ONE listed permission holds within the given scope. */
export function requireAnyPermission(
  permissions: readonly Permission[],
  scope: AuthorizationScope
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    let lastStatus: 200 | 401 | 403 = HTTP_STATUS.FORBIDDEN;
    let lastCode:
      | "UNAUTHENTICATED"
      | "INSUFFICIENT_PERMISSION"
      | "TENANT_CONTEXT_REQUIRED"
      | undefined = "INSUFFICIENT_PERMISSION";

    for (const permission of permissions) {
      const result = checkPermission(
        { actor: req.user, tenantContext: req.tenantContext },
        permission,
        scope
      );
      if (result.allowed) {
        next();
        return;
      }
      lastStatus = result.statusCode;
      lastCode = result.errorCode;
      // Fail immediately on unauthenticated or missing tenant context.
      if (
        result.statusCode === HTTP_STATUS.UNAUTHORIZED ||
        result.errorCode === "TENANT_CONTEXT_REQUIRED"
      ) {
        next(toApiError(result.statusCode, result.errorCode));
        return;
      }
    }

    next(toApiError(lastStatus, lastCode));
  };
}
