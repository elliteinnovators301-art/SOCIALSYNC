import { afterEach, describe, expect, it, vi } from "vitest";
import { ngoApi } from "@/features/ngo/services/ngo.api";
import type {
  ContributionStatus,
  ContributionType,
  TenantContributionDto,
  TenantDonationDto,
  TenantResourceListingDto,
} from "@/features/ngo/types/ngo.types";
import { setAccessToken } from "@/lib/api/token-store";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  setAccessToken(null);
  vi.restoreAllMocks();
});

describe("Stage 6 Loop 2 — NGO API wrappers & DTO alignment", () => {
  const ngoId = "676f1234567890abcdef1111";

  it("M4-01: calls cancelResourceRequest, createResourceRequest, updateTransferStatus(CANCELLED), updateResourceListing(WITHDRAWN), and listPublicResourceListings", async () => {
    setAccessToken("test-token");
    const calls: Array<{ url: string; method: string; body?: unknown; auth?: string | null }> = [];

    const mockListing: TenantResourceListingDto = {
      _id: "list-1",
      ngoProfileId: "partner-ngo",
      category: "FOOD_KITS",
      resourceName: "Ration Kits",
      totalQuantity: 40,
      allocatedQuantity: 10,
      availableQuantity: 30,
      unit: "kits",
      condition: "NEW",
      location: { city: "Pune", state: "MH", country: "India" },
      status: "PARTIALLY_ALLOCATED",
      ngo: {
        id: "partner-ngo",
        organizationName: "Partner Relief Org",
        verificationStatus: "VERIFIED",
      },
    };

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        auth: headers.get("Authorization"),
      });

      if (String(input).includes("/resource-listings?")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [mockListing],
              pagination: {
                page: 1,
                limit: 10,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          })
        );
      }

      return Promise.resolve(jsonResponse({ success: true, data: {} }));
    });

    const pubRes = await ngoApi.listPublicResourceListings({ category: "FOOD_KITS", city: "Pune" });
    expect(pubRes.data?.items[0].ngo).toEqual({
      id: "partner-ngo",
      organizationName: "Partner Relief Org",
      verificationStatus: "VERIFIED",
    });

    await ngoApi.createResourceRequest(ngoId, {
      resourceListingId: "list-1",
      requestedQuantity: 5,
      linkedRequirementId: "req-1",
      justification: "Urgent clinic need",
    });

    await ngoApi.cancelResourceRequest(ngoId, "rr/1");

    await ngoApi.updateTransferStatus(ngoId, "tr-1", "CANCELLED", "Truck delayed");

    await ngoApi.updateResourceListing(ngoId, "list-1", {
      status: "WITHDRAWN",
      totalQuantity: 25,
    });

    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toContain("/resource-listings?category=FOOD_KITS&city=Pune");

    expect(calls[1].method).toBe("POST");
    expect(calls[1].url).toContain(`/ngos/${ngoId}/resource-requests`);
    expect(calls[1].auth).toBe("Bearer test-token");
    expect(calls[1].body).toEqual({
      resourceListingId: "list-1",
      requestedQuantity: 5,
      linkedRequirementId: "req-1",
      justification: "Urgent clinic need",
    });

    expect(calls[2].method).toBe("POST");
    expect(calls[2].url).toContain(`/ngos/${ngoId}/resource-requests/rr%2F1/cancel`);
    expect(calls[2].auth).toBe("Bearer test-token");

    expect(calls[3].method).toBe("POST");
    expect(calls[3].url).toContain(`/ngos/${ngoId}/resource-transfers/tr-1/status`);
    expect(calls[3].body).toEqual({ status: "CANCELLED", trackingNotes: "Truck delayed" });

    expect(calls[4].method).toBe("PATCH");
    expect(calls[4].url).toContain(`/ngos/${ngoId}/resource-listings/list-1`);
    expect(calls[4].body).toEqual({ status: "WITHDRAWN", totalQuantity: 25 });
  });

  it("M4-02: calls createContribution and updateContributionStatus using exact backend enums and preserves enriched/masked donation & contribution DTOs", async () => {
    setAccessToken("test-token");
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];

    const validTypes: ContributionType[] = ["MONETARY_SANDBOX", "IN_KIND"];
    const validStatuses: ContributionStatus[] = [
      "PLEDGED",
      "IN_TRANSIT",
      "DELIVERED",
      "VERIFIED",
      "CANCELLED",
    ];
    expect(validTypes).toHaveLength(2);
    expect(validStatuses).toHaveLength(5);

    const anonDonation: TenantDonationDto = {
      id: "don-anon",
      campaignId: "camp-1",
      ngoProfileId: ngoId,
      donorName: "Anonymous Donor",
      amountMinor: 100000,
      currency: "INR",
      donationType: "CAMPAIGN_SUPPORT",
      isSandbox: true,
      sandboxTransactionRef: "SBX-ANON-100",
      donationDate: "2027-01-01T00:00:00.000Z",
      status: "SUCCEEDED",
      isAnonymous: true,
      isIdentityMasked: true,
    };

    const namedDonation: TenantDonationDto = {
      id: "don-named",
      campaignId: "camp-1",
      ngoProfileId: ngoId,
      donorUserId: "u-donor",
      donorName: "Meera Nair",
      amountMinor: 250000,
      currency: "INR",
      donationType: "CAMPAIGN_SUPPORT",
      isSandbox: true,
      sandboxTransactionRef: "SBX-NAMED-250",
      donationDate: "2027-01-01T00:00:00.000Z",
      status: "SUCCEEDED",
      isAnonymous: false,
      isIdentityMasked: false,
      campaign: { id: "camp-1", title: "Clean Water" },
    };

    const enrichedContribution: TenantContributionDto = {
      id: "contrib-1",
      requirementId: "req-1",
      requirementName: "Dry Ration Kits",
      ngoProfileId: ngoId,
      contributorName: "Anonymous Contributor",
      contributionType: "MONETARY_SANDBOX",
      quantity: 10,
      unit: "kits",
      donationId: "don-anon",
      donation: {
        id: "don-anon",
        amountMinor: 100000,
        currency: "INR",
        status: "SUCCEEDED",
        sandboxTransactionRef: "SBX-ANON-100",
        isSandbox: true,
      },
      contributionDate: "2027-01-01T00:00:00.000Z",
      status: "DELIVERED",
      isAnonymous: true,
      isIdentityMasked: true,
    };

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });

      if (url.includes("/donations")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [anonDonation, namedDonation],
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
      if ((init?.method ?? "GET") === "GET" && url.includes("/contributions")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              items: [enrichedContribution],
              pagination: {
                page: 1,
                limit: 10,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({ success: true, data: { contribution: enrichedContribution } }, 201)
      );
    });

    await ngoApi.createContribution(ngoId, {
      requirementId: "req-1",
      contributionType: "IN_KIND",
      quantity: 5,
      unit: "kits",
      isAnonymous: false,
      notes: "Local donation",
    });

    await ngoApi.updateContributionStatus(ngoId, "contrib-1", {
      status: "IN_TRANSIT",
      reason: "Dispatched from warehouse",
    });

    const donRes = await ngoApi.listDonations(ngoId, { page: 1, limit: 10 });
    expect(donRes.data?.items[0].donorName).toBe("Anonymous Donor");
    expect(donRes.data?.items[0].donorUserId).toBeUndefined();
    expect(donRes.data?.items[0].isIdentityMasked).toBe(true);
    expect(donRes.data?.items[1].donorName).toBe("Meera Nair");
    expect(donRes.data?.items[1].sandboxTransactionRef).toBe("SBX-NAMED-250");

    const conRes = await ngoApi.listContributions(ngoId, {
      page: 1,
      limit: 10,
      contributionType: "MONETARY_SANDBOX",
    });
    expect(conRes.data?.items[0].requirementName).toBe("Dry Ration Kits");
    expect(conRes.data?.items[0].donation?.sandboxTransactionRef).toBe("SBX-ANON-100");
    expect(conRes.data?.items[0].donation?.isSandbox).toBe(true);

    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toContain(`/ngos/${ngoId}/contributions`);
    expect(calls[0].body).toEqual({
      requirementId: "req-1",
      contributionType: "IN_KIND",
      quantity: 5,
      unit: "kits",
      isAnonymous: false,
      notes: "Local donation",
    });

    expect(calls[1].method).toBe("PATCH");
    expect(calls[1].url).toContain(`/ngos/${ngoId}/contributions/contrib-1/status`);
    expect(calls[1].body).toEqual({
      status: "IN_TRANSIT",
      reason: "Dispatched from warehouse",
    });
  });
});
