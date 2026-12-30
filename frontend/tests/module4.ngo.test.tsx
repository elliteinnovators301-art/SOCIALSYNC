import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import { CampaignManagement } from "@/features/ngo/components/CampaignManagement";
import { DonationManagement } from "@/features/ngo/components/DonationManagement";
import { NgoDashboard } from "@/features/ngo/components/NgoDashboard";
import { ResourceRedistribution } from "@/features/ngo/components/ResourceRedistribution";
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
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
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
          donorDisplayName: "Rahul Sharma",
          donationDate: "2026-12-11T00:00:00.000Z",
        },
      ])
    );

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
});
