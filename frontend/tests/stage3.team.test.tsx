import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";
import { AcceptInvitationView } from "@/features/ngo/components/AcceptInvitationView";
import { NgoLayoutClient } from "@/features/ngo/components/NgoLayoutClient";
import { TeamManagement } from "@/features/ngo/components/TeamManagement";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import {
  clearPendingInvitationToken,
  getPendingInvitationToken,
} from "@/features/ngo/services/invitation-continuation";
import type { TenantNgoDto } from "@/features/ngo/types/ngo.types";
import { AuthContext } from "@/providers/AuthProvider";

let mockPathname = "/ngo/team";
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

const sampleNgo: TenantNgoDto = {
  id: "676f1234567890abcdef1111",
  organizationName: "Seva Care Foundation",
  registrationNumber: "NGO-MH-2026-001",
  description: "Community healthcare and food relief.",
  focusAreas: ["Healthcare"],
  address: { line1: "12 MG Road", city: "Pune", state: "MH", country: "India" },
  contactEmail: "admin@sevacare.org",
  verificationStatus: "VERIFIED",
};

function makeUser(id = "user-owner", email = "owner@sevacare.org"): SafeUserDto {
  return {
    id,
    fullName: "Asha Owner",
    email,
    role: "NGO_ADMIN",
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
}

function makeAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: makeUser(),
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

function makeWorkspace(role: "NGO_OWNER" | "NGO_ADMIN" | "COORDINATOR"): NgoWorkspaceContextValue {
  return {
    memberships: [
      {
        id: "mem-actor",
        userId: "user-owner",
        ngoProfileId: sampleNgo.id,
        role,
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

beforeEach(() => {
  mockPathname = "/ngo/team";
  mockSearchParams = new URLSearchParams();
  clearPendingInvitationToken();
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Stage 3 — Module 4 NGO Team Management & Invitations", () => {
  it("shows Team & Invitations nav link for NGO_OWNER and hides it for COORDINATOR", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/me/memberships")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { memberships: makeWorkspace("NGO_OWNER").memberships },
          })
        );
      }
      if (url.includes(`/ngos/${sampleNgo.id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: { ngo: sampleNgo } }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: { unreadCount: 0 } }));
    });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoLayoutClient>
          <div>Team Child</div>
        </NgoLayoutClient>
      </AuthContext.Provider>
    );
    expect(await screen.findByRole("link", { name: /Team & Invitations/i })).toBeInTheDocument();
    unmount();

    fetchSpy.mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/me/memberships")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { memberships: makeWorkspace("COORDINATOR").memberships },
          })
        );
      }
      if (url.includes(`/ngos/${sampleNgo.id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: { ngo: sampleNgo } }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: { unreadCount: 0 } }));
    });

    render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoLayoutClient>
          <div>Team Child</div>
        </NgoLayoutClient>
      </AuthContext.Provider>
    );
    await waitFor(() => {
      expect(screen.getByText("Team Child")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: /Team & Invitations/i })).not.toBeInTheDocument();
  });

  it("blocks specialist roles from viewing TeamManagement directly", () => {
    render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoWorkspaceContext.Provider value={makeWorkspace("COORDINATOR")}>
          <TeamManagement />
        </NgoWorkspaceContext.Provider>
      </AuthContext.Provider>
    );
    expect(screen.getByText(/Team management restricted/i)).toBeInTheDocument();
  });

  it("renders members, fallback for deleted users, honest disabled-email invite feedback, role changes, reissue, revoke, and suspend confirmation", async () => {
    const user = userEvent.setup();
    const apiCalls: Array<{ method: string; url: string; body?: unknown }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      apiCalls.push({ method, url, body });

      if (method === "GET" && url.includes("/members")) {
        return Promise.resolve(
          paginated([
            {
              id: "mem-actor",
              userId: "user-owner",
              ngoProfileId: sampleNgo.id,
              role: "NGO_OWNER",
              status: "ACTIVE",
              membershipVersion: 1,
              memberName: "Asha Owner",
              memberEmail: "owner@sevacare.org",
              joinedAt: "2026-12-01T00:00:00.000Z",
            },
            {
              id: "mem-coord",
              userId: "user-coord",
              ngoProfileId: sampleNgo.id,
              role: "COORDINATOR",
              status: "ACTIVE",
              membershipVersion: 2,
              memberName: "Riya Coord",
              memberEmail: "riya@sevacare.org",
              joinedAt: "2026-12-02T00:00:00.000Z",
            },
            {
              id: "mem-deleted",
              userId: "user-del",
              ngoProfileId: sampleNgo.id,
              role: "FINANCE_MANAGER",
              status: "ACTIVE",
              membershipVersion: 1,
              joinedAt: "2026-12-03T00:00:00.000Z",
            },
          ])
        );
      }
      if (method === "GET" && url.includes("/invitations")) {
        return Promise.resolve(
          paginated([
            {
              id: "inv-1",
              ngoProfileId: sampleNgo.id,
              invitedByUserId: "user-owner",
              email: "pending@sevacare.org",
              role: "CAMPAIGN_MANAGER",
              status: "PENDING",
              tokenVersion: 1,
              expiresAt: "2027-02-01T00:00:00.000Z",
              emailDeliveryStatus: "DISABLED",
              emailDeliveryAttempts: 1,
              emailDeliveryProvider: "disabled",
            },
          ])
        );
      }
      if (method === "POST" && url.endsWith("/invitations")) {
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              data: {
                invitation: {
                  id: "inv-2",
                  ngoProfileId: sampleNgo.id,
                  invitedByUserId: "user-owner",
                  email: body.email,
                  role: body.role,
                  status: "PENDING",
                  tokenVersion: 1,
                  expiresAt: "2027-02-05T00:00:00.000Z",
                  emailDeliveryStatus: "DISABLED",
                  emailDeliveryAttempts: 1,
                  emailDeliveryProvider: "disabled",
                },
                emailDelivery: { delivered: false, provider: "disabled" },
              },
            },
            201
          )
        );
      }
      if (method === "POST" && url.includes("/invitations/inv-1/reissue")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              invitation: { id: "inv-1", emailDeliveryStatus: "DISABLED" },
              emailDelivery: { delivered: false, provider: "disabled" },
            },
          })
        );
      }
      return Promise.resolve(jsonResponse({ success: true, data: { membership: {}, invitation: {} } }));
    });

    render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoWorkspaceContext.Provider value={makeWorkspace("NGO_OWNER")}>
          <TeamManagement />
        </NgoWorkspaceContext.Provider>
      </AuthContext.Provider>
    );

    expect(await screen.findByText("Asha Owner")).toBeInTheDocument();
    expect(screen.getByText("Riya Coord")).toBeInTheDocument();
    expect(screen.getByText("Member unavailable")).toBeInTheDocument();
    expect(screen.getByText("Email Disabled")).toBeInTheDocument();

    // Invite form must not include NGO_OWNER
    const inviteRoleOptions = Array.from(
      screen.getByLabelText("Role").querySelectorAll("option")
    ).map((o) => o.value);
    expect(inviteRoleOptions).not.toContain("NGO_OWNER");

    // Invite with disabled email reports honest warning (never claims delivered)
    await user.type(screen.getByLabelText("Email address"), "new@sevacare.org");
    await user.click(screen.getByRole("button", { name: /Send Invitation/i }));
    expect(
      await screen.findByText(/email delivery is currently disabled/i)
    ).toBeInTheDocument();

    // Role change sends expectedVersion
    const roleSelect = screen.getByLabelText("Role for Riya Coord");
    await user.selectOptions(roleSelect, "FINANCE_MANAGER");
    await waitFor(() => {
      expect(
        apiCalls.some(
          (c) =>
            c.method === "PATCH" &&
            c.url.includes("/members/mem-coord/role") &&
            (c.body as Record<string, unknown>).newRole === "FINANCE_MANAGER" &&
            (c.body as Record<string, unknown>).expectedVersion === 2
        )
      ).toBe(true);
    });

    // Reissue invitation
    await user.click(screen.getByRole("button", { name: "Reissue" }));
    await waitFor(() => {
      expect(
        apiCalls.some((c) => c.method === "POST" && c.url.includes("/invitations/inv-1/reissue"))
      ).toBe(true);
    });

    // Suspend requires ConfirmDecisionModal confirmation
    const suspendButtons = screen.getAllByRole("button", { name: "Suspend" });
    await user.click(suspendButtons[0]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Suspend Member" }));
    await waitFor(() => {
      expect(
        apiCalls.some((c) => c.method === "POST" && c.url.includes("/members/mem-coord/suspend"))
      ).toBe(true);
    });

    // Revoke invitation requires confirmation modal
    await user.click(screen.getByRole("button", { name: "Revoke" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revoke Invitation" }));
    await waitFor(() => {
      expect(
        apiCalls.some((c) => c.method === "POST" && c.url.includes("/invitations/inv-1/revoke"))
      ).toBe(true);
    });
  });

  it("handles AcceptInvitationView unauthenticated continuation, error states, and successful acceptance with URL scrubbing", async () => {
    const user = userEvent.setup();
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");
    mockPathname = "/invitations/accept";
    mockSearchParams = new URLSearchParams("token=abcdefghijklmnopqrstuvwxyz123456");

    // 1. Unauthenticated -> scrubs URL immediately, stores in-memory only, and sign-in link has NO raw token!
    const { unmount } = render(
      <AuthContext.Provider value={makeAuth({ isAuthenticated: false, user: null })}>
        <AcceptInvitationView />
      </AuthContext.Provider>
    );
    const signInLink = screen.getByRole("link", { name: /Sign In to Continue/i });
    expect(signInLink).toHaveAttribute("href", "/login?next=%2Finvitations%2Faccept");
    expect(signInLink.getAttribute("href")).not.toContain("abcdefghijklmnopqrstuvwxyz123456");
    expect(getPendingInvitationToken()).toBe("abcdefghijklmnopqrstuvwxyz123456");
    await waitFor(() => {
      expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/invitations/accept");
    });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    unmount();

    // 1b. After login, mounting AcceptInvitationView with empty URL query resumes token from memory!
    mockSearchParams = new URLSearchParams();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          invitation: { id: "inv-cont", status: "ACCEPTED" },
          membership: {
            id: "mem-cont",
            userId: "user-owner",
            ngoProfileId: sampleNgo.id,
            role: "COORDINATOR",
            status: "ACTIVE",
            membershipVersion: 1,
            joinedAt: "2027-01-01T00:00:00.000Z",
          },
        },
      })
    );
    const { unmount: unmountCont } = render(
      <AuthContext.Provider value={makeAuth()}>
        <AcceptInvitationView />
      </AuthContext.Provider>
    );
    expect(screen.queryByLabelText("Invitation token")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Accept Invitation/i }));
    expect(await screen.findByText("Invitation accepted")).toBeInTheDocument();
    expect(getPendingInvitationToken()).toBeNull();
    unmountCont();

    // Restore URL token for error-state matrix below
    mockSearchParams = new URLSearchParams("token=abcdefghijklmnopqrstuvwxyz123456");

    // 2. Expired / Revoked / Already Accepted / Invalid error states + Success
    const errorCases = [
      { code: "INVITATION_EXPIRED", heading: "Invitation expired" },
      { code: "INVITATION_REVOKED", heading: "Invitation revoked" },
      { code: "INVITATION_ALREADY_ACCEPTED", heading: "Invitation already used" },
      { code: "INVITATION_INVALID", heading: "Invalid invitation" },
    ];

    for (const tc of errorCases) {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({ success: false, message: tc.heading, code: tc.code }, tc.code === "INVITATION_ALREADY_ACCEPTED" ? 409 : 400)
      );
      const { unmount: u } = render(
        <AuthContext.Provider value={makeAuth()}>
          <AcceptInvitationView />
        </AuthContext.Provider>
      );
      await user.click(screen.getByRole("button", { name: /Accept Invitation/i }));
      expect(await screen.findByText(tc.heading)).toBeInTheDocument();
      u();
    }

    // 3. Successful acceptance scrubs token from URL
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          invitation: { id: "inv-ok", status: "ACCEPTED" },
          membership: {
            id: "mem-new",
            userId: "user-owner",
            ngoProfileId: sampleNgo.id,
            role: "COORDINATOR",
            status: "ACTIVE",
            membershipVersion: 1,
            joinedAt: "2027-01-01T00:00:00.000Z",
          },
        },
      })
    );
    render(
      <AuthContext.Provider value={makeAuth()}>
        <AcceptInvitationView />
      </AuthContext.Provider>
    );
    await user.click(screen.getByRole("button", { name: /Accept Invitation/i }));
    expect(await screen.findByText("Invitation accepted")).toBeInTheDocument();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/invitations/accept");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("shows distinct Dev Outbox feedback on invite/reissue and scrubs URL token immediately when authenticated", async () => {
    const user = userEvent.setup();
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "GET" && url.includes("/members")) {
        return Promise.resolve(paginated([]));
      }
      if (method === "GET" && url.includes("/invitations")) {
        return Promise.resolve(
          paginated([
            {
              id: "inv-dev",
              ngoProfileId: sampleNgo.id,
              invitedByUserId: "user-owner",
              email: "dev@sevacare.org",
              role: "COORDINATOR",
              status: "PENDING",
              tokenVersion: 1,
              expiresAt: "2027-02-01T00:00:00.000Z",
              emailDeliveryStatus: "DISABLED",
              emailDeliveryAttempts: 1,
              emailDeliveryProvider: "dev_outbox",
            },
          ])
        );
      }
      if (method === "POST" && url.endsWith("/invitations")) {
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              data: {
                invitation: {
                  id: "inv-dev-2",
                  ngoProfileId: sampleNgo.id,
                  invitedByUserId: "user-owner",
                  email: "dev2@sevacare.org",
                  role: "COORDINATOR",
                  status: "PENDING",
                  tokenVersion: 1,
                  expiresAt: "2027-02-01T00:00:00.000Z",
                  emailDeliveryStatus: "DISABLED",
                  emailDeliveryAttempts: 1,
                  emailDeliveryProvider: "dev_outbox",
                },
                emailDelivery: { delivered: false, provider: "dev_outbox" },
              },
            },
            201
          )
        );
      }
      if (method === "POST" && url.includes("/invitations/inv-dev/reissue")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              invitation: {
                id: "inv-dev",
                emailDeliveryStatus: "DISABLED",
                emailDeliveryProvider: "dev_outbox",
              },
              emailDelivery: { delivered: false, provider: "dev_outbox" },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: {
            invitation: { id: "inv-ok", status: "ACCEPTED" },
            membership: {
              id: "mem-new",
              userId: "user-owner",
              ngoProfileId: sampleNgo.id,
              role: "COORDINATOR",
              status: "ACTIVE",
              membershipVersion: 1,
              joinedAt: "2027-01-01T00:00:00.000Z",
            },
          },
        })
      );
    });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoWorkspaceContext.Provider value={makeWorkspace("NGO_OWNER")}>
          <TeamManagement />
        </NgoWorkspaceContext.Provider>
      </AuthContext.Provider>
    );

    expect(await screen.findByText("Dev Outbox")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email address"), "dev2@sevacare.org");
    await user.click(screen.getByRole("button", { name: /Send Invitation/i }));
    expect(
      await screen.findByText(/captured in the local development outbox \(not emailed\)/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reissue" }));
    expect(
      await screen.findByText(/Previous link is now invalid.*captured in the local development outbox/i)
    ).toBeInTheDocument();
    unmount();

    // Authenticated AcceptInvitationView scrubs token from visible URL immediately on mount.
    mockPathname = "/invitations/accept";
    mockSearchParams = new URLSearchParams("token=abcdefghijklmnopqrstuvwxyz123456");
    render(
      <AuthContext.Provider value={makeAuth()}>
        <AcceptInvitationView />
      </AuthContext.Provider>
    );
    await waitFor(() => {
      expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/invitations/accept");
    });
    expect(screen.queryByLabelText("Invitation token")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Accept Invitation/i }));
    expect(await screen.findByText("Invitation accepted")).toBeInTheDocument();
  });
});
