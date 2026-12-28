import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthSplitFrame } from "@/components/public/AuthAndGallery";
import { CampaignCard } from "@/components/public/CampaignCard";
import { LandingContent } from "@/components/public/LandingContent";
import { NgoCard } from "@/components/public/NgoCard";
import { VerificationBadge } from "@/components/public/ProgressAndBadge";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { EmptyState, ErrorState, Pagination } from "@/components/public/UiStates";
import {
  computeProgressPercent,
  formatMinorCurrency,
  getCampaignCoverUrl,
  humanizeLabel,
  isSafeDisplayImageUrl,
} from "@/lib/format";
import { AuthProvider } from "@/providers/AuthProvider";
import type { PublicCampaignDto, PublicNgoDto } from "@/types/public.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const sampleCampaign: PublicCampaignDto = {
  id: "camp-1",
  ngoProfileId: "ngo-1",
  title: "Clean Water Access Drive",
  slug: "clean-water-access-drive",
  summary: "Installing community filtration units across rural clusters.",
  description: "Full description of clean water project.",
  category: "ENVIRONMENT",
  images: [],
  currency: "INR",
  goalAmountMinor: 50000000,
  totalRaisedMinor: 25000000,
  totalSpentMinor: 10000000,
  successfulDonationCount: 12,
  location: { city: "Pune", state: "Maharashtra", country: "India" },
  startDate: "2026-01-10T00:00:00.000Z",
  endDate: "2026-06-30T00:00:00.000Z",
  status: "ACTIVE",
};

const sampleNgo: PublicNgoDto = {
  id: "ngo-1",
  organizationName: "Green Horizon Trust",
  description: "Working on sustainable drinking water and rural education.",
  focusAreas: ["CLEAN_WATER", "EDUCATION"],
  address: { city: "Pune", state: "Maharashtra", country: "India" },
  contactEmail: "hello@greenhorizon.example",
  verificationStatus: "VERIFIED",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("SOCIALSYNC Module 1 format utilities", () => {
  it("validates safe display image URLs and rejects traversal or javascript URLs", () => {
    expect(isSafeDisplayImageUrl("/images/hero/community-hero.jpg")).toBe(true);
    expect(isSafeDisplayImageUrl("https://example.org/photo.jpg")).toBe(true);
    expect(isSafeDisplayImageUrl("/images/../secret.txt")).toBe(false);
    expect(isSafeDisplayImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeDisplayImageUrl(undefined)).toBe(false);
  });

  it("computes clamped progress percentages safely", () => {
    expect(computeProgressPercent(250, 500)).toBe(50);
    expect(computeProgressPercent(900, 500)).toBe(100);
    expect(computeProgressPercent(-10, 500)).toBe(0);
    expect(computeProgressPercent(100, 0)).toBe(0);
  });

  it("formats currency, humanized labels, and fallback campaign covers", () => {
    expect(formatMinorCurrency(500000, "INR")).toContain("5,000");
    expect(humanizeLabel("FOOD_RELIEF")).toBe("Food Relief");
    expect(getCampaignCoverUrl(sampleCampaign)).toBe(
      "/images/auth/register-volunteers.jpg"
    );
  });
});

describe("SOCIALSYNC Module 1 public components", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders CampaignCard with progress bar, NGO label, and detail link", () => {
    render(
      <CampaignCard
        campaign={sampleCampaign}
        ngoName="Green Horizon Trust"
        isNgoVerified
      />
    );
    expect(screen.getByText("Clean Water Access Drive")).toBeInTheDocument();
    expect(screen.getByText("Green Horizon Trust")).toBeInTheDocument();
    expect(screen.getByText("Verified NGO")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Details" })).toHaveAttribute(
      "href",
      "/campaigns/camp-1"
    );
  });

  it("renders NgoCard with monogram fallback and NGO profile link", () => {
    render(<NgoCard ngo={sampleNgo} index={0} />);
    expect(screen.getByText("GH")).toBeInTheDocument();
    expect(screen.getByText("Green Horizon Trust")).toBeInTheDocument();
    expect(screen.getByText("Clean Water")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Explore NGO" })).toHaveAttribute(
      "href",
      "/ngos/ngo-1"
    );
  });

  it("renders VerificationBadge variants accurately", () => {
    const { rerender } = render(<VerificationBadge status="VERIFIED" />);
    expect(screen.getByText("Verified NGO")).toBeInTheDocument();
    rerender(<VerificationBadge status="PENDING" />);
    expect(screen.getByText("Pending Review")).toBeInTheDocument();
    rerender(<VerificationBadge status="SUSPENDED" />);
    expect(screen.getByText("SUSPENDED")).toBeInTheDocument();
  });

  it("renders AuthSplitFrame with both desktop and mobile showcase images", () => {
    render(
      <AuthSplitFrame
        imageSrc="/images/auth/login-community.jpg"
        imageAlt="Community photo"
        headline="Every Action Creates an Impact."
        supportingText="Trusted social coordination."
      >
        <p>Form slot</p>
      </AuthSplitFrame>
    );
    const images = screen.getAllByAltText("Community photo");
    expect(images.length).toBe(2);
    expect(screen.getByText("Form slot")).toBeInTheDocument();
  });

  it("toggles PublicNavbar mobile menu cleanly", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ success: false, message: "No session" }, 401)
    );
    render(
      <AuthProvider>
        <PublicNavbar />
      </AuthProvider>
    );
    const toggleBtn = screen.getByRole("button", {
      name: "Open navigation menu",
    });
    await user.click(toggleBtn);
    expect(
      screen.getByRole("navigation", { name: "Mobile navigation" })
    ).toBeInTheDocument();
  });

  it("supports EmptyState, ErrorState retry, and Pagination controls", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onPageChange = vi.fn();

    render(
      <div>
        <EmptyState title="Nothing here" description="No records yet." />
        <ErrorState description="Network issue" onRetry={onRetry} />
        <Pagination page={2} totalPages={4} onPageChange={onPageChange} />
      </div>
    );

    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it("renders LandingContent honestly with illustrative preview tags when DB has zero records", async () => {
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/auth/refresh")) {
        return jsonResponse({ success: false, message: "No session" }, 401);
      }
      return jsonResponse({
        success: true,
        message: "OK",
        data: {
          items: [],
          pagination: {
            page: 1,
            limit: 10,
            total: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
        },
      });
    });

    render(
      <AuthProvider>
        <LandingContent />
      </AuthProvider>
    );

    expect(
      screen.getByRole("heading", {
        name: "Together, We Turn Needs Into Action.",
      })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getAllByText(/Illustrative Preview/i).length).toBeGreaterThan(
        0
      );
    });
    expect(
      screen.getByText(
        /no NGOs or campaigns have been published in the database yet/i
      )
    ).toBeInTheDocument();
  });
});
