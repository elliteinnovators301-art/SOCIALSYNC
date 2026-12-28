const DEFAULT_DEV_API_URL = "http://localhost:5000/api/v1";

/**
 * Resolves the backend API base URL from NEXT_PUBLIC_* environment config.
 * Never embeds secrets; strips trailing slashes for consistent path joining.
 */
export function getApiBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_API_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    DEFAULT_DEV_API_URL;
  return configured.trim().replace(/\/+$/, "");
}

export const CSRF_HEADER_NAME = "X-CSRF-Token";

/** Exact backend CSRF cookie names (production __Host- prefix checked first). */
export const CSRF_COOKIE_CANDIDATES = [
  "__Host-socialsync_csrf",
  "socialsync_csrf",
] as const;

export const AUTH_ERROR_CODES = {
  UNAUTHENTICATED: "UNAUTHENTICATED",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  TOKEN_EXPIRED: "TOKEN_EXPIRED",
  TOKEN_INVALID: "TOKEN_INVALID",
  TOKEN_REVOKED: "TOKEN_REVOKED",
  TOKEN_REUSED: "TOKEN_REUSED",
  CSRF_INVALID: "CSRF_INVALID",
  ACCOUNT_INACTIVE: "ACCOUNT_INACTIVE",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
  DUPLICATE_KEY: "DUPLICATE_KEY",
  VALIDATION_ERROR: "VALIDATION_ERROR",
} as const;
