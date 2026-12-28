import crypto from "node:crypto";
import type { CookieOptions, Response } from "express";
import type { EnvConfig } from "../config/env";

export type CsrfEnv = Pick<
  EnvConfig,
  | "JWT_ACCESS_SECRET"
  | "CSRF_SECRET"
  | "COOKIE_NAME"
  | "CSRF_COOKIE_NAME"
  | "COOKIE_SECURE"
  | "COOKIE_SAME_SITE"
  | "COOKIE_DOMAIN"
  | "refreshTokenTtlMs"
  | "corsAllowedOrigins"
>;

export const CSRF_HEADER_NAME = "x-csrf-token";
const CSRF_KEY_DERIVATION_LABEL = "socialsync-csrf-hmac-key-v1";
const CSRF_TOKEN_FORMAT_REGEX = /^[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/;
const BROWSER_USER_AGENT_REGEX =
  /\b(Mozilla|Chrome|Safari|Firefox|Edg|OPR|Opera)\//i;

/**
 * Derives a dedicated 32-byte HMAC signing key for CSRF tokens.
 * Uses explicit CSRF_SECRET when configured; otherwise derives a
 * domain-separated subkey from JWT_ACCESS_SECRET (never a hardcoded secret).
 */
function resolveCsrfSigningKey(
  env: Pick<CsrfEnv, "JWT_ACCESS_SECRET" | "CSRF_SECRET">
): Buffer {
  const material = env.CSRF_SECRET || env.JWT_ACCESS_SECRET;
  return crypto
    .createHmac("sha256", material)
    .update(CSRF_KEY_DERIVATION_LABEL, "utf8")
    .digest();
}

function computeCsrfMac(
  sessionId: string,
  nonce: string,
  env: Pick<CsrfEnv, "JWT_ACCESS_SECRET" | "CSRF_SECRET">
): string {
  const key = resolveCsrfSigningKey(env);
  return crypto
    .createHmac("sha256", key)
    .update(`${sessionId}:${nonce}`, "utf8")
    .digest("base64url");
}

/**
 * Resolves the CSRF cookie name, enforcing the RFC 6265bis `__Host-` prefix
 * whenever production HTTPS host-only invariants hold (`COOKIE_SECURE=true`
 * and no `COOKIE_DOMAIN`). Path is always `/`.
 */
export function getEffectiveCsrfCookieName(
  env: Pick<CsrfEnv, "CSRF_COOKIE_NAME" | "COOKIE_SECURE" | "COOKIE_DOMAIN">
): string {
  if (
    env.COOKIE_SECURE &&
    !env.COOKIE_DOMAIN &&
    !env.CSRF_COOKIE_NAME.startsWith("__Host-")
  ) {
    return `__Host-${env.CSRF_COOKIE_NAME}`;
  }
  return env.CSRF_COOKIE_NAME;
}

/**
 * Generates a session-bound HMAC-SHA256 CSRF token formatted as `<nonce>.<mac>`.
 * Binding the MAC to `sessionId` prevents sibling-subdomain cookie injection
 * and cross-session CSRF token fixation.
 */
export function generateCsrfToken(
  sessionId: string,
  env: Pick<CsrfEnv, "JWT_ACCESS_SECRET" | "CSRF_SECRET">
): string {
  if (!sessionId || typeof sessionId !== "string") {
    throw new Error("sessionId is required to generate a session-bound CSRF token");
  }
  const nonce = crypto.randomBytes(24).toString("base64url");
  const mac = computeCsrfMac(sessionId, nonce, env);
  return `${nonce}.${mac}`;
}

export function buildCsrfCookieOptions(env: CsrfEnv): CookieOptions {
  // Always prefer host-only cookies (omit Domain unless explicitly configured).
  return {
    // Readable by frontend JS for double-submit pattern; NOT an auth credential.
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: "/",
    maxAge: env.refreshTokenTtlMs,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setCsrfCookie(
  res: Response,
  csrfToken: string,
  env: CsrfEnv
): void {
  res.cookie(
    getEffectiveCsrfCookieName(env),
    csrfToken,
    buildCsrfCookieOptions(env)
  );
}

export function clearCsrfCookie(res: Response, env: CsrfEnv): void {
  const opts = buildCsrfCookieOptions(env);
  delete opts.maxAge;
  res.clearCookie(getEffectiveCsrfCookieName(env), opts);
}

/**
 * Constant-time check that both cookie and header tokens are present, share
 * the signed `<nonce>.<mac>` format, and match identically.
 */
export function verifyCsrfTokenMatch(
  cookieToken: unknown,
  headerToken: unknown
): boolean {
  if (
    typeof cookieToken !== "string" ||
    typeof headerToken !== "string" ||
    !CSRF_TOKEN_FORMAT_REGEX.test(cookieToken) ||
    !CSRF_TOKEN_FORMAT_REGEX.test(headerToken)
  ) {
    return false;
  }
  const bufA = Buffer.from(cookieToken, "utf8");
  const bufB = Buffer.from(headerToken, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies double-submit equality AND cryptographic HMAC binding to the
 * authenticated refresh-session identity (`sessionId`).
 */
export function verifySessionBoundCsrfToken(
  cookieToken: unknown,
  headerToken: unknown,
  sessionId: string | undefined,
  env: Pick<CsrfEnv, "JWT_ACCESS_SECRET" | "CSRF_SECRET">
): boolean {
  if (!sessionId || typeof sessionId !== "string") {
    return false;
  }
  if (!verifyCsrfTokenMatch(cookieToken, headerToken)) {
    return false;
  }
  const [nonce, providedMac] = (headerToken as string).split(".");
  if (!nonce || !providedMac) {
    return false;
  }
  const expectedMac = computeCsrfMac(sessionId, nonce, env);
  const bufProvided = Buffer.from(providedMac, "utf8");
  const bufExpected = Buffer.from(expectedMac, "utf8");
  if (bufProvided.length !== bufExpected.length) return false;
  return crypto.timingSafeEqual(bufProvided, bufExpected);
}

export interface CsrfOriginEvaluation {
  allowed: boolean;
  reason:
    | "origin_and_referer_match"
    | "origin_allowed"
    | "referer_allowed"
    | "non_browser_no_origin_referer"
    | "ambiguous_header"
    | "origin_denied"
    | "referer_denied"
    | "referer_malformed"
    | "origin_referer_mismatch"
    | "browser_missing_origin_referer";
}

export interface CsrfOriginHeaders {
  origin?: unknown;
  referer?: unknown;
  secFetchSite?: unknown;
  secFetchMode?: unknown;
  secFetchDest?: unknown;
  userAgent?: unknown;
}

function isBrowserInitiatedRequest(headers: CsrfOriginHeaders): boolean {
  // Fetch Metadata headers are forbidden headers set exclusively by browsers.
  if (
    headers.secFetchSite !== undefined ||
    headers.secFetchMode !== undefined ||
    headers.secFetchDest !== undefined
  ) {
    return true;
  }
  if (
    typeof headers.userAgent === "string" &&
    BROWSER_USER_AGENT_REGEX.test(headers.userAgent)
  ) {
    return true;
  }
  return false;
}

/**
 * Explicit Origin/Referer policy for cookie-authenticated endpoints (CSRF-02):
 * 1. Both Origin and Referer present: BOTH must be in allow-list AND match each other.
 * 2. Origin only: exact trimmed Origin must be in allow-list (rejects "null", wildcards).
 * 3. Referer only: parsed URL origin must be in allow-list.
 * 4. Neither present:
 *    - Browser requests (Sec-Fetch-* headers or browser User-Agent) are REJECTED.
 *    - Non-browser API clients (curl, Postman, Supertest, server-to-server) may
 *      proceed ONLY to the mandatory session-bound HMAC CSRF verification step.
 */
export function evaluateCsrfOriginPolicy(
  headers: CsrfOriginHeaders,
  allowedOrigins: string[]
): CsrfOriginEvaluation {
  if (Array.isArray(headers.origin) || Array.isArray(headers.referer)) {
    return { allowed: false, reason: "ambiguous_header" };
  }

  const allowSet = new Set(allowedOrigins);
  const rawOrigin =
    typeof headers.origin === "string" ? headers.origin.trim() : "";
  const rawReferer =
    typeof headers.referer === "string" ? headers.referer.trim() : "";
  const hasOrigin = rawOrigin !== "";
  const hasReferer = rawReferer !== "";

  if (hasOrigin && hasReferer) {
    if (!allowSet.has(rawOrigin)) {
      return { allowed: false, reason: "origin_denied" };
    }
    let refOrigin: string;
    try {
      refOrigin = new URL(rawReferer).origin;
    } catch {
      return { allowed: false, reason: "referer_malformed" };
    }
    if (!allowSet.has(refOrigin)) {
      return { allowed: false, reason: "referer_denied" };
    }
    if (rawOrigin !== refOrigin) {
      return { allowed: false, reason: "origin_referer_mismatch" };
    }
    return { allowed: true, reason: "origin_and_referer_match" };
  }

  if (hasOrigin) {
    return allowSet.has(rawOrigin)
      ? { allowed: true, reason: "origin_allowed" }
      : { allowed: false, reason: "origin_denied" };
  }

  if (hasReferer) {
    let refOrigin: string;
    try {
      refOrigin = new URL(rawReferer).origin;
    } catch {
      return { allowed: false, reason: "referer_malformed" };
    }
    return allowSet.has(refOrigin)
      ? { allowed: true, reason: "referer_allowed" }
      : { allowed: false, reason: "referer_denied" };
  }

  if (isBrowserInitiatedRequest(headers)) {
    return { allowed: false, reason: "browser_missing_origin_referer" };
  }

  return { allowed: true, reason: "non_browser_no_origin_referer" };
}

export function isOriginAllowedForCsrf(
  originHeader: unknown,
  refererHeader: unknown,
  allowedOrigins: string[],
  extraHeaders?: Omit<CsrfOriginHeaders, "origin" | "referer">
): boolean {
  return evaluateCsrfOriginPolicy(
    {
      origin: originHeader,
      referer: refererHeader,
      ...extraHeaders,
    },
    allowedOrigins
  ).allowed;
}
