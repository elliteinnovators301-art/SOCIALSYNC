import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import AccountPage from "@/app/(public)/account/page";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { AuthContext } from "@/providers/AuthProvider";
import type {
  AuthContextValue,
  SafeUserDto,
} from "@/features/auth/types/auth.types";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import { CampaignUpdatesManager } from "@/features/ngo/components/CampaignUpdatesManager";
import type { NgoMembershipRole } from "@/features/ngo/types/ngo.types";
import { NotificationProvider } from "@/features/notifications/context/NotificationProvider";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

const USER_ID = "507f1f77bcf86cd799439011";
const NGO_ID = "507f1f77bcf86cd799439012";
const CAMP_ID = "507f1f77bcf86cd799439013";
const CONSENT_ACTIVE = "507f1f77bcf86cd799439031";
const CONSENT_WITHDRAWN = "507f1f77bcf86cd799439032";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const sampleUser: SafeUserDto = {
  id: USER_ID,
  fullName: "Priya Sharma",
  email: "priya@example.org",
  role: "DONOR",
  accountStatus: "ACTIVE",
  emailVerified: true,
};

function makeAuth(user: SafeUserDto | null): AuthContextValue {
  return {
    user,
    isAuthenticated: Boolean(user),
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
  };
}

function makeWorkspace(role: NgoMembershipRole): NgoWorkspaceContextValue {
  return {
    memberships: [
      {
        id: "mem-1",
        ngoProfileId: NGO_ID,
        role,
        status: "ACTIVE",
        organizationName: "Hope Relief",
      },
    ],
    activeNgoId: NGO_ID,
    activeNgo: {
      id: NGO_ID,
      organizationName: "Hope Relief",
      registrationNumber: "REG-001",
      description: "Verified NGO",
      focusAreas: ["HEALTHCARE"],
      address: { city: "Pune", state: "MH", country: "India" },
      contactEmail: "hope@example.org",
      verificationStatus: "VERIFIED",
    },
    loading: false,
    error: null,
    setActiveNgoId: vi.fn(),
    refreshWorkspace: vi.fn().mockResolvedValue(undefined),
  };
}

describe("Module 6 Stage 4 — Option A Minimal Frontend Polish", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders Notifications link pointing to /notifications on /account", async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { unreadCount: 2 } })
        );
      }
      if (url.includes("/consents/me")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [],
              pagination: {
                page: 1,
                limit: 10,
                total: 0,
                totalPages: 0,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({ success: true, message: "ok", data: { memberships: [] } })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth(sampleUser)}>
        <NotificationProvider pollIntervalMs={0}>
          <AccountPage />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    const main = screen.getByRole("main");
    const notifLink = within(main).getByRole("link", { name: "Notifications" });
    expect(notifLink).toHaveAttribute("href", "/notifications");
  });

  it("shows notification bell and mobile Notifications link for authenticated users", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, message: "ok", data: { unreadCount: 3 } })
    );

    render(
      <AuthContext.Provider value={makeAuth(sampleUser)}>
        <NotificationProvider pollIntervalMs={0}>
          <PublicNavbar />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByLabelText("3 unread notifications").length).toBeGreaterThan(0);
    });

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(
      within(mobileNav).getByRole("link", { name: "Notifications" })
    ).toHaveAttribute("href", "/notifications");
    expect(
      within(mobileNav).getByRole("link", { name: "My Account" })
    ).toHaveAttribute("href", "/account");
  });

  it("hides notification controls for guests and preserves Login/Create Account links", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(
      <AuthContext.Provider value={makeAuth(null)}>
        <NotificationProvider pollIntervalMs={0}>
          <PublicNavbar />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    expect(screen.queryByLabelText(/unread notifications/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Notifications" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Login" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Create Account" })).toHaveAttribute("href", "/register");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows consent picker for authorized roles, submits selected active GRANTED IDs, and resets selection after publish", async () => {
    const user = userEvent.setup();
    let capturedPostBody: Record<string, unknown> | null = null;

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/consents/campaign/${CAMP_ID}`)) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [
                {
                  id: CONSENT_ACTIVE,
                  userId: USER_ID,
                  consentType: "BENEFICIARY_STORY_PUBLICATION",
                  status: "GRANTED",
                  policyVersion: "1.0",
                  campaignId: CAMP_ID,
                  consentedAt: "2027-01-01T10:00:00.000Z",
                },
                {
                  id: CONSENT_WITHDRAWN,
                  userId: USER_ID,
                  consentType: "BENEFICIARY_MEDIA_PUBLICATION",
                  status: "WITHDRAWN",
                  policyVersion: "1.0",
                  campaignId: CAMP_ID,
                  consentedAt: "2027-01-01T11:00:00.000Z",
                  withdrawnAt: "2027-01-01T11:00:00.000Z",
                },
              ],
              pagination: {
                page: 1,
                limit: 10,
                total: 2,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          })
        );
      }
      if (url.endsWith(`/campaigns/${CAMP_ID}/updates`) && init?.method === "POST") {
        capturedPostBody = JSON.parse(String(init.body));
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              message: "ok",
              data: {
                update: {
                  id: "upd-1",
                  campaignId: CAMP_ID,
                  title: "Milestone 1",
                  description: "Delivered first batch of relief kits.",
                  mediaUrls: [],
                  updateDate: "2027-01-02T00:00:00.000Z",
                },
              },
            },
            201
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            campaign: {
              id: CAMP_ID,
              ngoProfileId: NGO_ID,
              title: "Winter Relief",
              slug: "winter-relief",
              summary: "Winter supplies drive.",
              description: "Warm blankets and kits.",
              category: "SHELTER",
              status: "ACTIVE",
              goalAmountMinor: 100000,
              totalRaisedMinor: 25000,
              currency: "INR",
              location: { city: "Pune", state: "MH", country: "India" },
              startDate: "2027-01-01T00:00:00.000Z",
              endDate: "2027-02-01T00:00:00.000Z",
            },
            updates: [],
          },
        })
      );
    });

    for (const allowedRole of ["NGO_OWNER", "NGO_ADMIN", "CAMPAIGN_MANAGER"] as const) {
      const { unmount } = render(
        <NgoWorkspaceContext.Provider value={makeWorkspace(allowedRole)}>
          <CampaignUpdatesManager campaignId={CAMP_ID} />
        </NgoWorkspaceContext.Provider>
      );

      expect(
        await screen.findByText("Beneficiary Consents for Campaign Updates")
      ).toBeInTheDocument();

      if (allowedRole === "CAMPAIGN_MANAGER") {
        const activeCb = await screen.findByLabelText(
          `Link consent …${CONSENT_ACTIVE.slice(-6)}`
        );
        const withdrawnCb = screen.getByLabelText(
          `Link consent …${CONSENT_WITHDRAWN.slice(-6)}`
        );
        expect(activeCb).toBeEnabled();
        expect(withdrawnCb).toBeDisabled();

        await user.click(activeCb);
        expect(
          screen.getByText(/1 active beneficiary consent record\(s\) linked/i)
        ).toBeInTheDocument();

        await user.type(screen.getByLabelText("Update title"), "Milestone 1");
        await user.type(
          screen.getByLabelText("Update description"),
          "Delivered first batch of relief kits."
        );
        await user.click(screen.getByRole("button", { name: "Publish Update" }));

        await waitFor(() => {
          expect(capturedPostBody).toMatchObject({
            title: "Milestone 1",
            consentRecordIds: [CONSENT_ACTIVE],
          });
          expect(activeCb).not.toBeChecked();
          expect(
            screen.queryByText(/active beneficiary consent record\(s\) linked/i)
          ).not.toBeInTheDocument();
        });
      }

      unmount();
    }
  });

  it("hides consent picker and skips consent fetch for FINANCE_MANAGER and COORDINATOR", async () => {
    const fetchSpy = vi.fn().mockImplementation(() =>
      Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            campaign: {
              id: CAMP_ID,
              ngoProfileId: NGO_ID,
              title: "Winter Relief",
              slug: "winter-relief",
              summary: "Winter supplies drive.",
              description: "Warm blankets and kits.",
              category: "SHELTER",
              status: "ACTIVE",
              goalAmountMinor: 100000,
              totalRaisedMinor: 25000,
              currency: "INR",
              location: { city: "Pune", state: "MH", country: "India" },
              startDate: "2027-01-01T00:00:00.000Z",
              endDate: "2027-02-01T00:00:00.000Z",
            },
            updates: [],
          },
        })
      )
    );
    global.fetch = fetchSpy;

    for (const deniedRole of ["FINANCE_MANAGER", "COORDINATOR"] as const) {
      const { unmount } = render(
        <NgoWorkspaceContext.Provider value={makeWorkspace(deniedRole)}>
          <CampaignUpdatesManager campaignId={CAMP_ID} />
        </NgoWorkspaceContext.Provider>
      );

      expect(
        await screen.findByText("Publish New Progress Update")
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Beneficiary Consents for Campaign Updates")
      ).not.toBeInTheDocument();
      expect(
        fetchSpy.mock.calls.some(([url]) =>
          String(url).includes("/consents/campaign/")
        )
      ).toBe(false);

      unmount();
    }
  });
});
