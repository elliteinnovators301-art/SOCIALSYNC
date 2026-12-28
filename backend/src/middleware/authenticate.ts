import type { NextFunction, Request, Response } from "express";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { AuthUserRepository } from "../services/auth.service";
import { verifyAccessToken, type TokenEnv } from "../services/token.service";
import { ApiError } from "../utils/ApiError";

/**
 * Authentication middleware (identity ONLY — RBAC belongs to Phase 4.4).
 * 1. Reads Bearer token from Authorization header.
 * 2. Verifies HS256 JWT signature, issuer, audience, and expiry.
 * 3. Loads user and verifies live accountStatus and tokenVersion.
 * 4. Attaches typed req.user context.
 */
export function createAuthenticateMiddleware(
  env: TokenEnv,
  repo: Pick<AuthUserRepository, "findByIdForAuth">
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const header = req.headers.authorization;
      if (!header || !header.startsWith("Bearer ")) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authentication required",
          ERROR_CODES.UNAUTHENTICATED
        );
      }

      const rawToken = header.slice("Bearer ".length).trim();
      if (!rawToken) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authentication required",
          ERROR_CODES.UNAUTHENTICATED
        );
      }

      const payload = verifyAccessToken(rawToken, env);
      const user = await repo.findByIdForAuth(payload.sub);

      if (!user || user.isDeleted) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authentication required",
          ERROR_CODES.UNAUTHENTICATED
        );
      }

      if (user.accountStatus !== "ACTIVE") {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Account is not active",
          ERROR_CODES.ACCOUNT_INACTIVE
        );
      }

      if (user.tokenVersion !== payload.ver) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Token has been revoked",
          ERROR_CODES.TOKEN_REVOKED
        );
      }

      req.user = {
        id: user._id.toString(),
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        accountStatus: user.accountStatus,
        emailVerified: user.emailVerified,
        tokenVersion: user.tokenVersion,
        tokenId: payload.jti,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}
