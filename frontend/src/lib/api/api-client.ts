import {
  AUTH_ERROR_CODES,
  CSRF_HEADER_NAME,
  getApiBaseUrl,
} from "./config";
import {
  clearAuthTokens,
  getAccessToken,
  getEffectiveCsrfToken,
} from "./token-store";

export interface ApiFieldError {
  field?: string;
  message: string;
}

export interface ApiSuccessEnvelope<T = undefined> {
  success: true;
  message: string;
  requestId?: string;
  data?: T;
}

export interface ApiErrorEnvelope {
  success: false;
  message: string;
  requestId?: string;
  code?: string;
  errors?: ApiFieldError[];
}

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly errors: ApiFieldError[];
  public readonly isNetworkError: boolean;

  constructor(params: {
    message: string;
    statusCode: number;
    code?: string;
    requestId?: string;
    errors?: ApiFieldError[];
    isNetworkError?: boolean;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.statusCode = params.statusCode;
    this.code = params.code ?? "REQUEST_FAILED";
    this.requestId = params.requestId;
    this.errors = params.errors ?? [];
    this.isNetworkError = params.isNetworkError ?? false;
  }
}

const AUTH_NO_REFRESH_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/verify-email",
  "/auth/resend-verification",
]);

const SAFE_RETRY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

let refreshHandler: (() => Promise<boolean>) | null = null;
let sessionExpiredHandler: (() => void) | null = null;
let inFlightRefresh: Promise<boolean> | null = null;

export function configureApiClientAuth(handlers: {
  refreshSession: () => Promise<boolean>;
  onSessionExpired: () => void;
}): void {
  refreshHandler = handlers.refreshSession;
  sessionExpiredHandler = handlers.onSessionExpired;
}

/**
 * Single-flight refresh coordinator:
 * Ensures concurrent 401 responses await the exact same refresh request
 * instead of firing racing rotations that could trigger reuse detection.
 */
export function runSingleFlightRefresh(
  fn?: () => Promise<boolean>
): Promise<boolean> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }
  const executor = fn ?? refreshHandler;
  if (!executor) {
    return Promise.resolve(false);
  }
  inFlightRefresh = executor()
    .catch(() => false)
    .finally(() => {
      inFlightRefresh = null;
    });
  return inFlightRefresh;
}

export function mapErrorToUserMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.isNetworkError) {
      return "Unable to reach the server. Please check your connection and try again.";
    }
    switch (error.code) {
      case AUTH_ERROR_CODES.INVALID_CREDENTIALS:
        return "Invalid email or password. Please check your credentials and try again.";
      case AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED:
        return "Please verify your email address before logging in.";
      case AUTH_ERROR_CODES.ACCOUNT_INACTIVE:
        return "Your account is currently inactive or suspended. Please contact support.";
      case AUTH_ERROR_CODES.CSRF_INVALID:
        return "Your security session could not be verified. Please refresh the page and try again.";
      case AUTH_ERROR_CODES.TOKEN_REVOKED:
      case AUTH_ERROR_CODES.TOKEN_REUSED:
        return "Your session has been revoked for security reasons. Please sign in again.";
      case AUTH_ERROR_CODES.TOKEN_EXPIRED:
        return "Your session has expired. Please sign in again.";
      case AUTH_ERROR_CODES.RATE_LIMIT_EXCEEDED:
        return "Too many attempts. Please wait a few minutes and try again.";
      case AUTH_ERROR_CODES.DUPLICATE_KEY:
        return error.message || "An account with these details already exists.";
      case AUTH_ERROR_CODES.VALIDATION_ERROR:
        if (error.errors.length > 0) {
          return error.errors[0].message;
        }
        return error.message || "Please review the highlighted fields.";
      default:
        if (error.statusCode >= 500) {
          return "The server encountered an unexpected error. Please try again shortly.";
        }
        return error.message || "The request could not be completed.";
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "An unexpected error occurred. Please try again.";
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  /** Attach Authorization: Bearer <in-memory access token> if available. */
  withAuth?: boolean;
  /** Attach X-CSRF-Token header from memory or readable CSRF cookie. */
  includeCsrf?: boolean;
  /** Override default retry behavior (default: true for GET/HEAD/OPTIONS only). */
  retryOnUnauthorized?: boolean;
  signal?: AbortSignal;
  /** Internal recursion guard preventing infinite refresh loops. */
  _hasRetried?: boolean;
}

export async function apiRequest<T = undefined>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiSuccessEnvelope<T>> {
  const method = options.method ?? "GET";
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers ?? {}),
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.withAuth) {
    const token = getAccessToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  if (options.includeCsrf) {
    const csrf = getEffectiveCsrfToken();
    if (csrf) {
      headers[CSRF_HEADER_NAME] = csrf;
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      credentials: "include",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError({
      message: "Network request failed",
      statusCode: 0,
      code: "NETWORK_ERROR",
      isNetworkError: true,
    });
  }

  let payload: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errEnv = (payload ?? {}) as Partial<ApiErrorEnvelope>;
    const apiError = new ApiClientError({
      message:
        typeof errEnv.message === "string" && errEnv.message.trim()
          ? errEnv.message
          : `Request failed with status ${response.status}`,
      statusCode: response.status,
      code: errEnv.code,
      requestId: errEnv.requestId,
      errors: Array.isArray(errEnv.errors) ? errEnv.errors : [],
    });

    const canRetryMethod =
      options.retryOnUnauthorized ?? SAFE_RETRY_METHODS.has(method);
    const isRefreshableAuthFailure =
      apiError.statusCode === 401 &&
      (apiError.code === AUTH_ERROR_CODES.TOKEN_EXPIRED ||
        apiError.code === AUTH_ERROR_CODES.UNAUTHENTICATED);

    if (
      options.withAuth &&
      !options._hasRetried &&
      canRetryMethod &&
      isRefreshableAuthFailure &&
      !AUTH_NO_REFRESH_PATHS.has(normalizedPath)
    ) {
      const refreshed = await runSingleFlightRefresh();
      if (refreshed) {
        return apiRequest<T>(normalizedPath, {
          ...options,
          _hasRetried: true,
        });
      }
      clearAuthTokens();
      sessionExpiredHandler?.();
    }

    throw apiError;
  }

  if (payload && typeof payload === "object") {
    return payload as ApiSuccessEnvelope<T>;
  }

  return {
    success: true,
    message: "OK",
  };
}
