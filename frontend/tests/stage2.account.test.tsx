import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangePasswordForm } from "@/features/auth/components/ChangePasswordForm";
import { ProfileEditForm } from "@/features/auth/components/ProfileEditForm";
import { clearAuthTokens } from "@/lib/api/token-store";
import { AuthContext } from "@/providers/AuthProvider";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";

const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
  usePathname: () => "/account",
  useSearchParams: () => new URLSearchParams(),
}));

const sampleUser: SafeUserDto = {
  id: "u-stage2",
  fullName: "Asha Rao",
  email: "asha@example.org",
  role: "DONOR",
  accountStatus: "ACTIVE",
  emailVerified: true,
  phone: "+91 9876543210",
  avatarUrl: "https://example.org/asha.png",
  location: { city: "Pune", state: "MH", country: "India" },
};

function makeAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: sampleUser,
    isAuthenticated: true,
    isLoading: false,
    isInitialized: true,
    sessionNotice: null,
    clearSessionNotice: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn().mockResolvedValue({ serverRevoked: true }),
    logoutAll: vi.fn().mockResolvedValue({ serverRevoked: true }),
    refreshSession: vi.fn().mockResolvedValue(true),
    requestPasswordReset: vi.fn(),
    resetPassword: vi.fn(),
    verifyEmail: vi.fn(),
    resendVerification: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
    ...overrides,
  };
}

describe("Stage 2 — Module 1 ProfileEditForm & ChangePasswordForm", () => {
  beforeEach(() => {
    clearAuthTokens();
    replaceMock.mockClear();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders existing profile values, hides protected fields from editing, validates, and updates", async () => {
    const user = userEvent.setup();
    const updatedUser: SafeUserDto = {
      ...sampleUser,
      fullName: "Asha Kulkarni",
      location: { city: "Mumbai", state: "MH", country: "India" },
    };
    const updateProfile = vi.fn().mockResolvedValue(updatedUser);
    const onUpdated = vi.fn();

    render(
      <AuthContext.Provider value={makeAuth({ updateProfile })}>
        <ProfileEditForm user={sampleUser} onUpdated={onUpdated} />
      </AuthContext.Provider>
    );

    // Pre-populated values; no editable email/role inputs
    expect(screen.getByLabelText(/^Full name$/i)).toHaveValue("Asha Rao");
    expect(screen.getByLabelText(/^Phone number/i)).toHaveValue("+91 9876543210");
    expect(screen.queryByLabelText(/email address/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/global role/i)).not.toBeInTheDocument();

    // Validation: unsafe avatar URL rejected
    const avatarInput = screen.getByLabelText(/^Avatar URL/i);
    await user.clear(avatarInput);
    await user.type(avatarInput, "javascript:alert(1)");
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    expect(await screen.findByText(/valid http\(s\) URL/i)).toBeInTheDocument();
    expect(updateProfile).not.toHaveBeenCalled();

    // Valid update
    await user.clear(avatarInput);
    await user.type(avatarInput, "https://example.org/new.png");
    const nameInput = screen.getByLabelText(/^Full name$/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Asha Kulkarni");
    const cityInput = screen.getByLabelText(/^City/i);
    await user.clear(cityInput);
    await user.type(cityInput, "Mumbai");
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateProfile).toHaveBeenCalledWith({
        fullName: "Asha Kulkarni",
        phone: "+91 9876543210",
        avatarUrl: "https://example.org/new.png",
        location: { city: "Mumbai", state: "MH", country: "India" },
      });
    });
    expect(await screen.findByText(/profile has been updated/i)).toBeInTheDocument();
    expect(onUpdated).toHaveBeenCalledWith(updatedUser);
  });

  it("displays API failure feedback when profile update fails", async () => {
    const user = userEvent.setup();
    const updateProfile = vi.fn().mockRejectedValue(new Error("Network error occurred"));

    render(
      <AuthContext.Provider value={makeAuth({ updateProfile })}>
        <ProfileEditForm user={sampleUser} />
      </AuthContext.Provider>
    );

    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("validates password confirmation & same-password, handles incorrect current password, clears inputs, and redirects on success", async () => {
    const user = userEvent.setup();
    const changePassword = vi
      .fn()
      .mockRejectedValueOnce(new Error("Current password is incorrect"))
      .mockResolvedValueOnce("Password changed successfully. Please sign in again.");

    render(
      <AuthContext.Provider value={makeAuth({ changePassword })}>
        <ChangePasswordForm />
      </AuthContext.Provider>
    );

    // Distinct accessible toggle names (DEF-06 compliance)
    expect(
      screen.getByRole("button", { name: "Show current password", exact: true })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show new password", exact: true })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show confirm new password", exact: true })
    ).toBeInTheDocument();

    const currentInput = screen.getByLabelText("Current password", { exact: true });
    const newInput = screen.getByLabelText("New password", { exact: true });
    const confirmInput = screen.getByLabelText("Confirm new password", { exact: true });

    // Mismatch rejected client-side
    await user.type(currentInput, "OldStrongPass1!");
    await user.type(newInput, "NewStrongPass2!");
    await user.type(confirmInput, "DifferentPass3!");
    await user.click(screen.getByRole("button", { name: /Update Password/i }));
    expect(await screen.findByText(/Passwords do not match/i)).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();

    // Incorrect current password API error & inputs cleared
    await user.clear(confirmInput);
    await user.type(confirmInput, "NewStrongPass2!");
    await user.click(screen.getByRole("button", { name: /Update Password/i }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(currentInput).toHaveValue("");
    expect(newInput).toHaveValue("");
    expect(confirmInput).toHaveValue("");

    // Same password rejected client-side
    await user.type(currentInput, "SamePassword1!");
    await user.type(newInput, "SamePassword1!");
    await user.type(confirmInput, "SamePassword1!");
    await user.click(screen.getByRole("button", { name: /Update Password/i }));
    expect(
      await screen.findByText(/New password must be different/i)
    ).toBeInTheDocument();

    // Successful change clears inputs, leaves storage empty, redirects to /login
    await user.clear(currentInput);
    await user.clear(newInput);
    await user.clear(confirmInput);
    await user.type(currentInput, "OldStrongPass1!");
    await user.type(newInput, "BrandNewPass9@");
    await user.type(confirmInput, "BrandNewPass9@");
    await user.click(screen.getByRole("button", { name: /Update Password/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/login");
    });
    expect(currentInput).toHaveValue("");
    expect(newInput).toHaveValue("");
    expect(confirmInput).toHaveValue("");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
