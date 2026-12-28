import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DonationHistory } from "@/features/donor/components/DonationHistory";
import { DonationReceipt } from "@/features/donor/components/DonationReceipt";
import { DonorDashboard } from "@/features/donor/components/DonorDashboard";
import { DonorLayoutClient } from "@/features/donor/components/DonorLayoutClient";
import { NeedsDiscovery } from "@/features/donor/components/NeedsDiscovery";
import { SandboxDonationFlow } from "@/features/donor/components/SandboxDonationFlow";
import {
  computeRequirementProgress,
  sandboxDonationFormSchema,
} from "@/features/donor/validators/donor.validators";
import { AuthContext } from "@/providers/AuthProvider";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";

let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/donor",
  useSearchParams: () => mockSearchParams,
}));

function makeUser(role: SafeUserDto["role"] = "DONOR"): SafeUserDto {
  return {
    id: "donor-1",
    fullName: "Priya Sharma",
    email: "priya@example.org",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
}

function makeAuth(role: SafeUserDto["role"] = "DONOR"): AuthContextValue {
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
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const sampleDonation = {
  id: "don-1",
  campaignId: "camp-1",
  ngoProfileId: "ngo-1",
  amountMinor: 150000,
  currency: "INR",
  donationType: "CAMPAIGN_SUPPORT",
  isSandbox: true,
  sandboxTransactionRef: "SBX-2026-ABC123",
  donationDate: "2026-12-01T10:00:00.000Z",
  status: "SUCCEEDED",
  isAnonymous: true,
  isIdentityMasked: false,
  donorMessage: "Warm wishes!",
  campaign: {
    id: "camp-1",
    title: "Clean Water Drive",
    slug: "clean-water-drive",
    category: "ENVIRONMENT",
    status: "ACTIVE",
  },
  ngo: {
    id: "ngo-1",
    organizationName: "Green Horizon Trust",
    verificationStatus: "VERIFIED",
  },
};

const sampleCampaign = {
  id: "camp-1",
  ngoProfileId: "ngo-1",
  title: "Clean Water Drive",
  slug: "clean-water-drive",
  summary: "Installing filtration units.",
  description: "Full description.",
  category: "ENVIRONMENT",
  images: [],
  currency: "INR",
  goalAmountMinor: 5000000,
  totalRaisedMinor: 1500000,
  totalSpentMinor: 0,
  successfulDonationCount: 10,
  location: { city: "Pune", state: "MH", country: "India" },
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  status: "ACTIVE",
};

describe("Phase 2 donor validators & progress helpers", () => {
  it("converts valid major currency amounts safely to integer minor units and rejects invalid input", () => {
    const ok = sandboxDonationFormSchema.safeParse({ amountMajor: "250.50" });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.amountMajor).toBe(25050);

    expect(sandboxDonationFormSchema.safeParse({ amountMajor: "0" }).success).toBe(false);
    expect(sandboxDonationFormSchema.safeParse({ amountMajor: "-10" }).success).toBe(false);
    expect(sandboxDonationFormSchema.safeParse({ amountMajor: "12.345" }).success).toBe(false);
    expect(sandboxDonationFormSchema.safeParse({ amountMajor: "abc" }).success).toBe(false);
  });

  it("safely computes requirement progress including zero denominator", () => {
    expect(computeRequirementProgress(10, 20, 100)).toBe(30);
    expect(computeRequirementProgress(10, 20, 0)).toBe(0);
    expect(computeRequirementProgress(80, 50, 100)).toBe(100);
  });
});

describe("Phase 2 Donor screens", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    mockSearchParams = new URLSearchParams();
    vi.restoreAllMocks();
  });

  it("blocks non-DONOR roles from DonorLayoutClient", () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, message: "ok", data: { unreadCount: 0 } })
    );
    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <DonorLayoutClient>
          <div>Secret Donor UI</div>
        </DonorLayoutClient>
      </AuthContext.Provider>
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Donor workspace restricted");
    expect(screen.queryByText("Secret Donor UI")).not.toBeInTheDocument();
  });

  it("renders DonorDashboard with lifetime KPIs, sandbox notice, and recent donation", async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/donations/me/summary")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              summary: {
                totalDonations: 14,
                succeededCount: 11,
                pendingCount: 1,
                failedCount: 2,
                reversedCount: 0,
                succeededTotalsByCurrency: [
                  { currency: "INR", totalAmountMinor: 550000, count: 11 },
                ],
              },
            },
          })
        );
      }
      if (url.includes("/donations/me")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [sampleDonation],
              pagination: { page: 1, limit: 5, total: 14, totalPages: 3, hasNextPage: true, hasPrevPage: false },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [],
            pagination: { page: 1, limit: 3, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
          },
        })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth("DONOR")}>
        <DonorDashboard />
      </AuthContext.Provider>
    );

    expect(await screen.findByText("Hello, Priya")).toBeInTheDocument();
    expect(screen.getByText(/SANDBOX MODE — NO REAL MONEY IS TRANSFERRED/i)).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByText("Clean Water Drive")).toBeInTheDocument();
    expect(screen.getByText("Green Horizon Trust")).toBeInTheDocument();
  });

  it("DonationHistory sends status filter query parameter when selecting a tab", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/campaigns")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { items: [sampleCampaign], pagination: { page: 1, limit: 100, total: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false } },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [sampleDonation],
            pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false },
          },
        })
      );
    });
    global.fetch = fetchSpy;

    render(<DonationHistory />);
    await screen.findByText("Green Horizon Trust · Anonymous");

    await user.click(screen.getByRole("tab", { name: "Failed" }));
    await waitFor(() => {
      const calls = fetchSpy.mock.calls.map((c) => String(c[0]));
      expect(calls.some((u) => u.includes("/donations/me") && u.includes("status=FAILED"))).toBe(true);
    });
  });

  it("DonationReceipt renders watermarked printable receipt and handles 404 safely", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    const user = userEvent.setup();
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, message: "ok", data: { donation: sampleDonation } })
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: false, message: "Donation not found", code: "NOT_FOUND" }, 404)
      );

    const { rerender } = render(<DonationReceipt donationId="don-1" />);
    expect(await screen.findByText("SBX-2026-ABC123")).toBeInTheDocument();
    expect(screen.getAllByText(/SANDBOX — NOT A VALID TAX RECEIPT/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Anonymous/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Print Sandbox Receipt/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    rerender(<DonationReceipt donationId="don-other" />);
    expect(await screen.findByText("Donation not found")).toBeInTheDocument();
  });

  it("NeedsDiscovery displays progress, shortage, and linked campaign monetary CTA", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        message: "ok",
        data: {
          items: [
            {
              _id: "req-1",
              ngoProfileId: "ngo-1",
              campaignId: "camp-1",
              category: "FOOD_KITS",
              resourceName: "Dry Ration Kits",
              unit: "kits",
              requiredQuantity: 100,
              onHandQuantity: 20,
              fulfilledQuantity: 30,
              shortageQuantity: 50,
              urgency: "HIGH",
              location: { city: "Pune", state: "MH", country: "India" },
              requiredByDate: "2026-12-30T00:00:00.000Z",
              status: "PARTIALLY_FULFILLED",
              ngo: { id: "ngo-1", organizationName: "Hope Trust", verificationStatus: "VERIFIED" },
              campaign: { id: "camp-1", title: "Clean Water Drive", status: "ACTIVE", currency: "INR", goalAmountMinor: 5000000, totalRaisedMinor: 1500000 },
            },
          ],
          pagination: { page: 1, limit: 9, total: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false },
        },
      })
    );

    render(<NeedsDiscovery />);
    expect(await screen.findByText("Dry Ration Kits")).toBeInTheDocument();
    expect(screen.getByText("Hope Trust")).toBeInTheDocument();
    expect(screen.getByText("50 kits")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Contribute to Need/i })
    ).toHaveAttribute("href", "/donor/donate/camp-1?requirementId=req-1");
  });

  it("SandboxDonationFlow preserves Idempotency-Key on retry and shows SUCCEEDED and FAILED results", async () => {
    const user = userEvent.setup();
    const seenKeys: string[] = [];

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/donations") && init?.method === "POST") {
        const headers = init.headers as Record<string, string>;
        seenKeys.push(headers["Idempotency-Key"]);
        if (seenKeys.length === 1) {
          return Promise.resolve(
            jsonResponse({ success: false, message: "Temporary failure" }, 500)
          );
        }
        const body = JSON.parse(String(init.body));
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              donation: {
                ...sampleDonation,
                status: body.simulateOutcome,
                ...(body.simulateOutcome === "FAILED"
                  ? { failureReason: "Simulated sandbox failure" }
                  : {}),
              },
              replayed: false,
            },
          })
        );
      }
      if (url.includes("/ngos")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { campaign: sampleCampaign, updates: [] },
        })
      );
    });

    render(<SandboxDonationFlow campaignId="camp-1" />);
    await screen.findByText("Clean Water Drive");

    // 1st attempt fails (500) -> key retained on retry
    await user.click(screen.getByRole("button", { name: "Submit Sandbox Donation" }));
    await screen.findByRole("alert");

    // 2nd attempt retries with SAME idempotency key -> succeeds
    await user.click(screen.getByRole("button", { name: "Submit Sandbox Donation" }));
    expect(await screen.findByText("Sandbox Donation Successful")).toBeInTheDocument();
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);
    expect(screen.getByRole("link", { name: /View Sandbox Receipt/i })).toHaveAttribute(
      "href",
      "/donor/donations/don-1"
    );
  });

  it("SandboxDonationFlow renders simulated FAILED result cleanly", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/donations") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              donation: {
                ...sampleDonation,
                status: "FAILED",
                failureReason: "Simulated sandbox failure",
              },
              replayed: false,
            },
          })
        );
      }
      if (url.includes("/ngos")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { campaign: sampleCampaign, updates: [] },
        })
      );
    });

    render(<SandboxDonationFlow campaignId="camp-1" />);
    await screen.findByText("Clean Water Drive");
    await user.click(screen.getByLabelText("Simulate Failure"));
    await user.click(screen.getByRole("button", { name: "Submit Sandbox Donation" }));

    expect(await screen.findByText("Sandbox Donation Failed")).toBeInTheDocument();
    expect(screen.getByText("Simulated sandbox failure")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try Again/i })).toBeInTheDocument();
  });
});
