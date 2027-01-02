import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";
import { ContributionsManagement } from "@/features/ngo/components/ContributionsManagement";
import { DonationManagement } from "@/features/ngo/components/DonationManagement";
import { NgoLayoutClient } from "@/features/ngo/components/NgoLayoutClient";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import type { NgoMembershipRole, TenantNgoDto } from "@/features/ngo/types/ngo.types";
import { AuthContext } from "@/providers/AuthProvider";

let mockPathname = "/ngo/contributions";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

const ngoA: TenantNgoDto = {
  id: "676f1234567890abcdef1111",
  organizationName: "Asha Relief Foundation",
  registrationNumber: "NGO-MH-2026-001",
  description: "Relief org A",
  focusAreas: ["Relief"],
  address: { line1: "1 Main Rd", city: "Pune", state: "MH", country: "India" },
  contactEmail: "asha@example.org",
  verificationStatus: "VERIFIED",
};

function makeAuth(): AuthContextValue {
  const user: SafeUserDto = {
    id: "user-1",
    fullName: "NGO Staff",
    email: "staff@asha.org",
    role: "NGO_ADMIN",
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
  return {
    user,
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

function makeWorkspace(role: NgoMembershipRole): NgoWorkspaceContextValue {
  return {
    memberships: [
      {
        id: "mem-1",
        userId: "user-1",
        ngoProfileId: ngoA.id,
        role,
        status: "ACTIVE",
        membershipVersion: 1,
        organizationName: ngoA.organizationName,
        joinedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    activeNgoId: ngoA.id,
    activeNgo: ngoA,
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

function paginated<T>(items: T[], total = items.length, totalPages = 1) {
  return jsonResponse({
    success: true,
    data: {
      items,
      pagination: {
        page: 1,
        limit: 10,
        total,
        totalPages,
        hasNextPage: totalPages > 1,
        hasPrevPage: false,
      },
    },
  });
}

beforeEach(() => {
  mockPathname = "/ngo/contributions";
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Stage 6 Loop 4 — M4-02 Contributions & Donation UI", () => {
  it("lists enriched contributions with masking, enforces lifecycle actions & MONETARY_SANDBOX restriction, creates IN_KIND, handles 409 conflict, and links DELIVERED to fulfillments", async () => {
    const user = userEvent.setup();
    const mutations: Array<{ url: string; method: string; body?: unknown }> = [];
    let failCancelConflict = false;

    const rows = [
      {
        id: "c-pledged",
        requirementId: "req-1",
        requirementName: "Dry Ration Kits",
        ngoProfileId: ngoA.id,
        contributorName: "Ananya Rao",
        contributionType: "IN_KIND",
        quantity: 10,
        unit: "kits",
        contributionDate: "2027-01-01T00:00:00.000Z",
        status: "PLEDGED",
        isAnonymous: false,
        isIdentityMasked: false,
      },
      {
        id: "c-transit",
        requirementId: "req-1",
        requirementName: "Dry Ration Kits",
        ngoProfileId: ngoA.id,
        contributorName: "Anonymous Contributor",
        contributionType: "IN_KIND",
        quantity: 5,
        unit: "kits",
        contributionDate: "2027-01-01T00:00:00.000Z",
        status: "IN_TRANSIT",
        isAnonymous: true,
        isIdentityMasked: true,
      },
      {
        id: "c-deliv-kind",
        requirementId: "req-1",
        requirementName: "Dry Ration Kits",
        ngoProfileId: ngoA.id,
        contributorName: "Kiran Patel",
        contributionType: "IN_KIND",
        quantity: 8,
        unit: "kits",
        contributionDate: "2027-01-01T00:00:00.000Z",
        status: "DELIVERED",
        isAnonymous: false,
        isIdentityMasked: false,
      },
      {
        id: "c-deliv-money",
        requirementId: "req-1",
        requirementName: "Dry Ration Kits",
        ngoProfileId: ngoA.id,
        contributorName: "Meera Nair",
        contributionType: "MONETARY_SANDBOX",
        quantity: 6,
        unit: "kits",
        donationId: "don-1",
        donation: {
          id: "don-1",
          amountMinor: 250000,
          currency: "INR",
          status: "SUCCEEDED",
          sandboxTransactionRef: "SBX-CONTRIB-001",
          isSandbox: true,
        },
        contributionDate: "2027-01-01T00:00:00.000Z",
        status: "DELIVERED",
        isAnonymous: false,
        isIdentityMasked: false,
      },
      {
        id: "c-verified",
        requirementId: "req-1",
        requirementName: "Verified Kits",
        ngoProfileId: ngoA.id,
        contributorName: "Dev Sharma",
        contributionType: "IN_KIND",
        quantity: 4,
        unit: "kits",
        contributionDate: "2027-01-01T00:00:00.000Z",
        status: "VERIFIED",
        isAnonymous: false,
        isIdentityMasked: false,
      },
      {
        id: "c-cancelled",
        requirementId: "req-1",
        requirementName: "Cancelled Kits",
        ngoProfileId: ngoA.id,
        contributorName: "Old Pledge",
        contributionType: "IN_KIND",
        quantity: 2,
        unit: "kits",
        contributionDate: "2027-01-01T00:00:00.000Z",
        status: "CANCELLED",
        isAnonymous: false,
        isIdentityMasked: false,
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.includes("/contributions")) {
        return Promise.resolve(paginated(rows));
      }
      if (method === "GET" && url.includes("/requirements/eligible-options")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [
                {
                  _id: "req-1",
                  resourceName: "Dry Ration Kits",
                  unit: "kits",
                  shortageQuantity: 50,
                  status: "OPEN",
                },
              ],
            },
          })
        );
      }
      if (method === "GET" && url.includes("/donations/eligible-options")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [
                {
                  id: "don-1",
                  sandboxTransactionRef: "SBX-CONTRIB-001",
                  amountMinor: 250000,
                  currency: "INR",
                  donationDate: "2027-01-01T00:00:00.000Z",
                  campaignTitle: "Clean Water",
                },
              ],
            },
          })
        );
      }
      if (method === "PATCH" && url.includes("/contributions/")) {
        const body = JSON.parse(String(init?.body)) as { status?: string };
        mutations.push({ url, method, body });
        if (failCancelConflict && body.status === "CANCELLED") {
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                message:
                  "Cannot cancel a contribution that has a PENDING, VERIFIED, or DISPUTED fulfillment",
              },
              409
            )
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: { contribution: rows[0] } }));
      }
      if (method === "POST" && url.includes("/contributions")) {
        mutations.push({ url, method, body: JSON.parse(String(init?.body)) });
        return Promise.resolve(
          jsonResponse({ success: true, data: { contribution: rows[0] } }, 201)
        );
      }
      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("NGO_OWNER")}>
        <ContributionsManagement />
      </NgoWorkspaceContext.Provider>
    );

    // Enriched names, masking, and linked sandbox donation ref
    expect(await screen.findByText("Ananya Rao")).toBeInTheDocument();
    expect(screen.getByText("Anonymous Contributor")).toBeInTheDocument();
    expect(screen.getByText("Identity masked by policy")).toBeInTheDocument();
    expect(screen.getByText("SBX-CONTRIB-001")).toBeInTheDocument();

    // Never expose VERIFIED as an action button
    expect(screen.queryByRole("button", { name: /Mark Verified/i })).not.toBeInTheDocument();

    // Cancel appears strictly on PLEDGED, IN_TRANSIT, and DELIVERED IN_KIND (3 total) — NOT on MONETARY_SANDBOX, VERIFIED, or CANCELLED
    const cancelBtns = screen.getAllByRole("button", { name: /^Cancel$/i });
    expect(cancelBtns).toHaveLength(3);

    // Both DELIVERED rows link to existing Stage 4 /ngo/fulfillments?requirementId=req-1
    const fulfillLinks = screen.getAllByRole("link", { name: /Submit Fulfillment/i });
    expect(fulfillLinks).toHaveLength(2);
    expect(fulfillLinks[0]).toHaveAttribute(
      "href",
      "/ngo/fulfillments?requirementId=req-1"
    );

    // PLEDGED -> IN_TRANSIT
    await user.click(screen.getByRole("button", { name: /Mark In Transit/i }));
    await waitFor(() =>
      expect(
        mutations.some(
          (m) =>
            m.method === "PATCH" &&
            m.url.includes("/contributions/c-pledged/status") &&
            (m.body as { status?: string })?.status === "IN_TRANSIT"
        )
      ).toBe(true)
    );

    // Backend 409 conflict on cancelling DELIVERED IN_KIND displays clearly inside modal
    failCancelConflict = true;
    await user.click(cancelBtns[2]);
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Cancel Contribution/i }));
    expect(
      await within(dialog).findByRole("alert")
    ).toHaveTextContent(
      /Cannot cancel a contribution that has a PENDING, VERIFIED, or DISPUTED fulfillment/i
    );
    await user.click(within(dialog).getByRole("button", { name: /^Cancel$/i }));

    // Record IN_KIND contribution (auto-fills unit from requirement)
    await user.click(screen.getByRole("button", { name: /Record Contribution/i }));
    await user.selectOptions(screen.getByLabelText(/Eligible Requirement/i), "req-1");
    expect(screen.getByLabelText(/^Unit/i)).toHaveValue("kits");
    await user.clear(screen.getByLabelText(/^Quantity/i));
    await user.type(screen.getByLabelText(/^Quantity/i), "12");
    await user.click(screen.getByRole("button", { name: /Save Contribution/i }));

    await waitFor(() =>
      expect(
        mutations.some(
          (m) =>
            m.method === "POST" &&
            m.url.includes("/contributions") &&
            (m.body as { quantity?: number })?.quantity === 12
        )
      ).toBe(true)
    );
  });

  it("blocks CAMPAIGN_MANAGER from ContributionsManagement and does not fetch /donations for COORDINATOR", async () => {
    const { unmount } = render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("CAMPAIGN_MANAGER")}>
        <ContributionsManagement />
      </NgoWorkspaceContext.Provider>
    );
    expect(screen.getByText(/Contributions access restricted/i)).toBeInTheDocument();
    unmount();

    const fetchedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes("/requirements/eligible-options")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [
                {
                  _id: "req-coord-1",
                  resourceName: "Blanket Pack",
                  unit: "blankets",
                  shortageQuantity: 20,
                  status: "OPEN",
                },
              ],
            },
          })
        );
      }
      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("COORDINATOR")}>
        <ContributionsManagement />
      </NgoWorkspaceContext.Provider>
    );
    await waitFor(() => expect(fetchedUrls.some((u) => u.includes("/contributions"))).toBe(true));
    expect(fetchedUrls.some((u) => u.includes("/requirements/eligible-options"))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes("/donations/eligible-options"))).toBe(true);
    expect(
      fetchedUrls.some(
        (u) => u.includes("/donations") && !u.includes("/donations/eligible-options")
      )
    ).toBe(false);
  });

  it("loads eligible requirements via /requirements/eligible-options for FINANCE_MANAGER without calling /requirements list", async () => {
    const user = userEvent.setup();
    const fetchedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes("/requirements/eligible-options")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [
                {
                  _id: "req-fm-1",
                  resourceName: "Emergency Food Kits",
                  unit: "kits",
                  shortageQuantity: 80,
                  status: "PARTIALLY_FULFILLED",
                },
              ],
            },
          })
        );
      }
      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("FINANCE_MANAGER")}>
        <ContributionsManagement />
      </NgoWorkspaceContext.Provider>
    );
    await waitFor(() =>
      expect(fetchedUrls.some((u) => u.includes("/requirements/eligible-options"))).toBe(true)
    );
    expect(
      fetchedUrls.some(
        (u) => u.includes("/requirements") && !u.includes("/requirements/eligible-options")
      )
    ).toBe(false);

    await user.click(await screen.findByRole("button", { name: /Record Contribution/i }));
    const select = screen.getByLabelText(/Eligible Requirement/i);
    expect(within(select).getByRole("option", { name: /Emergency Food Kits/i })).toBeInTheDocument();
    await user.selectOptions(select, "req-fm-1");
    expect(screen.getByLabelText(/^Unit/i)).toHaveValue("kits");
  });

  it("renders DonationManagement with donorName, masking, sandbox ref, and separate per-currency totals", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (String(input).includes("/campaigns")) {
        return Promise.resolve(paginated([{ id: "c-1", title: "Clean Water" }]));
      }
      return Promise.resolve(
        paginated([
        {
          id: "d-inr",
          campaignId: "c-1",
          ngoProfileId: ngoA.id,
          donorName: "Meera Nair",
          amountMinor: 250000,
          currency: "INR",
          donationType: "CAMPAIGN_SUPPORT",
          isSandbox: true,
          sandboxTransactionRef: "SBX-INR-001",
          donationDate: "2027-01-01T00:00:00.000Z",
          status: "SUCCEEDED",
          isAnonymous: false,
          isIdentityMasked: false,
          campaign: { id: "c-1", title: "Clean Water" },
        },
        {
          id: "d-usd",
          campaignId: "c-1",
          ngoProfileId: ngoA.id,
          amountMinor: 5000,
          currency: "USD",
          donationType: "CAMPAIGN_SUPPORT",
          isSandbox: true,
          sandboxTransactionRef: "SBX-USD-002",
          donationDate: "2027-01-01T00:00:00.000Z",
          status: "SUCCEEDED",
          isAnonymous: true,
          isIdentityMasked: true,
          campaign: { id: "c-1", title: "Clean Water" },
        },
        ])
      );
    });

    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("FINANCE_MANAGER")}>
        <DonationManagement />
      </NgoWorkspaceContext.Provider>
    );

    expect(await screen.findByText("Meera Nair")).toBeInTheDocument();
    expect(screen.getByText("Anonymous Donor")).toBeInTheDocument();
    expect(screen.getByText("SBX-INR-001")).toBeInTheDocument();
    expect(screen.getByText("SBX-USD-002")).toBeInTheDocument();
    expect(screen.getAllByText("Sandbox")).toHaveLength(2);
    // Separate per-currency totals rendered (INR & USD never combined)
    expect(screen.getByText(/\(INR\)/i)).toBeInTheDocument();
    expect(screen.getByText(/\(USD\)/i)).toBeInTheDocument();
  });

  it("shows Contributions sidebar link for FINANCE_MANAGER and hides it for CAMPAIGN_MANAGER", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/me/memberships")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { memberships: makeWorkspace("FINANCE_MANAGER").memberships },
          })
        );
      }
      if (url.includes(`/ngos/${ngoA.id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: { ngo: ngoA } }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: { unreadCount: 0 } }));
    });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoLayoutClient>
          <div>Child</div>
        </NgoLayoutClient>
      </AuthContext.Provider>
    );
    const link = await screen.findByRole("link", { name: /^Contributions$/i });
    expect(link).toHaveAttribute("href", "/ngo/contributions");
    unmount();

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/me/memberships")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { memberships: makeWorkspace("CAMPAIGN_MANAGER").memberships },
          })
        );
      }
      if (url.includes(`/ngos/${ngoA.id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: { ngo: ngoA } }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: { unreadCount: 0 } }));
    });

    render(
      <AuthContext.Provider value={makeAuth()}>
        <NgoLayoutClient>
          <div>Child</div>
        </NgoLayoutClient>
      </AuthContext.Provider>
    );
    await waitFor(() => expect(screen.getByText("Child")).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: /^Contributions$/i })).not.toBeInTheDocument();
  });
});
