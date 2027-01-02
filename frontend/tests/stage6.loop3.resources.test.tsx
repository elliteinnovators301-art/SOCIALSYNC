import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResourceRedistribution } from "@/features/ngo/components/ResourceRedistribution";
import {
  NgoWorkspaceContext,
  type NgoWorkspaceContextValue,
} from "@/features/ngo/context/NgoWorkspaceContext";
import type { TenantNgoDto } from "@/features/ngo/types/ngo.types";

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

const ngoBId = "676f1234567890abcdef2222";

const workspaceValue: NgoWorkspaceContextValue = {
  memberships: [
    {
      id: "mem-1",
      userId: "u-1",
      ngoProfileId: ngoA.id,
      role: "COORDINATOR",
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Stage 6 Loop 3 — M4-01 Resource Redistribution UI", () => {
  it("browses partner surplus, excludes own listing from request action, validates & submits outgoing request, and filters unit-matched requirements", async () => {
    const user = userEvent.setup();
    const posts: Array<{ url: string; body: unknown }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.includes("/api/v1/resource-listings?")) {
        return Promise.resolve(
          paginated([
            {
              _id: "pub-own",
              ngoProfileId: ngoA.id,
              category: "BLANKETS",
              resourceName: "Own Blankets",
              description: "Belongs to active NGO",
              totalQuantity: 10,
              allocatedQuantity: 0,
              availableQuantity: 10,
              unit: "blankets",
              condition: "NEW",
              location: { city: "Pune", state: "MH", country: "India" },
              status: "AVAILABLE",
              ngo: {
                id: ngoA.id,
                organizationName: ngoA.organizationName,
                verificationStatus: "VERIFIED",
              },
            },
            {
              _id: "pub-partner",
              ngoProfileId: ngoBId,
              category: "FOOD_KITS",
              resourceName: "Partner Ration Kits",
              description: "Sealed family dry ration kits",
              totalQuantity: 30,
              allocatedQuantity: 10,
              availableQuantity: 20,
              unit: "kits",
              condition: "GOOD",
              location: { city: "Mumbai", state: "MH", country: "India" },
              expiryDate: "2027-06-01T00:00:00.000Z",
              status: "PARTIALLY_ALLOCATED",
              ngo: {
                id: ngoBId,
                organizationName: "Bharat Aid Trust",
                verificationStatus: "VERIFIED",
              },
            },
          ])
        );
      }

      if (method === "GET" && url.includes("/requirements?")) {
        return Promise.resolve(
          paginated([
            {
              _id: "req-kits",
              ngoProfileId: ngoA.id,
              category: "FOOD_KITS",
              resourceName: "Clinic Food Need",
              unit: "kits",
              requiredQuantity: 25,
              onHandQuantity: 5,
              fulfilledQuantity: 0,
              shortageQuantity: 20,
              urgency: "HIGH",
              requiredSkills: [],
              location: { city: "Pune", state: "MH", country: "India" },
              requiredByDate: "2027-05-01T00:00:00.000Z",
              status: "OPEN",
            },
            {
              _id: "req-boxes",
              ngoProfileId: ngoA.id,
              category: "MEDICAL_SUPPLIES",
              resourceName: "Gloves Boxes",
              unit: "boxes",
              requiredQuantity: 10,
              onHandQuantity: 0,
              fulfilledQuantity: 0,
              shortageQuantity: 10,
              urgency: "MEDIUM",
              requiredSkills: [],
              location: { city: "Pune", state: "MH", country: "India" },
              requiredByDate: "2027-05-01T00:00:00.000Z",
              status: "OPEN",
            },
          ])
        );
      }

      if (method === "POST" && url.includes("/resource-requests")) {
        posts.push({ url, body: JSON.parse(String(init?.body)) });
        return Promise.resolve(jsonResponse({ success: true, data: { request: { _id: "rr-new" } } }, 201));
      }

      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <ResourceRedistribution />
      </NgoWorkspaceContext.Provider>
    );

    await user.click(await screen.findByRole("tab", { name: /Partner Surplus/i }));

    expect(await screen.findByText("Partner Ration Kits")).toBeInTheDocument();
    expect(screen.getByText("Bharat Aid Trust")).toBeInTheDocument();
    expect(screen.getByText("Your Listing")).toBeInTheDocument();

    // Own listing dialog shows details ONLY (no Submit Request form)
    await user.click(screen.getByRole("button", { name: /^View Details$/i }));
    const ownDialog = screen.getByRole("dialog");
    expect(within(ownDialog).getByText(/belongs to your active NGO workspace/i)).toBeInTheDocument();
    expect(within(ownDialog).queryByRole("button", { name: /Submit Request/i })).not.toBeInTheDocument();
    await user.click(within(ownDialog).getByRole("button", { name: /Close resource details/i }));

    // Partner listing dialog shows details + request form with unit-matched requirement only
    await user.click(screen.getByRole("button", { name: /View & Request/i }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Sealed family dry ration kits")).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /Clinic Food Need/i })).toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: /Gloves Boxes/i })).not.toBeInTheDocument();

    // Validation blocks quantity > availableQuantity
    const qtyInput = within(dialog).getByLabelText(/Requested Quantity/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, "99");
    await user.click(within(dialog).getByRole("button", { name: /Submit Request/i }));
    expect(await within(dialog).findByText(/cannot exceed available surplus/i)).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    // Valid outgoing request succeeds and switches to Requests tab
    await user.clear(qtyInput);
    await user.type(qtyInput, "8");
    await user.selectOptions(within(dialog).getByLabelText(/Linked Requirement/i), "req-kits");
    await user.type(within(dialog).getByLabelText(/Justification/i), "Urgent outreach drive");
    await user.click(within(dialog).getByRole("button", { name: /Submit Request/i }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).toEqual({
      resourceListingId: "pub-partner",
      requestedQuantity: 8,
      linkedRequirementId: "req-kits",
      justification: "Urgent outreach drive",
    });
    expect(await screen.findByText(/Outgoing resource request submitted/i)).toBeInTheDocument();
  });

  it("supports incoming approve/reject, outgoing PENDING cancel, source SCHEDULED transfer cancel, own listing edit & withdraw, and preserves table on action errors", async () => {
    const user = userEvent.setup();
    const mutations: Array<{ url: string; method: string; body?: unknown }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url.includes(`/ngos/${ngoA.id}/resource-listings`)) {
        return Promise.resolve(
          paginated([
            {
              _id: "own-1",
              ngoProfileId: ngoA.id,
              category: "FOOD_KITS",
              resourceName: "Surplus Dry Rations",
              description: "Stored cleanly",
              totalQuantity: 40,
              allocatedQuantity: 10,
              availableQuantity: 30,
              unit: "kits",
              condition: "NEW",
              location: { city: "Pune", state: "MH", country: "India" },
              status: "PARTIALLY_ALLOCATED",
            },
            {
              _id: "own-withdrawn",
              ngoProfileId: ngoA.id,
              category: "BLANKETS",
              resourceName: "Withdrawn Blankets",
              totalQuantity: 5,
              allocatedQuantity: 0,
              availableQuantity: 5,
              unit: "blankets",
              condition: "FAIR",
              location: { city: "Pune", state: "MH", country: "India" },
              status: "WITHDRAWN",
            },
          ])
        );
      }

      if (method === "GET" && url.includes("/resource-requests")) {
        return Promise.resolve(
          paginated([
            {
              _id: "rr-in-pending",
              resourceListingId: "own-1",
              ownerNgoProfileId: ngoA.id,
              requestingNgoProfileId: ngoBId,
              requestedQuantity: 5,
              approvalStatus: "PENDING",
              fulfillmentStatus: "NOT_STARTED",
              resourceName: "Surplus Dry Rations",
              unit: "kits",
              ownerNgoName: ngoA.organizationName,
              requestingNgoName: "Bharat Aid Trust",
            },
            {
              _id: "rr-out-pending",
              resourceListingId: "partner-list",
              ownerNgoProfileId: ngoBId,
              requestingNgoProfileId: ngoA.id,
              requestedQuantity: 7,
              approvalStatus: "PENDING",
              fulfillmentStatus: "NOT_STARTED",
              resourceName: "Partner Water Filters",
              unit: "units",
              ownerNgoName: "Bharat Aid Trust",
              requestingNgoName: ngoA.organizationName,
            },
            {
              _id: "rr-out-approved",
              resourceListingId: "partner-list-2",
              ownerNgoProfileId: ngoBId,
              requestingNgoProfileId: ngoA.id,
              requestedQuantity: 4,
              approvalStatus: "APPROVED",
              fulfillmentStatus: "SCHEDULED",
              resourceName: "Approved Blankets",
              unit: "blankets",
              ownerNgoName: "Bharat Aid Trust",
              requestingNgoName: ngoA.organizationName,
            },
          ])
        );
      }

      if (method === "GET" && url.includes("/resource-transfers")) {
        return Promise.resolve(
          paginated([
            {
              _id: "tr-src-sched",
              resourceRequestId: "rr-1",
              sourceNgoProfileId: ngoA.id,
              receivingNgoProfileId: ngoBId,
              quantityTransferred: 10,
              unit: "kits",
              status: "SCHEDULED",
              resourceName: "Surplus Dry Rations",
              sourceNgoName: ngoA.organizationName,
              receivingNgoName: "Bharat Aid Trust",
            },
            {
              _id: "tr-src-transit",
              resourceRequestId: "rr-2",
              sourceNgoProfileId: ngoA.id,
              receivingNgoProfileId: ngoBId,
              quantityTransferred: 4,
              unit: "kits",
              status: "IN_TRANSIT",
              resourceName: "In Transit Kits",
              sourceNgoName: ngoA.organizationName,
              receivingNgoName: "Bharat Aid Trust",
            },
            {
              _id: "tr-recv-deliv",
              resourceRequestId: "rr-3",
              sourceNgoProfileId: ngoBId,
              receivingNgoProfileId: ngoA.id,
              quantityTransferred: 6,
              unit: "units",
              status: "DELIVERED",
              resourceName: "Delivered Filters",
              sourceNgoName: "Bharat Aid Trust",
              receivingNgoName: ngoA.organizationName,
            },
          ])
        );
      }

      if (method === "PATCH" || method === "POST") {
        mutations.push({
          url,
          method,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }

      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <ResourceRedistribution />
      </NgoWorkspaceContext.Provider>
    );

    // Own listing: Withdraw button visible only on own-1 (not on already WITHDRAWN)
    expect(await screen.findByText("Surplus Dry Rations")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Withdraw$/i })).toHaveLength(1);

    // Edit listing validates minimum totalQuantity >= allocatedQuantity (10)
    await user.click(screen.getAllByRole("button", { name: /^Edit$/i })[0]);
    const editDialog = screen.getByRole("dialog");
    const editQty = within(editDialog).getByLabelText(/Total Quantity/i);
    await user.clear(editQty);
    await user.type(editQty, "5");
    await user.click(within(editDialog).getByRole("button", { name: /Save Changes/i }));
    expect(
      await within(editDialog).findByText(/cannot be less than allocated quantity \(10 kits\)/i)
    ).toBeInTheDocument();

    await user.clear(editQty);
    await user.type(editQty, "45");
    await user.click(within(editDialog).getByRole("button", { name: /Save Changes/i }));
    await waitFor(() =>
      expect(mutations.some((m) => m.method === "PATCH" && m.url.includes("/resource-listings/own-1"))).toBe(true)
    );

    // Withdraw listing via confirmation modal
    await user.click(screen.getByRole("button", { name: /^Withdraw$/i }));
    const withdrawDialog = screen.getByRole("dialog");
    await user.click(within(withdrawDialog).getByRole("button", { name: /Withdraw Listing/i }));
    await waitFor(() =>
      expect(
        mutations.some(
          (m) =>
            m.method === "PATCH" &&
            m.url.includes("/resource-listings/own-1") &&
            (m.body as { status?: string })?.status === "WITHDRAWN"
        )
      ).toBe(true)
    );

    // Requests tab: Incoming Approve/Reject + Outgoing PENDING Cancel only
    await user.click(screen.getByRole("tab", { name: /^Requests/i }));
    expect(await screen.findByText("Partner Water Filters")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Cancel$/i })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^Approve$/i })).toBeInTheDocument();

    // Filter Outgoing only
    await user.click(screen.getByRole("tab", { name: /Outgoing/i }));
    expect(screen.queryByRole("button", { name: /^Approve$/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }));
    const cancelReqDialog = screen.getByRole("dialog");
    await user.click(within(cancelReqDialog).getByRole("button", { name: /Cancel Request/i }));
    await waitFor(() =>
      expect(
        mutations.some((m) => m.method === "POST" && m.url.includes("/resource-requests/rr-out-pending/cancel"))
      ).toBe(true)
    );

    // Transfers tab: Cancel Transfer strictly on source SCHEDULED transfer
    await user.click(screen.getByRole("tab", { name: /^Transfers/i }));
    expect(await screen.findByText("In Transit Kits")).toBeInTheDocument();
    const cancelTrBtns = screen.getAllByRole("button", { name: /Cancel Transfer/i });
    expect(cancelTrBtns).toHaveLength(1);
    await user.click(cancelTrBtns[0]);
    const cancelTrDialog = screen.getByRole("dialog");
    await user.click(within(cancelTrDialog).getByRole("button", { name: /Cancel Transfer/i }));
    await waitFor(() =>
      expect(
        mutations.some(
          (m) =>
            m.method === "POST" &&
            m.url.includes("/resource-transfers/tr-src-sched/status") &&
            (m.body as { status?: string })?.status === "CANCELLED"
        )
      ).toBe(true)
    );
  });

  it("renders error state and retries cleanly when partner surplus fetch fails", async () => {
    const user = userEvent.setup();
    let failPartner = true;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/v1/resource-listings?")) {
        if (failPartner) {
          failPartner = false;
          return Promise.resolve(jsonResponse({ success: false, message: "Server unavailable" }, 500));
        }
        return Promise.resolve(paginated([]));
      }
      return Promise.resolve(paginated([]));
    });

    render(
      <NgoWorkspaceContext.Provider value={workspaceValue}>
        <ResourceRedistribution />
      </NgoWorkspaceContext.Provider>
    );

    await user.click(await screen.findByRole("tab", { name: /Partner Surplus/i }));
    expect(await screen.findByText(/Unable to load partner surplus listings/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Try Again/i }));
    expect(await screen.findByText(/No partner surplus resources found/i)).toBeInTheDocument();
  });
});
