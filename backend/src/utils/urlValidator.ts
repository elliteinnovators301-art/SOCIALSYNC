/**
 * Strict URL and local upload path validator (Phase 5.3 – H-03).
 *
 * Allowed values:
 * - Absolute http:// or https:// URLs (parsed via WHATWG URL)
 * - Relative upload paths strictly under /uploads/ (no path traversal or backslashes)
 *
 * Rejects dangerous schemes (javascript:, data:, vbscript:, file:),
 * protocol-relative URLs (//evil.example), control chars, and arbitrary paths.
 */
export function isSafeUrlOrUploadPath(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  if (trimmed.startsWith("/uploads/")) {
    if (trimmed.includes("\\") || trimmed.includes("..")) return false;
    // Reject double-encoded traversal or empty path segment after /uploads/
    const rest = trimmed.slice("/uploads/".length);
    if (!rest || rest.startsWith("/")) return false;
    return /^[A-Za-z0-9._\-/]+$/.test(rest);
  }

  // Reject protocol-relative and other relative paths
  if (trimmed.startsWith("//") || trimmed.startsWith("/")) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    if (!parsed.hostname) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Convenience validator for optional fields (undefined/null handled by Mongoose;
 * non-empty strings validated strictly).
 */
export const SAFE_URL_OR_PATH_VALIDATOR = {
  validator: isSafeUrlOrUploadPath,
  message:
    "Must be a valid http:// or https:// URL or a safe relative /uploads/ path",
};

export function areAllSafeUrlsOrUploadPaths(values: unknown): boolean {
  if (!Array.isArray(values)) return false;
  return values.every(isSafeUrlOrUploadPath);
}

export const SAFE_URL_ARRAY_VALIDATOR = {
  validator: areAllSafeUrlsOrUploadPaths,
  message:
    "All entries must be valid http:// or https:// URLs or safe relative /uploads/ paths",
};
