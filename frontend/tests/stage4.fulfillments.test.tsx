import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";
import { FulfillmentManagement } from "@/features/ngo/components/FulfillmentManagement";
import { NgoLayoutClient } from "@/features/ngo/components/NgoLayoutClient";
import { RequirementsManagement } from "@/features/ngo/components/RequirementsManagement";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import type { TenantNgoDto } from "@/features/ngo/types/ngo.types";
import { AuthContext } from "@/providers/AuthProvider";

let mockPathname = "/ngo/fulfillments";
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

const sampleNgo: TenantNgoDto = {
  id: "676f1234567890abcdef2222",
  organizationName: "Seva Relief NGO",
  registrationNumber: "NGO-MH-2026-009",
  description: "Emergency supply relief.",
  focusAreas: ["Relief"],
  address: { line1: "1 Relief Rd", city: "Pune", state: "MH", country: "India" },
  contactEmail: "relief@sevarelief.org",
  verificationStatus: "VERIFIED",
};

function makeAuth(): AuthContextValue {
  const user: SafeUserDto = {
    id: "user-1",
    fullName: "Ngo Coord",
    email: "coord@sevarelief.org",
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

function makeWorkspace(
  role: "NGO_OWNER" | "COORDINATOR" | "CAMPAIGN_MANAGER"
): NgoWorkspaceContextValue {
  return {
    memberships: [
      {
        id: "mem-1",
        userId: "user-1",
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
  mockPathname = "/ngo/fulfillments";
  mockSearchParams = new URLSearchParams();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Stage 4 — NGO FulfillmentManagement & Integration", () => {
  it("shows Fulfillments nav link for COORDINATOR and hides it for CAMPAIGN_MANAGER", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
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
        return Promise.resolve(
          jsonResponse({ success: true, data: { ngo: sampleNgo } })
        );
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
    expect(await screen.findByRole("link", { name: /^Fulfillments$/i })).toBeInTheDocument();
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
      if (url.includes(`/ngos/${sampleNgo.id}`)) {
        return Promise.resolve(
          jsonResponse({ success: true, data: { ngo: sampleNgo } })
        );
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
    await waitFor(() => {
      expect(screen.getByText("Child")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: /^Fulfillments$/i })).not.toBeInTheDocument();
  });

  it("blocks CAMPAIGN_MANAGER from accessing FulfillmentManagement directly", () => {
    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("CAMPAIGN_MANAGER")}>
        <FulfillmentManagement />
      </NgoWorkspaceContext.Provider>
    );
    expect(screen.getByText(/Fulfillment access restricted/i)).toBeInTheDocument();
  });

  it("lists fulfillments (blocking unsafe evidence), validates submission, submits via contribution & transfer sources", async () => {
    const user = userEvent.setup();
    const posts: Array<{ url: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.includes("/fulfillments")) {
        return Promise.resolve(
          paginated([
            {
              id: "ful-verified-1",
              requirementId: "req-1",
              ngoProfileId: sampleNgo.id,
              contributionId: "contrib-used",
              fulfilledQuantity: 10,
              unit: "kits",
              fulfillmentDate: "2027-01-01T00:00:00.000Z",
              verificationStatus: "VERIFIED",
              evidenceUrls: ["https://example.org/ok.pdf", "javascript:alert(1)"],
              notes: "Verified receipt",
              verifiedAt: "2027-01-01T02:00:00.000Z",
              requirement: {
                id: "req-1",
                resourceName: "Ration Kits",
                category: "FOOD_KITS",
                urgency: "HIGH",
                unit: "kits",
                requiredQuantity: 30,
                onHandQuantity: 0,
                fulfilledQuantity: 10,
                shortageQuantity: 20,
                status: "PARTIALLY_FULFILLED",
              },
            },
          ])
        );
      }
      if (method === "GET" && url.includes("/requirements")) {
        return Promise.resolve(
          paginated([
            {
              _id: "req-1",
              ngoProfileId: sampleNgo.id,
              category: "FOOD_KITS",
              resourceName: "Ration Kits",
              unit: "kits",
              requiredQuantity: 30,
              onHandQuantity: 0,
              fulfilledQuantity: 10,
              shortageQuantity: 20,
              urgency: "HIGH",
              requiredSkills: [],
              location: { city: "Pune", state: "MH", country: "India" },
              requiredByDate: "2027-02-01T00:00:00.000Z",
              status: "PARTIALLY_FULFILLED",
            },
          ])
        );
      }
      if (method === "GET" && url.includes("/contributions")) {
        return Promise.resolve(
          paginated([
            {
              id: "contrib-open-1",
              requirementId: "req-1",
              ngoProfileId: sampleNgo.id,
              contributionType: "IN_KIND",
              quantity: 8,
              unit: "kits",
              contributionDate: "2027-01-01T00:00:00.000Z",
              status: "DELIVERED",
              isAnonymous: false,
              isIdentityMasked: false,
            },
          ])
        );
      }
      if (method === "GET" && url.includes("/resource-transfers")) {
        return Promise.resolve(
          paginated([
            {
              _id: "tr-conf-1",
              resourceRequestId: "rr-1",
              sourceNgoProfileId: "other-ngo",
              receivingNgoProfileId: sampleNgo.id,
              linkedRequirementId: "req-1",
              quantityTransferred: 6,
              unit: "kits",
              status: "CONFIRMED",
            },
          ])
        );
      }
      if (method === "POST" && url.includes("/requirements/req-1/fulfillments")) {
        posts.push({ url, body: JSON.parse(String(init?.body)) });
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              data: { fulfillment: { _id: "ful-new", verificationStatus: "PENDING" } },
            },
            201
          )
        );
      }
      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("NGO_OWNER")}>
        <FulfillmentManagement />
      </NgoWorkspaceContext.Provider>
    );

    // Existing row rendered, safe evidence link shown, unsafe link blocked
    expect(await screen.findByText("Ration Kits")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Evidence 1/i })).toHaveAttribute(
      "href",
      "https://example.org/ok.pdf"
    );
    expect(screen.getByText("Blocked link")).toBeInTheDocument();
    expect(screen.getByText("Verified receipt")).toBeInTheDocument();

    // Validation blocks unsafe evidence URL
    await user.type(screen.getByLabelText(/Evidence URLs/i), "javascript:evil()");
    await user.click(screen.getByRole("button", { name: /Submit Fulfillment/i }));
    expect(await screen.findByText(/Invalid evidence URL/i)).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    // Validation blocks over-source quantity
    await user.clear(screen.getByLabelText(/Evidence URLs/i));
    await user.clear(screen.getByLabelText(/Fulfilled quantity/i));
    await user.type(screen.getByLabelText(/Fulfilled quantity/i), "99");
    await user.click(screen.getByRole("button", { name: /Submit Fulfillment/i }));
    expect(await screen.findByText(/cannot exceed the selected source quantity/i)).toBeInTheDocument();

    // Valid contribution submission succeeds
    await user.clear(screen.getByLabelText(/Fulfilled quantity/i));
    await user.type(screen.getByLabelText(/Fulfilled quantity/i), "8");
    await user.type(screen.getByLabelText(/Evidence URLs/i), "https://example.org/proof.pdf");
    await user.click(screen.getByRole("button", { name: /Submit Fulfillment/i }));
    expect(await screen.findByText(/pending moderation verification/i)).toBeInTheDocument();
    expect(posts[0].body).toMatchObject({
      contributionId: "contrib-open-1",
      fulfilledQuantity: 8,
      unit: "kits",
      evidenceUrls: ["https://example.org/proof.pdf"],
    });

    // Switch to confirmed incoming resource transfer source
    await user.selectOptions(
      screen.getByLabelText(/Fulfillment source type/i),
      "transfer"
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/Fulfilled quantity/i)).toHaveValue(6);
    });
    await user.click(screen.getByRole("button", { name: /Submit Fulfillment/i }));
    await waitFor(() => {
      expect(posts).toHaveLength(2);
    });
    expect(posts[1].body).toMatchObject({
      resourceTransferId: "tr-conf-1",
      fulfilledQuantity: 6,
      unit: "kits",
    });
  });

  it("shows Fulfill link on RequirementsManagement only for eligible requirements", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      paginated([
        {
          _id: "req-open",
          ngoProfileId: sampleNgo.id,
          category: "BLANKETS",
          resourceName: "Winter Blankets",
          unit: "blankets",
          requiredQuantity: 20,
          onHandQuantity: 0,
          fulfilledQuantity: 0,
          shortageQuantity: 20,
          urgency: "HIGH",
          requiredSkills: [],
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: "2027-02-01T00:00:00.000Z",
          status: "OPEN",
        },
        {
          _id: "req-done",
          ngoProfileId: sampleNgo.id,
          category: "FOOD_KITS",
          resourceName: "Completed Kits",
          unit: "kits",
          requiredQuantity: 10,
          onHandQuantity: 0,
          fulfilledQuantity: 10,
          shortageQuantity: 0,
          urgency: "LOW",
          requiredSkills: [],
          location: { city: "Pune", state: "MH", country: "India" },
          requiredByDate: "2027-02-01T00:00:00.000Z",
          status: "FULFILLED",
        },
      ])
    );

    render(
      <NgoWorkspaceContext.Provider value={makeWorkspace("NGO_OWNER")}>
        <RequirementsManagement />
      </NgoWorkspaceContext.Provider>
    );

    expect(await screen.findByText("Winter Blankets")).toBeInTheDocument();
    const fulfillLinks = screen.getAllByRole("link", { name: "Fulfill" });
    expect(fulfillLinks).toHaveLength(1);
    expect(fulfillLinks[0]).toHaveAttribute(
      "href",
      "/ngo/fulfillments?requirementId=req-open"
    );
  });
});
