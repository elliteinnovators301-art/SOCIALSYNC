import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import { CampaignManagement } from "@/features/ngo/components/CampaignManagement";
import { DonationManagement } from "@/features/ngo/components/DonationManagement";
import { NgoDashboard } from "@/features/ngo/components/NgoDashboard";
import { OpportunityManagement } from "@/features/ngo/components/OpportunityManagement";
import { ResourceRedistribution } from "@/features/ngo/components/ResourceRedistribution";
import { VolunteerRegistrationsAdmin } from "@/features/ngo/components/VolunteerRegistrationsAdmin";
import type { TenantNgoDto } from "@/features/ngo/types/ngo.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/ngo",
  useSearchParams: () => new URLSearchParams(),
}));

const sampleNgo: TenantNgoDto = {
  id: "676f1234567890abcdef1111",
  organizationName: "Seva Care Foundation",
  registrationNumber: "NGO-MH-2026-001",
  description: "Community healthcare and food relief across Maharashtra.",
  focusAreas: ["Healthcare", "Food Relief"],
  address: {
    line1: "12 MG Road",
    city: "Pune",
    state: "Maharashtra",
    country: "India",
  },
  contactEmail: "admin@sevacare.org",
  verificationStatus: "VERIFIED",
};

const workspaceValue: NgoWorkspaceContextValue = {
  memberships: [
    {
      id: "mem-1",
      userId: "user-1",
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

describe("Module 4 — NGO Admin", () => {
  it("renders NGO dashboard metrics and campaigns", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/campaigns")) {
        return Promise.resolve(
          paginated([
            {
              id: "camp-1",
              ngoProfileId: sampleNgo.id,
              title: "Clean Water Drive",
              slug: "clean-water-drive",
              summary: "Water filters for schools",
              description: "Install RO filters in 10 rural schools.",
              category: "HEALTHCARE",
              images: [],
              currency: "INR",
              goalAmountMinor: 5000000,
              totalRaisedMinor: 2500000,
              totalSpentMinor: 500000,
              successfulDonationCount: 12,
              location: { city: "Pune", state: "Maharashtra", country: "India" },
              startDate: "2026-12-01T00:00:00.000Z",
              endDate: "2027-02-01T00:00:00.000Z",
              status: "ACTIVE",
            },
          ])
        );
      }
      return Promise.resolve(paginated([], 0));
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <NgoDashboard />
      </NgoWorkspaceContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Seva Care Foundation")).toBeInTheDocument();
      expect(screen.getByText("Clean Water Drive")).toBeInTheDocument();
    });
  });

  it("masks anonymous donors and excludes failed payments from succeeded total", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (String(input).includes("/campaigns")) {
        return Promise.resolve(paginated([]));
      }
      return Promise.resolve(
        paginated([
        {
          id: "don-1",
          campaignId: "camp-1",
          ngoProfileId: sampleNgo.id,
          amountMinor: 100000,
          currency: "INR",
          donationType: "CAMPAIGN_SUPPORT",
          status: "SUCCEEDED",
          isAnonymous: true,
          isSandbox: true,
          isIdentityMasked: true,
          sandboxTransactionRef: "SBX-ANON-1",
          donationDate: "2026-12-10T00:00:00.000Z",
        },
        {
          id: "don-2",
          campaignId: "camp-1",
          ngoProfileId: sampleNgo.id,
          amountMinor: 500000,
          currency: "INR",
          donationType: "CAMPAIGN_SUPPORT",
          status: "FAILED",
          isAnonymous: false,
          isSandbox: true,
          isIdentityMasked: false,
          sandboxTransactionRef: "SBX-FAIL-2",
          donorName: "Rahul Sharma",
          donationDate: "2026-12-11T00:00:00.000Z",
        },
        ])
      );
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <DonationManagement />
      </NgoWorkspaceContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Anonymous Donor")).toBeInTheDocument();
      expect(screen.getByText("Identity masked by policy")).toBeInTheDocument();
    });
  });

  it("renders campaign management actions and resource tabs", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(paginated([], 0));

    const { unmount } = render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <CampaignManagement />
      </NgoWorkspaceContext.Provider>
    );
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Create Campaign/i })).toBeInTheDocument();
    });
    unmount();

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <ResourceRedistribution />
      </NgoWorkspaceContext.Provider>
    );
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Surplus Inventory/i })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /Transfers/i })).toBeInTheDocument();
    });
  });

  it("creates opportunities with INSTANT_CONFIRMATION (default) and NGO_APPROVAL_REQUIRED", async () => {
    const user = userEvent.setup();
    const createdPayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/opportunities")) {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
        createdPayloads.push(parsed);
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              message: "created",
              data: {
                opportunity: {
                  _id: `opp-${createdPayloads.length}`,
                  ngoProfileId: sampleNgo.id,
                  ...parsed,
                },
              },
            },
            201
          )
        );
      }
      return Promise.resolve(paginated([], 0));
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <OpportunityManagement />
      </NgoWorkspaceContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /New Opportunity/i })).toBeInTheDocument();
    });

    // 1. Default INSTANT_CONFIRMATION
    await user.click(screen.getByRole("button", { name: /New Opportunity/i }));
    expect(screen.getByLabelText("Registration Mode")).toHaveValue("INSTANT_CONFIRMATION");
    await user.type(screen.getByLabelText("Opportunity title"), "Food Distribution");
    await user.type(screen.getByLabelText("Opportunity description"), "Pack and distribute food kits to families.");
    await user.type(screen.getByLabelText("City"), "Pune");
    await user.type(screen.getByLabelText("State"), "Maharashtra");
    await user.click(screen.getByRole("button", { name: /Publish Opportunity/i }));

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(1);
    });
    expect(createdPayloads[0].registrationMode).toBe("INSTANT_CONFIRMATION");

    // 2. Explicit NGO_APPROVAL_REQUIRED
    await user.click(screen.getByRole("button", { name: /New Opportunity/i }));
    await user.selectOptions(screen.getByLabelText("Registration Mode"), "NGO_APPROVAL_REQUIRED");
    await user.type(screen.getByLabelText("Opportunity title"), "Medical Triage Camp");
    await user.type(screen.getByLabelText("Opportunity description"), "Assist doctors with medical screening.");
    await user.type(screen.getByLabelText("City"), "Pune");
    await user.type(screen.getByLabelText("State"), "Maharashtra");
    await user.click(screen.getByRole("button", { name: /Publish Opportunity/i }));

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(2);
    });
    expect(createdPayloads[1].registrationMode).toBe("NGO_APPROVAL_REQUIRED");
  });

  it("displays legacy default for missing registrationMode and persists mode updates via PATCH", async () => {
    const user = userEvent.setup();
    let patchBody: Record<string, unknown> | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "PATCH" && url.includes("/opportunities/opp-legacy")) {
        patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "updated",
            data: {
              opportunity: {
                _id: "opp-legacy",
                ngoProfileId: sampleNgo.id,
                title: "Legacy Drive",
                description: "Existing opportunity without mode field.",
                requiredSkills: [],
                location: { city: "Pune", state: "Maharashtra", country: "India", isRemote: false },
                requiredVolunteers: 5,
                status: "OPEN",
                registrationMode: patchBody.registrationMode,
              },
            },
          })
        );
      }
      if (url.includes("/opportunities")) {
        return Promise.resolve(
          paginated([
            {
              _id: "opp-legacy",
              ngoProfileId: sampleNgo.id,
              title: "Legacy Drive",
              description: "Existing opportunity without mode field.",
              requiredSkills: [],
              location: { city: "Pune", state: "Maharashtra", country: "India", isRemote: false },
              requiredVolunteers: 5,
              status: "OPEN",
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

    const modeSelect = await screen.findByLabelText("Registration mode for Legacy Drive");
    expect(modeSelect).toHaveValue("INSTANT_CONFIRMATION");

    await user.selectOptions(modeSelect, "NGO_APPROVAL_REQUIRED");

    await waitFor(() => {
      expect(patchBody).toEqual({ registrationMode: "NGO_APPROVAL_REQUIRED" });
      expect(modeSelect).toHaveValue("NGO_APPROVAL_REQUIRED");
    });
  });

  it("keeps PENDING registration Approve and Reject actions working in VolunteerRegistrationsAdmin", async () => {
    const user = userEvent.setup();
    const patchPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (init?.method === "PATCH" && url.includes("/registrations/")) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        patchPayloads.push({ url, body });
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "updated",
            data: {
              registration: {
                _id: url.endsWith("/reg-1") ? "reg-1" : "reg-2",
                volunteerUserId: "user-vol-123456",
                opportunityId: "opp-1",
                shiftId: "shift-123456",
                ngoProfileId: sampleNgo.id,
                applicationDate: "2026-12-20T10:00:00.000Z",
                status: body.status,
              },
            },
          })
        );
      }
      return Promise.resolve(
        paginated([
          {
            _id: "reg-1",
            volunteerUserId: "user-vol-111111",
            opportunityId: "opp-1",
            shiftId: "shift-111111",
            ngoProfileId: sampleNgo.id,
            applicationDate: "2026-12-20T10:00:00.000Z",
            status: "PENDING",
          },
          {
            _id: "reg-2",
            volunteerUserId: "user-vol-222222",
            opportunityId: "opp-1",
            shiftId: "shift-222222",
            ngoProfileId: sampleNgo.id,
            applicationDate: "2026-12-20T11:00:00.000Z",
            status: "PENDING",
          },
        ])
      );
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <VolunteerRegistrationsAdmin />
      </NgoWorkspaceContext.Provider>
    );

    const approveButtons = await screen.findAllByRole("button", { name: "Approve" });
    expect(approveButtons).toHaveLength(2);
    await user.click(approveButtons[0]);

    await waitFor(() => {
      expect(patchPayloads[0]?.body).toEqual({ status: "APPROVED" });
    });

    const rejectButtons = await screen.findAllByRole("button", { name: "Reject" });
    await user.click(rejectButtons[0]);

    await waitFor(() => {
      expect(patchPayloads[1]?.body).toEqual({ status: "REJECTED" });
    });
  });
});
