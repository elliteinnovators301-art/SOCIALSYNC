export const DEFAULT_AUTHENTICATED_ROUTE = "/account";

const GUEST_ONLY_PATHS = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
]);

/**
 * Strictly validates post-login redirect destinations to prevent open redirects.
 *
 * Allowed: same-origin relative paths beginning with a single `/` (excluding
 * guest-only auth routes to prevent redirect loops).
 * Rejected: protocol-relative (`//evil.com`), absolute URLs, `javascript:`,
 * backslashes, control characters, and empty values.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback: string = DEFAULT_AUTHENTICATED_ROUTE
): string {
  if (!candidate || typeof candidate !== "string") {
    return fallback;
  }
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (trimmed.includes("\\") || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return fallback;
  }

  // Strip query/hash when checking for guest-only auth loops.
  const pathname = trimmed.split(/[?#]/)[0];
  if (GUEST_ONLY_PATHS.has(pathname)) {
    return fallback;
  }

  return trimmed;
}

export function buildLoginRedirectUrl(currentPath: string): string {
  const safeNext = sanitizeRedirectPath(currentPath, "");
  if (!safeNext || safeNext === "/") {
    return "/login";
  }
  return `/login?next=${encodeURIComponent(safeNext)}`;
}
