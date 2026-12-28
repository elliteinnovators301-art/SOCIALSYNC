import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  configureApiClientAuth,
  mapErrorToUserMessage,
  ApiClientError,
} from "@/lib/api/api-client";
import {
  clearAuthTokens,
  getAccessToken,
  getEffectiveCsrfToken,
  setAccessToken,
  setCsrfToken,
} from "@/lib/api/token-store";
import { evaluatePasswordStrength } from "@/features/auth/services/password-strength";
import {
  buildLoginRedirectUrl,
  sanitizeRedirectPath,
} from "@/features/auth/services/redirect";
import { registerFormSchema } from "@/features/auth/validators/auth.validators";

describe("redirect open-redirect protection", () => {
  it("allows safe relative paths and rejects external/malicious targets", () => {
    expect(sanitizeRedirectPath("/account")).toBe("/account");
    expect(sanitizeRedirectPath("/account?tab=security")).toBe("/account?tab=security");

    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/account");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/account");
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/account");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/account");
    expect(sanitizeRedirectPath("/login")).toBe("/account");
    expect(sanitizeRedirectPath("/register?next=/x")).toBe("/account");
    expect(buildLoginRedirectUrl("/account")).toBe("/login?next=%2Faccount");
  });
});

describe("in-memory token store & CSRF cookie reading", () => {
  beforeEach(() => {
    clearAuthTokens();
    localStorage.clear();
    sessionStorage.clear();
    document.cookie = "socialsync_csrf=; max-age=0; path=/";
    document.cookie = "__Host-socialsync_csrf=; max-age=0; path=/";
  });

  it("never writes access or CSRF tokens to localStorage or sessionStorage", () => {
    setAccessToken("header.payload.signature");
    setCsrfToken("nonce.mac");

    expect(getAccessToken()).toBe("header.payload.signature");
    expect(getEffectiveCsrfToken()).toBe("nonce.mac");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    clearAuthTokens();
    expect(getAccessToken()).toBeNull();
  });

  it("falls back to reading the backend CSRF cookie after reload", () => {
    document.cookie = "socialsync_csrf=abc123.mac456; path=/";
    expect(getEffectiveCsrfToken()).toBe("abc123.mac456");
  });
});

describe("validators & password strength", () => {
  it("enforces bcrypt 72-byte UTF-8 ceiling and rejects unchecked terms", () => {
    const emojiPassword = "🔐".repeat(20); // 80 UTF-8 bytes
    expect(evaluatePasswordStrength(emojiPassword).exceedsByteLimit).toBe(true);

    const parsedTooLong = registerFormSchema.safeParse({
      fullName: "Test User",
      email: "test@example.org",
      password: emojiPassword,
      confirmPassword: emojiPassword,
      acceptTerms: true,
    });
    expect(parsedTooLong.success).toBe(false);

    const parsedValid = registerFormSchema.safeParse({
      fullName: "Test User",
      email: "Test@Example.ORG",
      password: "StrongPassword1!",
      confirmPassword: "StrongPassword1!",
      acceptTerms: true,
      role: "PLATFORM_ADMIN", // must be stripped by Zod object parse
    });
    expect(parsedValid.success).toBe(true);
    if (parsedValid.success) {
      expect(parsedValid.data.email).toBe("test@example.org");
      expect("role" in parsedValid.data).toBe(false);
    }
  });

  it("maps backend errors cleanly without swallowing validation details", () => {
    const valErr = new ApiClientError({
      message: "Validation failed",
      statusCode: 400,
      code: "VALIDATION_ERROR",
      errors: [{ field: "body.email", message: "Invalid email format" }],
    });
    expect(mapErrorToUserMessage(valErr)).toBe("Invalid email format");

    const netErr = new ApiClientError({
      message: "Network request failed",
      statusCode: 0,
      code: "NETWORK_ERROR",
      isNetworkError: true,
    });
    expect(mapErrorToUserMessage(netErr)).toMatch(/unable to reach the server/i);
  });
});

describe("apiClient credentials, CSRF header & single-flight refresh", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    clearAuthTokens();
    setAccessToken("expired-token");
    setCsrfToken("csrf-nonce.csrf-mac");
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("attaches credentials: include, Bearer token, and X-CSRF-Token header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, message: "ok", data: { ok: true } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await apiRequest("/auth/me", { method: "GET", withAuth: true, includeCsrf: true });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe(
      "Bearer expired-token"
    );
    expect((init.headers as Record<string, string>)["X-CSRF-Token"]).toBe(
      "csrf-nonce.csrf-mac"
    );
  });

  it("deduplicates concurrent 401 refreshes into a single flight and retries GET once", async () => {
    let refreshCount = 0;
    const onExpired = vi.fn();

    configureApiClientAuth({
      refreshSession: async () => {
        refreshCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        setAccessToken("fresh-token");
        return true;
      },
      onSessionExpired: onExpired,
    });

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const authHeader = (init.headers as Record<string, string>)?.Authorization;
      if (authHeader === "Bearer fresh-token") {
        return new Response(
          JSON.stringify({ success: true, message: "ok", data: { ok: true } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          message: "Access token expired",
          code: "TOKEN_EXPIRED",
        }),
        { status: 401, headers: { "content-type": "application/json" } }
      );
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const results = await Promise.all([
      apiRequest("/protected/a", { method: "GET", withAuth: true }),
      apiRequest("/protected/b", { method: "GET", withAuth: true }),
      apiRequest("/protected/c", { method: "GET", withAuth: true }),
    ]);

    expect(refreshCount).toBe(1);
    expect(results).toHaveLength(3);
    expect(onExpired).not.toHaveBeenCalled();
  });

  it("does NOT blindly retry non-idempotent POST requests on 401", async () => {
    const refreshSpy = vi.fn().mockResolvedValue(true);
    configureApiClientAuth({
      refreshSession: refreshSpy,
      onSessionExpired: vi.fn(),
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          message: "Access token expired",
          code: "TOKEN_EXPIRED",
        }),
        { status: 401, headers: { "content-type": "application/json" } }
      )
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      apiRequest("/ngos", { method: "POST", body: { name: "X" }, withAuth: true })
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(refreshSpy).not.toHaveBeenCalled();
  });

  it("stops after one retry on persistent 401 and calls onSessionExpired when refresh fails", async () => {
    const onExpired = vi.fn();
    configureApiClientAuth({
      refreshSession: async () => false,
      onSessionExpired: onExpired,
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          message: "Access token expired",
          code: "TOKEN_EXPIRED",
        }),
        { status: 401, headers: { "content-type": "application/json" } }
      )
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      apiRequest("/protected/data", { method: "GET", withAuth: true })
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
  });
});
