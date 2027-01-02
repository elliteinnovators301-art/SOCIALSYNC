import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { metadata as rootMetadata } from "@/app/layout";
import { metadata as authLayoutMetadata } from "@/app/(auth)/layout";
import { metadata as loginMetadata } from "@/app/(auth)/login/page";
import { metadata as registerMetadata } from "@/app/(auth)/register/page";
import { metadata as forgotPasswordMetadata } from "@/app/(auth)/forgot-password/page";
import { metadata as resetPasswordMetadata } from "@/app/(auth)/reset-password/page";
import { metadata as verifyEmailMetadata } from "@/app/(auth)/verify-email/page";
import { metadata as donorLayoutMetadata } from "@/app/(donor)/donor/layout";
import { metadata as moderatorLayoutMetadata } from "@/app/(moderator)/moderator/layout";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";
import { PasswordInput } from "@/features/auth/components/PasswordInput";
import { RegisterForm } from "@/features/auth/components/RegisterForm";
import { DonationManagement } from "@/features/ngo/components/DonationManagement";
import { NgoLayoutClient } from "@/features/ngo/components/NgoLayoutClient";
import { OpportunityManagement } from "@/features/ngo/components/OpportunityManagement";
import { ShiftScheduling } from "@/features/ngo/components/ShiftScheduling";
import { VolunteerRegistrationsAdmin } from "@/features/ngo/components/VolunteerRegistrationsAdmin";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import type { TenantNgoDto } from "@/features/ngo/types/ngo.types";
import { MyRegistrationsAttendance } from "@/features/volunteer/components/MyRegistrationsAttendance";
import { OpportunityDetails } from "@/features/volunteer/components/OpportunityDetails";
import { VolunteerDashboard } from "@/features/volunteer/components/VolunteerDashboard";
import { AuthContext } from "@/providers/AuthProvider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/ngo",
  useSearchParams: () => new URLSearchParams(),
}));

const sampleNgo: TenantNgoDto = {
  id: "676f1234567890abcdef1111",
  organizationName: "Seva Care Foundation",
  registrationNumber: "NGO-MH-2026-001",
  description: "Community healthcare and food relief.",
  focusAreas: ["Healthcare"],
  address: { line1: "12 MG Road", city: "Pune", state: "Maharashtra", country: "India" },
  contactEmail: "admin@sevacare.org",
  verificationStatus: "VERIFIED",
};

const workspaceValue: NgoWorkspaceContextValue = {
  memberships: [
    {
      id: "mem-1",
      userId: "user-ngo",
      ngoProfileId: sampleNgo.id,
      role: "NGO_OWNER",
      status: "ACTIVE",
      membershipVersion: 1,
      joinedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  activeNgoId: sampleNgo.id,
  activeNgo: sampleNgo,
  loading: false,
  error: null,
  setActiveNgoId: vi.fn(),
  refreshWorkspace: vi.fn().mockResolvedValue(undefined),
};

function makeAuth(role: SafeUserDto["role"]): AuthContextValue {
  return {
    user: {
      id: `user-${role.toLowerCase()}`,
      fullName: "Asha Rao",
      email: `${role.toLowerCase()}@socialsync.org`,
      role,
      accountStatus: "ACTIVE",
      emailVerified: true,
    },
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
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function paginated<T>(items: T[], total = items.length) {
  return jsonResponse({
    success: true,
    message: "ok",
    data: {
      items,
      pagination: {
        page: 1,
        limit: 10,
        total,
        totalPages: total === 0 ? 0 : 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Pre-Module 6 Defect Regressions (DEF-01 through DEF-06)", () => {
  it("DEF-01: keeps NGO VERIFIED status badge visible on narrow mobile viewports", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/memberships")) {
        return Promise.resolve(jsonResponse({ success: true, data: { memberships: workspaceValue.memberships } }));
      }
      if (url.includes(`/ngos/${sampleNgo.id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: { ngo: sampleNgo } }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: { unreadCount: 3 } }));
    });

    render(
      <AuthContext.Provider value={makeAuth("NGO_ADMIN")}>
        <NgoLayoutClient>
          <div>Workspace Body</div>
        </NgoLayoutClient>
      </AuthContext.Provider>
    );

    const badgeText = await screen.findByText("Verified");
    const badgeEl = badgeText.closest("span")?.parentElement;
    expect(badgeEl?.className).not.toContain("hidden");
    expect(badgeEl?.className).toContain("inline-flex");
  });

  it("DEF-02: labels volunteer shift capacity progress bars accurately instead of Funding progress", async () => {
    const sampleShift = {
      _id: "shift-1",
      opportunityId: "opp-cap",
      ngoProfileId: sampleNgo.id,
      title: "Dawn Crew",
      startTime: "2027-02-01T06:00:00.000Z",
      endTime: "2027-02-01T10:00:00.000Z",
      location: "Mutha Ghat",
      maxCapacity: 8,
      confirmedCount: 3,
      status: "SCHEDULED",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/opportunities/opp-cap/shifts")) {
        return Promise.resolve(jsonResponse({ success: true, data: { items: [sampleShift] } }));
      }
      if (url.includes("/opportunities/opp-cap")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              opportunity: {
                _id: "opp-cap",
                ngoProfileId: sampleNgo.id,
                title: "River Cleanup",
                description: "Clean the riverbank.",
                requiredSkills: ["teamwork"],
                location: { city: "Pune", state: "MH", country: "India", isRemote: false },
                requiredVolunteers: 10,
                status: "OPEN",
              },
              shifts: [sampleShift],
            },
          })
        );
      }
      if (url.includes("/volunteers/me/profile")) {
        return Promise.resolve(jsonResponse({ success: false, message: "Not found" }, 404));
      }
      if (url.includes("/opportunities")) {
        return Promise.resolve(
          paginated([
            {
              _id: "opp-cap",
              ngoProfileId: sampleNgo.id,
              title: "River Cleanup",
              description: "Clean the riverbank.",
              requiredSkills: [],
              location: { city: "Pune", state: "MH", country: "India", isRemote: false },
              requiredVolunteers: 10,
              status: "OPEN",
            },
          ])
        );
      }
      return Promise.resolve(paginated([], 0));
    });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <OpportunityDetails opportunityId="opp-cap" />
      </AuthContext.Provider>
    );

    const oppBar = await screen.findByRole("progressbar", {
      name: "Dawn Crew volunteer capacity: 3 of 8 confirmed",
    });
    expect(oppBar).toHaveAttribute("aria-valuenow", "38");
    expect(screen.queryByRole("progressbar", { name: "Funding progress" })).not.toBeInTheDocument();
    unmount();

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <ShiftScheduling />
      </NgoWorkspaceContext.Provider>
    );
    const ngoBar = await screen.findByRole("progressbar", {
      name: "Dawn Crew volunteer capacity: 3 of 8 confirmed",
    });
    expect(ngoBar).toHaveAttribute("aria-valuenow", "38");
    expect(screen.queryByRole("progressbar", { name: "Funding progress" })).not.toBeInTheDocument();
  });

  it("DEF-03: renders meaningful display names and safe fallbacks instead of raw #IDs across Modules 3 and 4", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/withdraw")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              registration: {
                _id: "reg-1",
                volunteerUserId: "user-vol-1",
                opportunityId: "opp-123456",
                shiftId: "shift-987654",
                ngoProfileId: sampleNgo.id,
                applicationDate: "2026-12-20T10:00:00.000Z",
                status: "WITHDRAWN",
              },
            },
          })
        );
      }
      if (init?.method === "PATCH" && url.includes("/registrations/reg-p")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              registration: {
                _id: "reg-p",
                volunteerUserId: "user-a11111",
                opportunityId: "opp-1",
                shiftId: "shift-a11111",
                ngoProfileId: sampleNgo.id,
                applicationDate: "2026-12-20T10:00:00.000Z",
                status: "APPROVED",
              },
            },
          })
        );
      }
      if (url.includes("/volunteers/me/registrations")) {
        return Promise.resolve(
          paginated([
            {
              _id: "reg-1",
              volunteerUserId: "user-vol-1",
              opportunityId: "opp-123456",
              shiftId: "shift-987654",
              ngoProfileId: sampleNgo.id,
              applicationDate: "2026-12-20T10:00:00.000Z",
              status: "APPROVED",
              opportunityTitle: "Flood Relief Sorting",
              shiftTitle: "Evening Dispatch",
            },
            {
              _id: "reg-2",
              volunteerUserId: "user-vol-1",
              opportunityId: "opp-missing",
              shiftId: "shift-missing",
              ngoProfileId: sampleNgo.id,
              applicationDate: "2026-12-19T10:00:00.000Z",
              status: "COMPLETED",
            },
          ])
        );
      }
      if (url.includes("/volunteers/me/attendance")) {
        return Promise.resolve(
          paginated([
            {
              _id: "att-1",
              registrationId: "reg-1",
              shiftId: "shift-987654",
              volunteerUserId: "user-vol-1",
              ngoProfileId: sampleNgo.id,
              hoursLogged: 3,
              status: "PRESENT",
              verifiedBy: "admin-1",
              verifiedAt: "2026-12-21T10:00:00.000Z",
              shiftTitle: "Evening Dispatch",
              opportunityTitle: "Flood Relief Sorting",
            },
          ])
        );
      }
      if (url.includes("/volunteers/me/profile")) {
        return Promise.resolve(jsonResponse({ success: false, message: "Not found" }, 404));
      }
      if (url.includes(`/ngos/${sampleNgo.id}/registrations`)) {
        return Promise.resolve(
          paginated([
            {
              _id: "reg-p",
              volunteerUserId: "user-a11111",
              opportunityId: "opp-1",
              shiftId: "shift-a11111",
              ngoProfileId: sampleNgo.id,
              applicationDate: "2026-12-20T10:00:00.000Z",
              status: "PENDING",
              volunteerName: "Meera Joshi",
              shiftTitle: "Sunrise Check-in",
              opportunityTitle: "Medical Camp",
            },
            {
              _id: "reg-d",
              volunteerUserId: "user-b22222",
              opportunityId: "opp-1",
              shiftId: "shift-b22222",
              ngoProfileId: sampleNgo.id,
              applicationDate: "2026-12-20T11:00:00.000Z",
              status: "APPROVED",
            },
          ])
        );
      }
      if (url.includes(`/ngos/${sampleNgo.id}/donations`)) {
        return Promise.resolve(
          paginated([
            {
              id: "don-1",
              campaignId: "camp-111111",
              ngoProfileId: sampleNgo.id,
              amountMinor: 50000,
              currency: "INR",
              donationType: "CAMPAIGN_SUPPORT",
              status: "SUCCEEDED",
              isAnonymous: false,
              donationDate: "2026-12-10T00:00:00.000Z",
              campaign: { id: "camp-111111", title: "Winter Blankets Drive" },
            },
            {
              id: "don-2",
              campaignId: "camp-222222",
              ngoProfileId: sampleNgo.id,
              amountMinor: 20000,
              currency: "INR",
              donationType: "CAMPAIGN_SUPPORT",
              status: "SUCCEEDED",
              isAnonymous: false,
              donationDate: "2026-12-11T00:00:00.000Z",
            },
          ])
        );
      }
      return Promise.resolve(paginated([], 0));
    });

    // VolunteerDashboard
    const { unmount: unmountDash } = render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <VolunteerDashboard />
      </AuthContext.Provider>
    );
    expect(await screen.findByText("Flood Relief Sorting")).toBeInTheDocument();
    expect(screen.getByText("Evening Dispatch")).toBeInTheDocument();
    expect(screen.getByText("Opportunity unavailable")).toBeInTheDocument();
    expect(screen.getByText("Shift unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Opportunity #/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Shift ID:/i)).not.toBeInTheDocument();
    unmountDash();

    // MyRegistrationsAttendance (preserves names after withdraw + attendance tab)
    const { unmount: unmountMy } = render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <MyRegistrationsAttendance />
      </AuthContext.Provider>
    );
    expect(await screen.findByText("Flood Relief Sorting")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await user.click(screen.getByRole("button", { name: /Withdraw Registration/i }));
    await waitFor(() => {
      expect(screen.getByText("Flood Relief Sorting")).toBeInTheDocument();
      expect(screen.getByText("Evening Dispatch")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("tab", { name: /Attendance History/i }));
    expect(await screen.findByText("Evening Dispatch")).toBeInTheDocument();
    expect(screen.getByText("Flood Relief Sorting")).toBeInTheDocument();
    unmountMy();

    // VolunteerRegistrationsAdmin (preserves names after approve + fallback)
    const { unmount: unmountNgoReg } = render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <VolunteerRegistrationsAdmin />
      </NgoWorkspaceContext.Provider>
    );
    expect(await screen.findByText("Meera Joshi")).toBeInTheDocument();
    expect(screen.getByText(/Sunrise Check-in/i)).toBeInTheDocument();
    expect(screen.getByText("Volunteer unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/User #/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Shift #/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      expect(screen.getByText("Meera Joshi")).toBeInTheDocument();
    });
    unmountNgoReg();

    // DonationManagement
    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <DonationManagement />
      </NgoWorkspaceContext.Provider>
    );
    expect(await screen.findByText("Winter Blankets Drive")).toBeInTheDocument();
    expect(screen.getByText("Campaign unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Campaign #/i)).not.toBeInTheDocument();
  });

  it("DEF-04: renders non-clipping registration mode badges ahead of secondary columns", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/opportunities")) {
        return Promise.resolve(
          paginated([
            {
              _id: "opp-1",
              ngoProfileId: sampleNgo.id,
              title: "Community Kitchen",
              description: "Serve warm meals.",
              requiredSkills: ["cooking"],
              location: { city: "Pune", state: "MH", country: "India", isRemote: false },
              requiredVolunteers: 10,
              status: "OPEN",
              registrationMode: "INSTANT_CONFIRMATION",
            },
            {
              _id: "opp-2",
              ngoProfileId: sampleNgo.id,
              title: "Clinical Screening",
              description: "Assist medical staff.",
              requiredSkills: ["first aid"],
              location: { city: "Pune", state: "MH", country: "India", isRemote: false },
              requiredVolunteers: 6,
              status: "OPEN",
              registrationMode: "NGO_APPROVAL_REQUIRED",
            },
          ])
        );
      }
      return Promise.resolve(paginated([], 0));
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <OpportunityManagement />
      </NgoWorkspaceContext.Provider>
    );

    const instantBadge = await screen.findByText("Instant Confirmation", { selector: "span" });
    const approvalBadge = screen.getByText("NGO Approval Required", { selector: "span" });

    expect(instantBadge.className).toContain("whitespace-nowrap");
    expect(approvalBadge.className).toContain("whitespace-nowrap");

    // Second column header should be Registration Mode so narrow viewports keep badge visible
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent?.trim());
    expect(headers[0]).toBe("Opportunity");
    expect(headers[1]).toBe("Registration Mode");
  });

  it("DEF-05: configures general root title/template and clean route-specific auth/workspace titles", () => {
    expect(rootMetadata.title).toEqual({
      default: "SOCIALSYNC — NGO Coordination & Impact Platform",
      template: "%s | SOCIALSYNC",
    });
    expect(String(rootMetadata.description)).not.toMatch(/sign in or create/i);
    expect(authLayoutMetadata.title).toEqual({
      default: "Account Access | SOCIALSYNC",
      template: "%s | SOCIALSYNC",
    });
    expect(loginMetadata.title).toBe("Sign In");
    expect(registerMetadata.title).toBe("Create Account");
    expect(forgotPasswordMetadata.title).toBe("Forgot Password");
    expect(resetPasswordMetadata.title).toBe("Reset Password");
    expect(verifyEmailMetadata.title).toBe("Verify Email");
    // Donor & Moderator inherit root "%s | SOCIALSYNC" without duplicating "SOCIALSYNC —"
    expect(donorLayoutMetadata.title).toBe("Donor Workspace");
    expect(moderatorLayoutMetadata.title).toBe("Moderator Workspace");
  });

  it("DEF-06: provides unambiguous password input and per-field toggle labels with aria-controls", async () => {
    const user = userEvent.setup();
    function Wrapper() {
      const [val, setVal] = React.useState("Secret123!");
      return (
        <PasswordInput
          id="pw-field"
          name="password"
          label="Password"
          value={val}
          onChange={setVal}
        />
      );
    }

    const { unmount } = render(<Wrapper />);
    const input = screen.getByLabelText("Password", { exact: true });
    const toggle = screen.getByRole("button", { name: "Show password", exact: true });

    expect(input.tagName).toBe("INPUT");
    expect(input).toHaveAttribute("type", "password");
    expect(toggle).toHaveAttribute("aria-controls", "pw-field");
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await user.click(toggle);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Keyboard activation toggles back
    toggle.focus();
    await user.keyboard("{Enter}");
    expect(input).toHaveAttribute("type", "password");
    unmount();

    // RegisterForm exposes distinct toggle names for Password vs Confirm password
    render(
      <AuthContext.Provider value={makeAuth("DONOR")}>
        <RegisterForm />
      </AuthContext.Provider>
    );
    expect(screen.getByRole("button", { name: "Show password", exact: true })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show confirm password", exact: true })
    ).toBeInTheDocument();
  });
});
