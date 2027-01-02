import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGuard } from "@/features/auth/components/AuthGuard";
import { ForgotPasswordForm } from "@/features/auth/components/ForgotPasswordForm";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { RegisterForm } from "@/features/auth/components/RegisterForm";
import { ResetPasswordForm } from "@/features/auth/components/ResetPasswordForm";
import { VerifyEmailStatus } from "@/features/auth/components/VerifyEmailStatus";
import { clearAuthTokens } from "@/lib/api/token-store";
import { AuthProvider } from "@/providers/AuthProvider";

const replaceMock = vi.fn();
let currentSearchParams = new URLSearchParams();
let currentPathname = "/account";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
  useSearchParams: () => currentSearchParams,
  usePathname: () => currentPathname,
}));

function renderWithAuth(ui: React.ReactNode) {
  return render(<AuthProvider>{ui}</AuthProvider>);
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("SOCIALSYNC auth components", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    clearAuthTokens();
    replaceMock.mockClear();
    currentSearchParams = new URLSearchParams();
    currentPathname = "/account";
    document.cookie = "socialsync_csrf=; max-age=0; path=/";
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("toggles password visibility and logs in via POST /auth/login + GET /auth/me", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/auth/login")) {
        return jsonResponse({
          success: true,
          message: "Login successful",
          data: {
            user: {
              id: "u1",
              fullName: "Asha Rao",
              email: "asha@example.org",
              role: "DONOR",
              accountStatus: "ACTIVE",
              emailVerified: true,
            },
            accessToken: "mem-access-token",
            expiresIn: "15m",
            csrfToken: "nonce.mac",
          },
        });
      }
      if (url.endsWith("/auth/me")) {
        return jsonResponse({
          success: true,
          message: "Authenticated user retrieved",
          data: {
            user: {
              id: "u1",
              fullName: "Asha Rao",
              email: "asha@example.org",
              role: "DONOR",
              accountStatus: "ACTIVE",
              emailVerified: true,
            },
          },
        });
      }
      return jsonResponse({ success: false, message: "Not found" }, 404);
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    currentSearchParams = new URLSearchParams("next=//evil.example/phish");
    renderWithAuth(<LoginForm />);

    const pwInput = await screen.findByLabelText(/^password$/i);
    expect(pwInput).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: /show password/i }));
    expect(pwInput).toHaveAttribute("type", "text");

    await user.type(screen.getByLabelText(/email address/i), "asha@example.org");
    await user.type(pwInput, "StrongPass1!");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      // Open redirect neutralized to /account.
      expect(replaceMock).toHaveBeenCalledWith("/account");
    });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("submits registration without role field and honestly reports disabled email delivery", async () => {
    const user = userEvent.setup();
    let capturedBody: Record<string, unknown> | null = null;
    global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      capturedBody = JSON.parse(String(init.body));
      return jsonResponse(
        {
          success: true,
          message: "Registration completed.",
          data: {
            user: {
              id: "u2",
              fullName: "Ravi Kumar",
              email: "ravi@example.org",
              role: "DONOR",
              accountStatus: "PENDING_VERIFICATION",
              emailVerified: false,
            },
            emailDelivery: { delivered: false, provider: "disabled" },
          },
        },
        201
      );
    }) as unknown as typeof fetch;

    renderWithAuth(<RegisterForm />);
    await user.type(screen.getByLabelText(/full name/i), "Ravi Kumar");
    await user.type(screen.getByLabelText(/email address/i), "ravi@example.org");
    await user.type(screen.getByLabelText(/^password$/i), "StrongPass1!");
    await user.type(screen.getByLabelText(/^confirm password$/i), "StrongPass1!");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/account created/i)).toBeInTheDocument();
    expect(screen.getByText(/email delivery is currently disabled/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /verify email/i })).toHaveAttribute(
      "href",
      "/verify-email?delivery=unavailable"
    );
    expect(capturedBody).not.toHaveProperty("role");
    expect(capturedBody).not.toHaveProperty("confirmPassword");
  });

  it("shows neutral confirmation on forgot password", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        message:
          "If an account exists for that email, password reset instructions have been queued.",
      })
    ) as unknown as typeof fetch;

    renderWithAuth(<ForgotPasswordForm />);
    await user.type(screen.getByLabelText(/email address/i), "unknown@example.org");
    await user.click(screen.getByRole("button", { name: /send reset instructions/i }));

    expect(
      await screen.findByText(/if an account exists for that email/i)
    ).toBeInTheDocument();
  });

  it("shows incomplete-link state when reset token is missing", () => {
    currentSearchParams = new URLSearchParams();
    renderWithAuth(<ResetPasswordForm />);
    expect(screen.getByText(/reset link is incomplete/i)).toBeInTheDocument();
  });

  it("verifies email token and scrubs URL history on success", async () => {
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");
    currentSearchParams = new URLSearchParams(
      "token=abcdefghijklmnopqrstuvwxyz123456"
    );
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, message: "Email verified successfully" })
    ) as unknown as typeof fetch;

    renderWithAuth(<VerifyEmailStatus />);
    expect(await screen.findByText(/email verified successfully/i)).toBeInTheDocument();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/verify-email");
  });

  it("shows honest unavailable banner instead of falsely claiming email was sent", () => {
    currentSearchParams = new URLSearchParams("delivery=unavailable");
    renderWithAuth(<VerifyEmailStatus />);
    expect(
      screen.getByText(/verification email was not delivered/i)
    ).toBeInTheDocument();
  });

  it("redirects unauthenticated users away from AuthGuard protected pages", async () => {
    currentPathname = "/account";
    renderWithAuth(
      <AuthGuard>
        <div>Secret Account Area</div>
      </AuthGuard>
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/login?next=%2Faccount");
    });
    expect(screen.queryByText("Secret Account Area")).not.toBeInTheDocument();
  });

  it("restores authenticated session automatically when CSRF cookie is present on reload", async () => {
    document.cookie = "socialsync_csrf=reload-nonce.reload-mac; path=/";
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        message: "Token refreshed",
        data: {
          user: {
            id: "u9",
            fullName: "Meera Nair",
            email: "meera@example.org",
            role: "VOLUNTEER",
            accountStatus: "ACTIVE",
            emailVerified: true,
          },
          accessToken: "restored-access-jwt",
          expiresIn: "15m",
          csrfToken: "new-nonce.new-mac",
        },
      })
    ) as unknown as typeof fetch;

    renderWithAuth(
      <AuthGuard>
        <div>Protected Welcome</div>
      </AuthGuard>
    );

    expect(await screen.findByText("Protected Welcome")).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("submits reset password token + newPassword and scrubs route on success", async () => {
    const user = userEvent.setup();
    let capturedBody: Record<string, unknown> | null = null;
    currentSearchParams = new URLSearchParams("token=reset-token-value-1234567890");
    global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      capturedBody = JSON.parse(String(init.body));
      return jsonResponse({
        success: true,
        message: "Password reset successful. Please log in again.",
      });
    }) as unknown as typeof fetch;

    renderWithAuth(<ResetPasswordForm />);
    await user.type(screen.getByLabelText(/^new password$/i), "NewStrongPass1!");
    await user.type(screen.getByLabelText(/^confirm new password$/i), "NewStrongPass1!");
    await user.click(screen.getByRole("button", { name: /reset password/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/login");
    });
    expect(capturedBody).toEqual({
      token: "reset-token-value-1234567890",
      newPassword: "NewStrongPass1!",
    });
  });
});
