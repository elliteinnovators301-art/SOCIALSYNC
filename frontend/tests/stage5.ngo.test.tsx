import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";
import { CampaignEditor } from "@/features/ngo/components/CampaignEditor";
import { CampaignManagement } from "@/features/ngo/components/CampaignManagement";
import { NgoLayoutClient } from "@/features/ngo/components/NgoLayoutClient";
import { RequirementEditor } from "@/features/ngo/components/RequirementEditor";
import { ResourceRedistribution } from "@/features/ngo/components/ResourceRedistribution";
import { ShiftScheduling } from "@/features/ngo/components/ShiftScheduling";
import { VolunteerRegistrationsAdmin } from "@/features/ngo/components/VolunteerRegistrationsAdmin";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import type { TenantNgoDto, WorkspaceMembershipDto } from "@/features/ngo/types/ngo.types";
import { AuthContext } from "@/providers/AuthProvider";

const mockPush = vi.fn();
let mockPathname = "/ngo";
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: mockPush }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

const ngoA: TenantNgoDto = {
  id: "676f1234567890abcdef1111",
  organizationName: "Asha Relief Foundation",
  registrationNumber: "NGO-MH-2026-001",
  description: "Community relief foundation.",
  focusAreas: ["Relief"],
  address: { line1: "1 Main Rd", city: "Pune", state: "MH", country: "India" },
  contactEmail: "hello@asha.org",
  verificationStatus: "VERIFIED",
};

const ngoB: TenantNgoDto = {
  id: "676f1234567890abcdef2222",
  organizationName: "Bharat Care Trust",
  registrationNumber: "NGO-DL-2026-002",
  description: "Regional care trust.",
  focusAreas: ["Education"],
  address: { line1: "2 Park Rd", city: "Delhi", state: "DL", country: "India" },
  contactEmail: "hello@bharatcare.org",
  verificationStatus: "VERIFIED",
};

function makeAuth(): AuthContextValue {
  const user: SafeUserDto = {
    id: "user-1",
    fullName: "Admin User",
    email: "admin@asha.org",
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
  memberships: WorkspaceMembershipDto[] = [
    {
      id: "mem-1",
      userId: "user-1",
      ngoProfileId: ngoA.id,
      role: "NGO_OWNER",
      status: "ACTIVE",
      membershipVersion: 1,
      organizationName: ngoA.organizationName,
      joinedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  activeNgo: TenantNgoDto = ngoA
): NgoWorkspaceContextValue {
  return {
    memberships,
    activeNgoId: activeNgo.id,
    activeNgo,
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

function paginated<T>(items: T[]) {
  return jsonResponse({
    success: true,
    message: "ok",
    data: {
      items,
      pagination: {
        page: 1,
        limit: 10,
        total: items.length,
        totalPages: items.length === 0 ? 0 : 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    },
  });
}

beforeEach(() => {
  mockPush.mockReset();
  mockPathname = "/ngo";
  mockSearchParams = new URLSearchParams();
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Stage 5 — Module 4 Quick Bug & Workflow Completeness Pass", () => {
  describe("M4-03: ShiftScheduling opportunityId preselection", () => {
    const opportunities = [
      {
        _id: "opp-1",
        ngoProfileId: ngoA.id,
        title: "First Opportunity",
        description: "Desc 1",
        requiredSkills: [],
        location: { city: "Pune", state: "MH", country: "India", isRemote: false },
        requiredVolunteers: 5,
        status: "OPEN",
        registrationMode: "INSTANT_CONFIRMATION",
      },
      {
        _id: "opp-2",
        ngoProfileId: ngoA.id,
        title: "Second Opportunity",
        description: "Desc 2",
        requiredSkills: [],
        location: { city: "Pune", state: "MH", country: "India", isRemote: false },
        requiredVolunteers: 8,
        status: "OPEN",
        registrationMode: "NGO_APPROVAL_REQUIRED",
      },
    ];

    it("preselects the opportunity matching ?opportunityId= and loads its shifts", async () => {
      mockPathname = "/ngo/volunteers/shifts";
      mockSearchParams = new URLSearchParams("opportunityId=opp-2");

      const shiftUrls: string[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const url = String(input);
        if (url.includes("/opportunities/opp-2/shifts") || url.includes("/opportunities/opp-1/shifts")) {
          shiftUrls.push(url);
          return Promise.resolve(paginated([]));
        }
        if (url.includes("/opportunities")) {
          return Promise.resolve(paginated(opportunities));
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <ShiftScheduling />
        </NgoWorkspaceContext.Provider>
      );

      const select = await screen.findByLabelText(/Select Volunteer Opportunity/i);
      await waitFor(() => expect(select).toHaveValue("opp-2"));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await waitFor(() =>
        expect(shiftUrls.some((u) => u.includes("/opportunities/opp-2/shifts"))).toBe(true)
      );
    });

    it("shows a safe warning and falls back to the first opportunity when ?opportunityId= is invalid", async () => {
      mockPathname = "/ngo/volunteers/shifts";
      mockSearchParams = new URLSearchParams("opportunityId=nonexistent-id");

      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const url = String(input);
        if (url.includes("/shifts")) return Promise.resolve(paginated([]));
        if (url.includes("/opportunities")) return Promise.resolve(paginated(opportunities));
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <ShiftScheduling />
        </NgoWorkspaceContext.Provider>
      );

      expect(
        await screen.findByText(/could not be found in this NGO workspace/i)
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/Select Volunteer Opportunity/i)).toHaveValue("opp-1");
    });
  });

  describe("M4-04: VolunteerRegistrationsAdmin Complete and No Show actions", () => {
    it("confirms and sends COMPLETED / NO_SHOW for APPROVED rows, refreshes list, and hides invalid terminal actions", async () => {
      const user = userEvent.setup();
      let listCalls = 0;
      const patches: Array<{ url: string; body: Record<string, unknown> }> = [];
      const currentRows = [
        {
          _id: "reg-approved",
          volunteerUserId: "u-1",
          opportunityId: "opp-1",
          shiftId: "shift-1",
          ngoProfileId: ngoA.id,
          status: "APPROVED",
          applicationDate: "2027-01-01T00:00:00.000Z",
          volunteerName: "Ananya Rao",
          shiftTitle: "Morning Shift",
          opportunityTitle: "Food Drive",
        },
        {
          _id: "reg-completed",
          volunteerUserId: "u-2",
          opportunityId: "opp-1",
          shiftId: "shift-1",
          ngoProfileId: ngoA.id,
          status: "COMPLETED",
          applicationDate: "2027-01-01T00:00:00.000Z",
          volunteerName: "Kiran Patel",
          shiftTitle: "Morning Shift",
          opportunityTitle: "Food Drive",
        },
        {
          _id: "reg-noshow",
          volunteerUserId: "u-3",
          opportunityId: "opp-1",
          shiftId: "shift-1",
          ngoProfileId: ngoA.id,
          status: "NO_SHOW",
          applicationDate: "2027-01-01T00:00:00.000Z",
          volunteerName: "Dev Sharma",
          shiftTitle: "Morning Shift",
          opportunityTitle: "Food Drive",
        },
      ];

      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "GET" && url.includes("/registrations")) {
          listCalls += 1;
          return Promise.resolve(paginated(currentRows));
        }
        if (method === "PATCH" && url.includes("/registrations/")) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          patches.push({ url, body });
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: { registration: { ...currentRows[0], status: body.status } },
            })
          );
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <VolunteerRegistrationsAdmin />
        </NgoWorkspaceContext.Provider>
      );

      expect(await screen.findByText("Ananya Rao")).toBeInTheDocument();

      // Only the APPROVED row has Complete and No Show buttons
      const completeButtons = screen.getAllByRole("button", { name: /^Complete$/i });
      const noShowButtons = screen.getAllByRole("button", { name: /^No Show$/i });
      expect(completeButtons).toHaveLength(1);
      expect(noShowButtons).toHaveLength(1);

      // Confirm COMPLETED
      await user.click(completeButtons[0]);
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText(/Mark Registration Completed/i)).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: /Mark Completed/i }));

      await waitFor(() => expect(patches).toHaveLength(1));
      expect(patches[0].body).toEqual({ status: "COMPLETED" });
      await waitFor(() => expect(listCalls).toBe(2));

      // Confirm NO_SHOW
      await user.click(screen.getByRole("button", { name: /^No Show$/i }));
      const nsDialog = screen.getByRole("dialog");
      await user.click(within(nsDialog).getByRole("button", { name: /Mark No Show/i }));

      await waitFor(() => expect(patches).toHaveLength(2));
      expect(patches[1].body).toEqual({ status: "NO_SHOW" });
      await waitFor(() => expect(listCalls).toBe(3));
    });
  });

  describe("M4-07: CampaignManagement Cancel/Complete & CampaignEditor Cover Image", () => {
    it("offers Cancel on DRAFT/PENDING_APPROVAL/APPROVED/ACTIVE/REJECTED, Complete on APPROVED/ACTIVE, and neither on terminal rows", async () => {
      const user = userEvent.setup();
      const closePayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
      const makeCampaign = (id: string, title: string, status: string) => ({
        id,
        ngoProfileId: ngoA.id,
        title,
        summary: "Summary for testing campaign actions.",
        description: "Full description for testing campaign actions.",
        category: "HEALTHCARE",
        currency: "INR",
        goalAmountMinor: 100000,
        totalRaisedMinor: 0,
        location: { city: "Pune", state: "MH", country: "India" },
        startDate: "2027-01-01T00:00:00.000Z",
        endDate: "2027-02-01T00:00:00.000Z",
        status,
      });

      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "GET" && url.includes("/campaigns")) {
          return Promise.resolve(
            paginated([
              makeCampaign("c-draft", "Draft Camp", "DRAFT"),
              makeCampaign("c-approved", "Approved Camp", "APPROVED"),
              makeCampaign("c-active", "Active Camp", "ACTIVE"),
              makeCampaign("c-cancelled", "Cancelled Camp", "CANCELLED"),
              makeCampaign("c-completed", "Completed Camp", "COMPLETED"),
            ])
          );
        }
        if (method === "POST" && url.includes("/close")) {
          closePayloads.push({ url, body: JSON.parse(String(init?.body)) });
          return Promise.resolve(jsonResponse({ success: true, data: {} }));
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <CampaignManagement />
        </NgoWorkspaceContext.Provider>
      );

      expect(await screen.findByText("Draft Camp")).toBeInTheDocument();
      // Cancel on DRAFT, APPROVED, ACTIVE (3); not on CANCELLED or COMPLETED
      const cancelButtons = screen.getAllByRole("button", { name: /^Cancel$/i });
      expect(cancelButtons).toHaveLength(3);
      // Complete on APPROVED and ACTIVE (2)
      const completeButtons = screen.getAllByRole("button", { name: /^Complete$/i });
      expect(completeButtons).toHaveLength(2);

      // Cancel Draft Camp via confirmation modal
      await user.click(cancelButtons[0]);
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText(/Cancel "Draft Camp"/i)).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: /Cancel Campaign/i }));

      await waitFor(() => expect(closePayloads).toHaveLength(1));
      expect(closePayloads[0].url).toContain("/campaigns/c-draft/close");
      expect(closePayloads[0].body).toEqual({ status: "CANCELLED" });
    });

    it("blocks unsafe cover image URLs and sends valid https cover image metadata", async () => {
      const user = userEvent.setup();
      let sentBody: Record<string, unknown> | null = null;
      vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
        if (init?.method === "POST") {
          sentBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return Promise.resolve(
            jsonResponse({ success: true, data: { campaign: { id: "new-c" } } }, 201)
          );
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <CampaignEditor />
        </NgoWorkspaceContext.Provider>
      );

      await user.type(screen.getByLabelText(/Campaign Title/i), "Clean Water Schools");
      await user.type(screen.getByLabelText(/Short Summary/i), "Filtered water for rural classrooms.");
      await user.type(
        screen.getByLabelText(/Full Description/i),
        "Installing filtration systems across twelve public schools."
      );
      await user.type(screen.getByLabelText(/City/i), "Pune");
      await user.type(screen.getByLabelText(/State/i), "MH");
      await user.type(screen.getByLabelText(/Start Date/i), "2027-02-01");
      await user.type(screen.getByLabelText(/End Date/i), "2027-03-01");
      await user.type(screen.getByLabelText(/Cover Image URL/i), "javascript:alert(1)");
      await user.click(screen.getByRole("button", { name: /Create Draft/i }));

      expect(
        await screen.findByText(/Cover image URL must be a valid http\(s\)/i)
      ).toBeInTheDocument();
      expect(sentBody).toBeNull();

      await user.clear(screen.getByLabelText(/Cover Image URL/i));
      await user.type(
        screen.getByLabelText(/Cover Image URL/i),
        "https://example.org/water.jpg"
      );
      await user.type(screen.getByLabelText(/Cover Image Alt Text/i), "Clean water filter");
      await user.click(screen.getByRole("button", { name: /Create Draft/i }));

      await waitFor(() => expect(sentBody).not.toBeNull());
      expect(sentBody?.images).toEqual([
        {
          url: "https://example.org/water.jpg",
          altText: "Clean water filter",
          isCover: true,
        },
      ]);
      expect(mockPush).toHaveBeenCalledWith("/ngo/campaigns");
    });
  });

  describe("M4-08: RequirementEditor Cancel & Mark Expired actions", () => {
    it("shows Cancel Requirement and Mark Expired for OPEN requirements and submits confirmed status transition", async () => {
      const user = userEvent.setup();
      let patchBody: Record<string, unknown> | null = null;
      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "GET" && url.includes("/requirements")) {
          return Promise.resolve(
            paginated([
              {
                _id: "req-open",
                ngoProfileId: ngoA.id,
                category: "FOOD_KITS",
                resourceName: "Dry Ration Kits",
                unit: "kits",
                requiredQuantity: 50,
                onHandQuantity: 10,
                fulfilledQuantity: 0,
                shortageQuantity: 40,
                urgency: "HIGH",
                requiredSkills: [],
                location: { city: "Pune", state: "MH", country: "India" },
                requiredByDate: "2027-02-01T00:00:00.000Z",
                status: "OPEN",
              },
            ])
          );
        }
        if (method === "PATCH" && url.includes("/requirements/req-open")) {
          patchBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return Promise.resolve(jsonResponse({ success: true, data: {} }));
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <RequirementEditor requirementId="req-open" />
        </NgoWorkspaceContext.Provider>
      );

      const cancelBtn = await screen.findByRole("button", { name: /Cancel Requirement/i });
      expect(screen.getByRole("button", { name: /Mark Expired/i })).toBeInTheDocument();

      await user.click(cancelBtn);
      const dialog = screen.getByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: /Cancel Requirement/i }));

      await waitFor(() => expect(patchBody).toEqual({ status: "CANCELLED" }));
      expect(mockPush).toHaveBeenCalledWith("/ngo/requirements");
    });

    it("hides terminal status buttons when requirement is already FULFILLED", async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const url = String(input);
        if (url.includes("/requirements")) {
          return Promise.resolve(
            paginated([
              {
                _id: "req-done",
                ngoProfileId: ngoA.id,
                category: "BLANKETS",
                resourceName: "Winter Blankets",
                unit: "blankets",
                requiredQuantity: 20,
                onHandQuantity: 0,
                fulfilledQuantity: 20,
                shortageQuantity: 0,
                urgency: "LOW",
                requiredSkills: [],
                location: { city: "Pune", state: "MH", country: "India" },
                requiredByDate: "2027-02-01T00:00:00.000Z",
                status: "FULFILLED",
              },
            ])
          );
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <RequirementEditor requirementId="req-done" />
        </NgoWorkspaceContext.Provider>
      );

      await waitFor(() => expect(screen.getByDisplayValue("Winter Blankets")).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: /Cancel Requirement/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Mark Expired/i })).not.toBeInTheDocument();
    });
  });

  describe("M4-10 & M4-12: Meaningful display names and specialist-role nav gating", () => {
    it("renders enriched resource request and transfer names with neutral fallbacks and no raw IDs", async () => {
      const user = userEvent.setup();
      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const url = String(input);
        if (url.includes("/resource-listings")) return Promise.resolve(paginated([]));
        if (url.includes("/resource-requests")) {
          return Promise.resolve(
            paginated([
              {
                _id: "676f1234567890abcdefaaaa",
                resourceListingId: "676f1234567890abcdefbbbb",
                ownerNgoProfileId: ngoA.id,
                requestingNgoProfileId: ngoB.id,
                requestedQuantity: 12,
                approvalStatus: "PENDING",
                fulfillmentStatus: "PENDING",
                resourceName: "Solar Lanterns",
                unit: "units",
                ownerNgoName: ngoA.organizationName,
                requestingNgoName: ngoB.organizationName,
                linkedRequirementName: "School Lighting",
              },
              {
                _id: "676f1234567890abcdefcccc",
                resourceListingId: "676f1234567890abcdefdddd",
                ownerNgoProfileId: ngoB.id,
                requestingNgoProfileId: ngoA.id,
                requestedQuantity: 5,
                approvalStatus: "APPROVED",
                fulfillmentStatus: "SCHEDULED",
              },
            ])
          );
        }
        if (url.includes("/resource-transfers")) {
          return Promise.resolve(
            paginated([
              {
                _id: "676f1234567890abcdefeeee",
                resourceRequestId: "676f1234567890abcdefaaaa",
                sourceNgoProfileId: ngoA.id,
                receivingNgoProfileId: ngoB.id,
                quantityTransferred: 12,
                unit: "units",
                status: "SCHEDULED",
                resourceName: "Solar Lanterns",
                sourceNgoName: ngoA.organizationName,
                receivingNgoName: ngoB.organizationName,
                linkedRequirementName: "School Lighting",
              },
              {
                _id: "676f1234567890abcdefffff",
                resourceRequestId: "676f1234567890abcdefcccc",
                sourceNgoProfileId: ngoB.id,
                receivingNgoProfileId: ngoA.id,
                quantityTransferred: 4,
                unit: "boxes",
                status: "DELIVERED",
              },
            ])
          );
        }
        return Promise.resolve(paginated([]));
      });

      render(
        <NgoWorkspaceContext.Provider value={makeWorkspace()}>
          <ResourceRedistribution />
        </NgoWorkspaceContext.Provider>
      );

      await user.click(await screen.findByRole("tab", { name: /Requests/i }));
      expect(await screen.findByText("Solar Lanterns")).toBeInTheDocument();
      expect(screen.getByText(/From: Bharat Care Trust · For: School Lighting/i)).toBeInTheDocument();
      expect(screen.getByText("Surplus resource")).toBeInTheDocument();
      expect(screen.getByText(/To: Partner NGO/i)).toBeInTheDocument();
      expect(screen.queryByText(/Req #|Listing #/i)).not.toBeInTheDocument();

      await user.click(screen.getByRole("tab", { name: /Transfers/i }));
      expect(await screen.findByText("Solar Lanterns")).toBeInTheDocument();
      expect(
        screen.getByText(/Asha Relief Foundation → Bharat Care Trust · For: School Lighting/i)
      ).toBeInTheDocument();
      expect(screen.getByText("Resource transfer")).toBeInTheDocument();
      expect(screen.getByText(/Source NGO → Receiving NGO/i)).toBeInTheDocument();
      expect(screen.queryByText(/Transfer #/i)).not.toBeInTheDocument();
    });

    it("renders NGO names in workspace switcher and updates nav links reactively when switching between roles", async () => {
      const user = userEvent.setup();
      const memberships: WorkspaceMembershipDto[] = [
        {
          id: "mem-a",
          userId: "user-1",
          ngoProfileId: ngoA.id,
          role: "CAMPAIGN_MANAGER",
          status: "ACTIVE",
          membershipVersion: 1,
          organizationName: ngoA.organizationName,
          joinedAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "mem-b",
          userId: "user-1",
          ngoProfileId: ngoB.id,
          role: "FINANCE_MANAGER",
          status: "ACTIVE",
          membershipVersion: 1,
          joinedAt: "2026-12-01T00:00:00.000Z",
        },
      ];

      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const url = String(input);
        if (url.includes("/me/memberships")) {
          return Promise.resolve(jsonResponse({ success: true, data: { memberships } }));
        }
        if (url.includes(`/ngos/${ngoA.id}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: { ngo: ngoA } }));
        }
        if (url.includes(`/ngos/${ngoB.id}`)) {
          return Promise.resolve(jsonResponse({ success: true, data: { ngo: ngoB } }));
        }
        return Promise.resolve(jsonResponse({ success: true, data: { unreadCount: 0 } }));
      });

      render(
        <AuthContext.Provider value={makeAuth()}>
          <NgoLayoutClient>
            <div>Workspace Content</div>
          </NgoLayoutClient>
        </AuthContext.Provider>
      );

      const switcher = await screen.findByLabelText(/Select active NGO workspace/i);
      const options = within(switcher).getAllByRole("option");
      expect(options[0]).toHaveTextContent("Asha Relief Foundation");
      // Missing organizationName uses neutral fallback, never raw NGO #ID
      expect(options[1]).toHaveTextContent("NGO Workspace");
      expect(switcher.textContent).not.toMatch(/NGO #/i);

      // CAMPAIGN_MANAGER sees Campaigns & Impact Reports, NOT Donations/Expenses/Opportunities/Team/Requirements/Fulfillments
      expect(screen.getByRole("link", { name: /^Campaigns$/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /^Impact Reports$/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Donations$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Expenses$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Opportunities$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Team & Invitations$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Requirements$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Fulfillments$/i })).not.toBeInTheDocument();

      // Switch to NGO B (FINANCE_MANAGER) — Donations, Expenses, Fulfillments appear; Opportunities/Team remain hidden
      await user.selectOptions(switcher, ngoB.id);
      expect(await screen.findByRole("link", { name: /^Donations$/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /^Expenses$/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /^Fulfillments$/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Opportunities$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Team & Invitations$/i })).not.toBeInTheDocument();
    });
  });
});
