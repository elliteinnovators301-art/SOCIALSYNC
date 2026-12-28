import crypto from "node:crypto";
import type { CookieOptions, Response } from "express";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { EnvConfig } from "../config/env";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { AccessTokenPayload } from "../types/auth.types";
import { ApiError } from "../utils/ApiError";

const ALLOWED_JWT_ALGORITHM = "HS256" as const;

export type TokenEnv = Pick<
  EnvConfig,
  | "JWT_ACCESS_SECRET"
  | "JWT_ACCESS_EXPIRES_IN"
  | "JWT_ISSUER"
  | "JWT_AUDIENCE"
  | "refreshTokenTtlMs"
  | "COOKIE_NAME"
  | "CSRF_COOKIE_NAME"
  | "COOKIE_SECURE"
  | "COOKIE_SAME_SITE"
  | "COOKIE_DOMAIN"
>;

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function generateId(): string {
  return crypto.randomUUID();
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Signs a short-lived HS256 JWT access token containing strictly non-PII claims:
 * `sub`, `jti`, `ver` (tokenVersion), `iss`, `aud`, `iat`, `exp`.
 */
export function signAccessToken(
  input: { userId: string; tokenVersion: number },
  env: TokenEnv
): { token: string; jti: string; expiresIn: string } {
  const jti = generateId();
  const options: SignOptions = {
    algorithm: ALLOWED_JWT_ALGORITHM,
    subject: input.userId,
    jwtid: jti,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
  };

  const token = jwt.sign({ ver: input.tokenVersion }, env.JWT_ACCESS_SECRET, options);
  return { token, jti, expiresIn: env.JWT_ACCESS_EXPIRES_IN };
}

/**
 * Strictly verifies HS256 signature, issuer, audience, expiration, and claim shape.
 * Rejects unsigned tokens (`none`), unexpected algorithms, malformed strings, and expiry.
 */
export function verifyAccessToken(
  token: string,
  env: TokenEnv
): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: [ALLOWED_JWT_ALGORITHM],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });

    if (typeof decoded !== "object" || decoded === null) {
      throw new ApiError(
        HTTP_STATUS.UNAUTHORIZED,
        "Invalid access token payload",
        ERROR_CODES.TOKEN_INVALID
      );
    }

    const payload = decoded as Partial<AccessTokenPayload>;
    if (
      typeof payload.sub !== "string" ||
      typeof payload.jti !== "string" ||
      typeof payload.ver !== "number" ||
      !Number.isSafeInteger(payload.ver) ||
      typeof payload.iss !== "string" ||
      typeof payload.aud !== "string" ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number"
    ) {
      throw new ApiError(
        HTTP_STATUS.UNAUTHORIZED,
        "Malformed access token claims",
        ERROR_CODES.TOKEN_INVALID
      );
    }

    return payload as AccessTokenPayload;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof jwt.TokenExpiredError) {
      throw new ApiError(
        HTTP_STATUS.UNAUTHORIZED,
        "Access token expired",
        ERROR_CODES.TOKEN_EXPIRED
      );
    }
    throw new ApiError(
      HTTP_STATUS.UNAUTHORIZED,
      "Invalid access token",
      ERROR_CODES.TOKEN_INVALID
    );
  }
}

export function getEffectiveRefreshCookieName(
  env: Pick<TokenEnv, "COOKIE_NAME" | "COOKIE_SECURE" | "COOKIE_DOMAIN">
): string {
  if (
    env.COOKIE_SECURE &&
    !env.COOKIE_DOMAIN &&
    !env.COOKIE_NAME.startsWith("__Secure-") &&
    !env.COOKIE_NAME.startsWith("__Host-")
  ) {
    return `__Secure-${env.COOKIE_NAME}`;
  }
  return env.COOKIE_NAME;
}

export function buildRefreshCookieOptions(env: TokenEnv): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: "/api/v1/auth",
    maxAge: env.refreshTokenTtlMs,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setRefreshCookie(
  res: Response,
  rawRefreshToken: string,
  env: TokenEnv
): void {
  res.cookie(
    getEffectiveRefreshCookieName(env),
    rawRefreshToken,
    buildRefreshCookieOptions(env)
  );
}

export function clearRefreshCookie(res: Response, env: TokenEnv): void {
  const opts = buildRefreshCookieOptions(env);
  delete opts.maxAge;
  res.clearCookie(getEffectiveRefreshCookieName(env), opts);
}
