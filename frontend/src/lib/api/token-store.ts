import { CSRF_COOKIE_CANDIDATES } from "./config";

/**
 * Strictly in-memory token store.
 *
 * Security invariants:
 * - Access tokens are NEVER written to localStorage, sessionStorage, or cookies.
 * - Refresh tokens are HttpOnly cookies managed solely by the backend and are
 *   NEVER handled here.
 * - CSRF tokens are held in memory after login/refresh and read from the
 *   JS-readable CSRF cookie only when restoring a session after page reload.
 */
let inMemoryAccessToken: string | null = null;
let inMemoryCsrfToken: string | null = null;

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token && token.trim() ? token : null;
}

export function getInMemoryCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token && token.trim() ? token : null;
}

export function clearAuthTokens(): void {
  inMemoryAccessToken = null;
  inMemoryCsrfToken = null;
}

/**
 * Reads ONLY the backend's designated JS-readable CSRF cookie for
 * double-submit protection on cookie-authenticated endpoints (/auth/refresh, /auth/logout).
 */
export function readCsrfCookie(): string | null {
  if (typeof document === "undefined" || !document.cookie) {
    return null;
  }
  const cookies = document.cookie.split(";");
  for (const candidateName of CSRF_COOKIE_CANDIDATES) {
    for (const rawPair of cookies) {
      const idx = rawPair.indexOf("=");
      if (idx === -1) continue;
      const name = rawPair.slice(0, idx).trim();
      if (name === candidateName) {
        const value = rawPair.slice(idx + 1).trim();
        try {
          return value ? decodeURIComponent(value) : null;
        } catch {
          return value || null;
        }
      }
    }
  }
  return null;
}

export function getEffectiveCsrfToken(): string | null {
  return inMemoryCsrfToken ?? readCsrfCookie();
}
