import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";

export interface ClassifiedModerationError {
  statusCode: number | null;
  code: string;
  isSodViolation: boolean;
  isNotFound: boolean;
  isConflict: boolean;
  isNetworkError: boolean;
  title: string;
  message: string;
}

/**
 * Classifies moderation API errors without treating every 403 as an SoD error
 * and without exposing internal server details or stack traces.
 */
export function classifyModerationError(error: unknown): ClassifiedModerationError {
  if (error instanceof ApiClientError) {
    if (error.isNetworkError) {
      return {
        statusCode: null,
        code: error.code,
        isSodViolation: false,
        isNotFound: false,
        isConflict: false,
        isNetworkError: true,
        title: "Network error",
        message:
          "Unable to reach the server. Please check your connection and try again.",
      };
    }

    if (error.statusCode === 401) {
      return {
        statusCode: 401,
        code: error.code,
        isSodViolation: false,
        isNotFound: false,
        isConflict: false,
        isNetworkError: false,
        title: "Authentication required",
        message: "Your session has expired. Please sign in again.",
      };
    }

    if (error.statusCode === 403 && error.code === "SOD_VIOLATION") {
      return {
        statusCode: 403,
        code: error.code,
        isSodViolation: true,
        isNotFound: false,
        isConflict: false,
        isNetworkError: false,
        title: "Separation of Duties restriction",
        message:
          error.message ||
          "You cannot review, verify, or moderate a record you created or submitted.",
      };
    }

    if (error.statusCode === 403) {
      return {
        statusCode: 403,
        code: error.code,
        isSodViolation: false,
        isNotFound: false,
        isConflict: false,
        isNetworkError: false,
        title: "Access denied",
        message:
          error.message ||
          "You do not have sufficient permissions to perform this moderation action.",
      };
    }

    if (error.statusCode === 404) {
      return {
        statusCode: 404,
        code: error.code,
        isSodViolation: false,
        isNotFound: true,
        isConflict: false,
        isNetworkError: false,
        title: "Record not found",
        message: error.message || "The requested moderation record was not found.",
      };
    }

    if (error.statusCode === 409) {
      return {
        statusCode: 409,
        code: error.code,
        isSodViolation: false,
        isNotFound: false,
        isConflict: true,
        isNetworkError: false,
        title: "Record state changed",
        message:
          error.message ||
          "This record has already been updated. Please refresh to view its latest status.",
      };
    }

    if (error.statusCode === 400 || error.statusCode === 422) {
      const validationMsg =
        error.errors.length > 0 ? error.errors[0].message : error.message;
      return {
        statusCode: error.statusCode,
        code: error.code,
        isSodViolation: false,
        isNotFound: false,
        isConflict: false,
        isNetworkError: false,
        title: "Validation error",
        message: validationMsg || "Please review your input and try again.",
      };
    }

    if (error.statusCode >= 500) {
      return {
        statusCode: error.statusCode,
        code: error.code,
        isSodViolation: false,
        isNotFound: false,
        isConflict: false,
        isNetworkError: false,
        title: "Server error",
        message:
          "The server encountered an unexpected error. Please try again shortly.",
      };
    }
  }

  return {
    statusCode: null,
    code: "REQUEST_FAILED",
    isSodViolation: false,
    isNotFound: false,
    isConflict: false,
    isNetworkError: false,
    title: "Request failed",
    message: mapErrorToUserMessage(error),
  };
}

/**
 * Strict URL and local upload path validator matching backend
 * `isSafeUrlOrUploadPath` (`backend/src/utils/urlValidator.ts`).
 *
 * Accepts only:
 * - Absolute `http://` or `https://` URLs with a valid hostname.
 * - Relative `/uploads/` paths containing only `[A-Za-z0-9._\-/]`,
 *   with no empty segment, double slash, traversal (`..`), backslash,
 *   or percent-encoded escape sequences.
 *
 * Rejects `javascript:`, `data:`, `vbscript:`, `file:`, protocol-relative
 * URLs (`//evil.example`), control characters, and values over 500 chars.
 */
export function isSafeDocumentUrl(url: string | undefined): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  if (trimmed.startsWith("/uploads/")) {
    if (trimmed.includes("\\") || trimmed.includes("..")) return false;
    const rest = trimmed.slice("/uploads/".length);
    if (!rest || rest.startsWith("/") || rest.includes("//")) return false;
    return /^[A-Za-z0-9._\-/]+$/.test(rest);
  }

  // Reject protocol-relative and other relative paths
  if (trimmed.startsWith("//") || trimmed.startsWith("/")) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}
