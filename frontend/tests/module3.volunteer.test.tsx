import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AuthContextValue,
  SafeUserDto,
} from "@/features/auth/types/auth.types";
import { MyRegistrationsAttendance } from "@/features/volunteer/components/MyRegistrationsAttendance";
import { OpportunityDetails } from "@/features/volunteer/components/OpportunityDetails";
import { VolunteerDashboard } from "@/features/volunteer/components/VolunteerDashboard";
import { VolunteerLayoutClient } from "@/features/volunteer/components/VolunteerLayoutClient";
import { VolunteerOpportunities } from "@/features/volunteer/components/VolunteerOpportunities";
import { VolunteerProfileForm } from "@/features/volunteer/components/VolunteerProfileForm";
import type {
  VolunteerOpportunityDto,
  VolunteerProfileDto,
  VolunteerShiftDto,
} from "@/features/volunteer/types/volunteer.types";
import {
  computeRuleBasedMatch,
  getRemainingSeats,
} from "@/features/volunteer/validators/volunteer.validators";
import { AuthContext } from "@/providers/AuthProvider";

const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  usePathname: () => "/volunteer",
  useSearchParams: () => new URLSearchParams(),
}));

function makeUser(role: SafeUserDto["role"]): SafeUserDto {
  return {
    id: `user-${role.toLowerCase()}`,
    fullName: "Riya Kulkarni",
    email: `${role.toLowerCase()}@socialsync.org`,
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
}

function makeAuth(
  role: SafeUserDto["role"],
  overrides: Partial<AuthContextValue> = {}
): AuthContextValue {
  return {
    user: makeUser(role),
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
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function paginatedResponse<T>(items: T[], total = items.length, limit = 10) {
  return jsonResponse({
    success: true,
    message: "ok",
    data: {
      items,
      pagination: {
        page: 1,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        hasNextPage: total > limit,
        hasPrevPage: false,
      },
    },
  });
}

const sampleProfile: VolunteerProfileDto = {
  userId: "user-volunteer",
  skills: ["first aid", "logistics"],
  interests: ["healthcare"],
  availability: [{ dayOfWeek: 6, startTime: "09:00", endTime: "13:00" }],
  preferredLocation: {
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    remoteAvailable: true,
  },
  experienceYears: 3,
  experienceSummary: "Community health volunteer.",
  isProfileComplete: true,
  isPublicDirectoryVisible: false,
  totalVerifiedHours: 14,
};

const sampleOpportunity: VolunteerOpportunityDto = {
  _id: "676f1234567890abcdef1001",
  ngoProfileId: "676f1234567890abcdef2001",
  title: "Mobile Health Camp Support",
  description: "Assist nurses with triage registration and supply kits.",
  requiredSkills: ["first aid", "logistics"],
  location: {
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    venue: "Shivajinagar Center",
    isRemote: false,
  },
  requiredVolunteers: 10,
  status: "OPEN",
};

const sampleShifts: VolunteerShiftDto[] = [
  {
    _id: "676f1234567890abcdef3001",
    opportunityId: sampleOpportunity._id,
    ngoProfileId: sampleOpportunity.ngoProfileId,
    title: "Morning Setup Shift",
    startTime: "2027-01-10T04:00:00.000Z",
    endTime: "2027-01-10T08:00:00.000Z",
    location: "Shivajinagar Center",
    maxCapacity: 5,
    confirmedCount: 3,
    status: "SCHEDULED",
  },
  {
    _id: "676f1234567890abcdef3002",
    opportunityId: sampleOpportunity._id,
    ngoProfileId: sampleOpportunity.ngoProfileId,
    title: "Afternoon Full Shift",
    startTime: "2027-01-10T09:00:00.000Z",
    endTime: "2027-01-10T13:00:00.000Z",
    location: "Shivajinagar Center",
    maxCapacity: 4,
    confirmedCount: 4,
    status: "SCHEDULED",
  },
];

const sampleRegistration = {
  _id: "676f1234567890abcdef4001",
  volunteerUserId: "user-volunteer",
  opportunityId: sampleOpportunity._id,
  shiftId: "676f1234567890abcdef3999",
  ngoProfileId: sampleOpportunity.ngoProfileId,
  applicationDate: "2026-12-20T10:00:00.000Z",
  status: "APPROVED" as const,
  approvedAt: "2026-12-20T10:00:00.000Z",
};

const sampleAttendance = {
  _id: "676f1234567890abcdef5001",
  registrationId: "676f1234567890abcdef4002",
  shiftId: "676f1234567890abcdef3001",
  volunteerUserId: "user-volunteer",
  ngoProfileId: sampleOpportunity.ngoProfileId,
  checkInTime: "2026-12-15T04:00:00.000Z",
  checkOutTime: "2026-12-15T08:00:00.000Z",
  hoursLogged: 4,
  status: "PRESENT" as const,
  verifiedBy: "676f1234567890abcdef9999",
  verifiedAt: "2026-12-15T09:00:00.000Z",
  notes: "Great coordination support.",
};

afterEach(() => {
  vi.restoreAllMocks();
  mockReplace.mockReset();
});

describe("Module 3 — Volunteer Helpers", () => {
  it("computes deterministic rule-based match scores accurately", () => {
    const match = computeRuleBasedMatch(sampleProfile, sampleOpportunity);
    expect(match).not.toBeNull();
    expect(match!.score).toBe(100);
    expect(match!.matchedSkills).toEqual(["first aid", "logistics"]);
    expect(match!.locationMatched).toBe(true);
  });

  it("never returns negative remaining shift seats", () => {
    expect(getRemainingSeats(5, 3)).toBe(2);
    expect(getRemainingSeats(4, 4)).toBe(0);
    expect(getRemainingSeats(4, 7)).toBe(0);
  });
});

describe("Module 3 — RoleGuard & Layout", () => {
  it("blocks non-volunteer users from the volunteer workspace", () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ success: true, message: "ok", data: { unreadCount: 0 } })
    );

    render(
      <AuthContext.Provider value={makeAuth("DONOR")}>
        <VolunteerLayoutClient>
          <div>Private Volunteer Content</div>
        </VolunteerLayoutClient>
      </AuthContext.Provider>
    );

    expect(screen.getByText(/Volunteer workspace restricted/i)).toBeInTheDocument();
    expect(screen.queryByText("Private Volunteer Content")).not.toBeInTheDocument();
  });

  it("allows VOLUNTEER users into the workspace with module navigation", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ success: true, message: "ok", data: { unreadCount: 2 } })
    );

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <VolunteerLayoutClient>
          <div>Volunteer Child Ready</div>
        </VolunteerLayoutClient>
      </AuthContext.Provider>
    );

    expect(screen.getByText("Volunteer Child Ready")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Opportunities/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /My Registrations/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Skills & Availability/i })).toBeInTheDocument();
  });
});

describe("Module 3 — VolunteerDashboard", () => {
  it("renders verified hours, registrations, opportunities, and incomplete banner on 404 profile", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/volunteers/me/profile")) {
        return Promise.resolve(
          jsonResponse({ success: false, message: "Not found" }, 404)
        );
      }
      if (url.includes("/volunteers/me/registrations")) {
        return Promise.resolve(paginatedResponse([sampleRegistration], 1));
      }
      if (url.includes("/volunteers/me/attendance")) {
        return Promise.resolve(paginatedResponse([sampleAttendance], 1));
      }
      if (url.includes("/opportunities")) {
        return Promise.resolve(paginatedResponse([sampleOpportunity], 1));
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <VolunteerDashboard />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Welcome back, Riya/i)).toBeInTheDocument();
    });
    expect(screen.getByText("4h")).toBeInTheDocument();
    expect(
      screen.getByText(/Complete your Skills & Availability profile/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Mobile Health Camp Support/i).length).toBeGreaterThanOrEqual(1);
  });
});

describe("Module 3 — VolunteerOpportunities", () => {
  it("renders open opportunities with rule-based match badge", async () => {
    const approvalOpp: VolunteerOpportunityDto = {
      ...sampleOpportunity,
      _id: "676f1234567890abcdef1002",
      title: "Field Triage Screening",
      registrationMode: "NGO_APPROVAL_REQUIRED",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/volunteers/me/profile")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { profile: sampleProfile } })
        );
      }
      return Promise.resolve(paginatedResponse([sampleOpportunity, approvalOpp], 2));
    });

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <VolunteerOpportunities />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Mobile Health Camp Support")).toBeInTheDocument();
      expect(screen.getByText("Field Triage Screening")).toBeInTheDocument();
    });
    expect(screen.getAllByText("100% match").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Instant Confirmation")).toBeInTheDocument();
    expect(screen.getByText("Approval Required")).toBeInTheDocument();
  });
});

describe("Module 3 — OpportunityDetails", () => {
  it("enforces full-capacity shifts and registers for an available shift", async () => {
    const user = userEvent.setup();
    let capturedRegisterInit: RequestInit | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/register")) {
        capturedRegisterInit = init;
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              message: "Registered",
              data: {
                registration: {
                  ...sampleRegistration,
                  _id: "reg-new",
                  shiftId: sampleShifts[0]._id,
                  status: "APPROVED",
                },
              },
            },
            201
          )
        );
      }
      if (url.includes(`/opportunities/${sampleOpportunity._id}`)) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { opportunity: sampleOpportunity, shifts: sampleShifts },
          })
        );
      }
      if (url.includes("/volunteers/me/profile")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { profile: sampleProfile } })
        );
      }
      if (url.includes("/volunteers/me/registrations")) {
        return Promise.resolve(paginatedResponse([], 0));
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <OpportunityDetails opportunityId={sampleOpportunity._id} />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Morning Setup Shift")).toBeInTheDocument();
    });

    // Legacy opportunity without registrationMode displays Instant Confirmation default
    expect(screen.getByText("Instant Confirmation")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: /Shift Full/i })
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Register for Shift/i }));
    await user.click(screen.getByRole("button", { name: /Confirm Registration/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/You are registered for "Morning Setup Shift"/i)
      ).toBeInTheDocument();
    });

    // Must never send client-controlled initialStatus
    expect(capturedRegisterInit?.body).toBeUndefined();
    // APPROVED increments local confirmedCount (3 -> 4)
    expect(screen.getAllByText(/Capacity:/i)[0].textContent).toContain("4 / 5 confirmed");
  });

  it("handles NGO_APPROVAL_REQUIRED without sending initialStatus, without incrementing confirmedCount, and labels PENDING as Pending Approval", async () => {
    const user = userEvent.setup();
    let capturedRegisterInit: RequestInit | undefined;
    const approvalOpp: VolunteerOpportunityDto = {
      ...sampleOpportunity,
      _id: "676f1234567890abcdef1009",
      registrationMode: "NGO_APPROVAL_REQUIRED",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/register")) {
        capturedRegisterInit = init;
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              message: "Volunteer registration submitted for NGO approval",
              data: {
                registration: {
                  ...sampleRegistration,
                  _id: "reg-pending-1",
                  opportunityId: approvalOpp._id,
                  shiftId: sampleShifts[0]._id,
                  status: "PENDING",
                  approvedAt: undefined,
                },
              },
            },
            201
          )
        );
      }
      if (url.includes(`/opportunities/${approvalOpp._id}`)) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { opportunity: approvalOpp, shifts: sampleShifts },
          })
        );
      }
      if (url.includes("/volunteers/me/profile")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { profile: sampleProfile } })
        );
      }
      if (url.includes("/volunteers/me/registrations")) {
        return Promise.resolve(paginatedResponse([], 0));
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <OpportunityDetails opportunityId={approvalOpp._id} />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("NGO Approval Required")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/does not reserve a shift slot until an NGO administrator approves it/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Apply for Shift/i }));
    await user.click(screen.getByRole("button", { name: /Submit Application/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/application for "Morning Setup Shift" is pending NGO approval/i)
      ).toBeInTheDocument();
    });

    expect(capturedRegisterInit?.body).toBeUndefined();
    // PENDING must NOT increment confirmedCount (stays 3 / 5)
    expect(screen.getAllByText(/Capacity:/i)[0].textContent).toContain("3 / 5 confirmed");
    // Must show Pending Approval, not Registered
    expect(screen.getByText("Pending Approval")).toBeInTheDocument();
  });
});

describe("Module 3 — VolunteerProfileForm", () => {
  it("validates required city and saves updated profile", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "PUT" && url.includes("/volunteers/me/profile")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "saved",
            data: { profile: sampleProfile },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({ success: false, message: "Not found" }, 404)
      );
    });

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <VolunteerProfileForm />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/^City \*/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Save Profile/i }));
    expect(
      await screen.findByText(/City must be at least 2 characters/i)
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^City \*/i), "Pune");
    await user.type(screen.getByLabelText(/^State \*/i), "Maharashtra");
    await user.click(screen.getByRole("button", { name: /First Aid/i }));
    await user.click(screen.getByRole("button", { name: /Save Profile/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Your volunteer profile has been saved/i)
      ).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/volunteers/me/profile"),
      expect.objectContaining({ method: "PUT" })
    );
  });
});

describe("Module 3 — MyRegistrationsAttendance", () => {
  it("withdraws an active registration and switches to attendance tab", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/withdraw")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "withdrawn",
            data: {
              registration: {
                ...sampleRegistration,
                status: "WITHDRAWN",
                cancelReason: "Schedule conflict",
              },
            },
          })
        );
      }
      if (url.includes("/volunteers/me/registrations")) {
        return Promise.resolve(paginatedResponse([sampleRegistration], 1));
      }
      if (url.includes("/volunteers/me/attendance")) {
        return Promise.resolve(paginatedResponse([sampleAttendance], 1));
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    render(
      <AuthContext.Provider value={makeAuth("VOLUNTEER")}>
        <MyRegistrationsAttendance />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Withdraw" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await user.type(
      screen.getByLabelText(/Reason for withdrawing/i),
      "Schedule conflict"
    );
    await user.click(
      screen.getByRole("button", { name: /Withdraw Registration/i })
    );

    await waitFor(() => {
      expect(
        screen.getByText(/registration has been withdrawn/i)
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /Attendance History/i }));
    expect(await screen.findByText(/Great coordination support/i)).toBeInTheDocument();
  });
});
