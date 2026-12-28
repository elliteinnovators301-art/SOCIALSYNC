import type { NextFunction, Request, Response } from "express";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { AuthUserRepository } from "../services/auth.service";
import {
  CSRF_HEADER_NAME,
  evaluateCsrfOriginPolicy,
  getEffectiveCsrfCookieName,
  verifyCsrfTokenMatch,
  verifySessionBoundCsrfToken,
  type CsrfEnv,
} from "../services/csrf.service";
import {
  getEffectiveRefreshCookieName,
  hashOpaqueToken,
} from "../services/token.service";
import { ApiError } from "../utils/ApiError";

/**
 * Enforces session-bound CSRF protection for cookie-authenticated endpoints
 * (refresh, logout):
 * 1. Explicit Origin/Referer policy (rejects cross-origin, Origin/Referer
 *    mismatch, malformed Referer, and browser requests missing both headers).
 * 2. Signed `<nonce>.<mac>` format and constant-time double-submit equality.
 * 3. Resolves refresh-session identity from the HttpOnly refresh cookie hash
 *    (including `previousTokenHashes` so reuse detection still runs) and
 *    verifies HMAC-SHA256 binding to `sessionId`.
 */
export function createCsrfProtection(
  env: CsrfEnv,
  repo: Pick<AuthUserRepository, "findByRefreshTokenHash">
) {
  const csrfCookieName = getEffectiveCsrfCookieName(env);
  const refreshCookieName = getEffectiveRefreshCookieName(env);

  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const originCheck = evaluateCsrfOriginPolicy(
        {
          origin: req.headers.origin,
          referer: req.headers.referer,
          secFetchSite: req.headers["sec-fetch-site"],
          secFetchMode: req.headers["sec-fetch-mode"],
          secFetchDest: req.headers["sec-fetch-dest"],
          userAgent: req.headers["user-agent"],
        },
        env.corsAllowedOrigins
      );

      if (!originCheck.allowed) {
        next(
          new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "CSRF origin validation failed",
            ERROR_CODES.CSRF_INVALID
          )
        );
        return;
      }

      const cookieToken = req.cookies?.[csrfCookieName];
      const headerToken = req.headers[CSRF_HEADER_NAME];

      if (!verifyCsrfTokenMatch(cookieToken, headerToken)) {
        next(
          new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "Invalid or missing CSRF token",
            ERROR_CODES.CSRF_INVALID
          )
        );
        return;
      }

      const rawRefreshCookie = req.cookies?.[refreshCookieName];
      if (typeof rawRefreshCookie !== "string" || rawRefreshCookie === "") {
        next(
          new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "Invalid or missing CSRF session binding",
            ERROR_CODES.CSRF_INVALID
          )
        );
        return;
      }

      const tokenHash = hashOpaqueToken(rawRefreshCookie);
      const user = await repo.findByRefreshTokenHash(tokenHash);
      const matchedSession = user?.refreshSessions?.find(
        (s) =>
          s.tokenHash === tokenHash ||
          s.previousTokenHashes?.includes(tokenHash)
      );

      if (
        !matchedSession ||
        !verifySessionBoundCsrfToken(
          cookieToken,
          headerToken,
          matchedSession.sessionId,
          env
        )
      ) {
        next(
          new ApiError(
            HTTP_STATUS.FORBIDDEN,
            "Invalid or unbound CSRF token",
            ERROR_CODES.CSRF_INVALID
          )
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
