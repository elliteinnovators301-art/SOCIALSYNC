import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "@/lib/api/api-client";
import {
  classifyModerationError,
  isSafeDocumentUrl,
} from "@/features/moderator/services/moderator.errors";
import { AuditLogExplorer } from "@/features/moderator/components/AuditLogExplorer";
import { CampaignReviewDetails } from "@/features/moderator/components/CampaignReviewDetails";
import { CampaignReviewQueue } from "@/features/moderator/components/CampaignReviewQueue";
import { ExpenseVerification } from "@/features/moderator/components/ExpenseVerification";
import { FulfillmentReview } from "@/features/moderator/components/FulfillmentReview";
import { ImpactReportReview } from "@/features/moderator/components/ImpactReportReview";
import { ModeratorDashboard } from "@/features/moderator/components/ModeratorDashboard";
import { ModeratorLayoutClient } from "@/features/moderator/components/ModeratorLayoutClient";
import { NgoVerificationDetails } from "@/features/moderator/components/NgoVerificationDetails";
import { NgoVerificationQueue } from "@/features/moderator/components/NgoVerificationQueue";
import { UserManagement } from "@/features/moderator/components/UserManagement";
import type {
  AuthContextValue,
  SafeUserDto,
} from "@/features/auth/types/auth.types";
import { AuthContext } from "@/providers/AuthProvider";

const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  usePathname: () => "/moderator",
  useSearchParams: () => new URLSearchParams(),
}));

function makeUser(role: SafeUserDto["role"]): SafeUserDto {
  return {
    id: `user-${role.toLowerCase()}`,
    fullName: "Ananya Rao",
    email: `${role.toLowerCase()}@socialsync.org`,
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
}

function makeAuth(
  role: SafeUserDto["role"],
  overrides: Partial<AuthContextValue> = {}
): AuthContextValue {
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
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function paginatedResponse<T>(items: T[], total: number, limit = 1) {
  return jsonResponse({
    success: true,
    message: "ok",
    data: {
      items,
      pagination: {
        page: 1,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        hasNextPage: total > limit,
        hasPrevPage: false,
      },
    },
  });
}

const sampleAuditItems = [
  {
    id: "audit-1",
    actorUserId: "676f1234567890abcdef0001",
    actorRole: "MODERATOR",
    action: "NGO_VERIFICATION_VERIFIED",
    entityType: "NGOProfile",
    entityId: "676f1234567890abcdef1111",
    timestamp: "2026-12-28T10:30:00.000Z",
    metadata: { previousStatus: "PENDING", newStatus: "VERIFIED" },
  },
  {
    id: "audit-2",
    actorUserId: "676f1234567890abcdef0002",
    actorRole: "PLATFORM_ADMIN",
    action: "EXPENSE_RECEIPT_ACCESSED",
    entityType: "CampaignExpense",
    entityId: "676f1234567890abcdef2222",
    timestamp: "2026-12-28T10:45:00.000Z",
    metadata: { accessScope: "PLATFORM_MODERATION" },
  },
];

function mockModeratorFetch(overrides: Record<string, () => Promise<Response>> = {}) {
  return vi.fn().mockImplementation((input: string) => {
    const url = String(input);
    for (const [pattern, handler] of Object.entries(overrides)) {
      if (url.includes(pattern)) {
        return handler();
      }
    }
    if (url.includes("/notifications/unread-count")) {
      return Promise.resolve(
        jsonResponse({ success: true, message: "ok", data: { unreadCount: 4 } })
      );
    }
    if (url.includes("/moderation/ngos")) {
      return Promise.resolve(paginatedResponse([{ id: "ngo-1" }], 7));
    }
    if (url.includes("/moderation/campaigns")) {
      return Promise.resolve(paginatedResponse([{ id: "camp-1" }], 3));
    }
    if (url.includes("/moderation/fulfillments")) {
      return Promise.resolve(paginatedResponse([{ id: "ful-1" }], 5));
    }
    if (url.includes("/moderation/expenses")) {
      return Promise.resolve(paginatedResponse([{ id: "exp-1" }], 2));
    }
    if (url.includes("/moderation/impact-reports")) {
      return Promise.resolve(paginatedResponse([{ id: "imp-1" }], 1));
    }
    if (url.includes("/admin/audit-logs")) {
      return Promise.resolve(paginatedResponse(sampleAuditItems, 42, 8));
    }
    return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
  });
}

describe("Module 5B — Moderator layout & role protection", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    mockReplace.mockReset();
    vi.restoreAllMocks();
  });

  it("allows MODERATOR and PLATFORM_ADMIN access and shows unread badge and future nav entries as disabled", async () => {
    global.fetch = mockModeratorFetch();

    const { rerender } = render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ModeratorLayoutClient>
          <div>Moderator Content</div>
        </ModeratorLayoutClient>
      </AuthContext.Provider>
    );

    expect(screen.getByText("Moderator Content")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Dashboard/i })
    ).toHaveAttribute("href", "/moderator");
    expect(
      screen.getByRole("link", { name: /Dashboard/i })
    ).toHaveAttribute("aria-current", "page");

    // Stage 5C, 5D, and 5E routes are all active links
    expect(
      screen.getByRole("link", { name: /NGO Verification/i })
    ).toHaveAttribute("href", "/moderator/ngos");
    expect(
      screen.getByRole("link", { name: /Campaign Review/i })
    ).toHaveAttribute("href", "/moderator/campaigns");
    expect(
      screen.getByRole("link", { name: /Fulfillment Review/i })
    ).toHaveAttribute("href", "/moderator/fulfillments");
    expect(
      screen.getByRole("link", { name: /Expense Verification/i })
    ).toHaveAttribute("href", "/moderator/expenses");
    expect(
      screen.getByRole("link", { name: /Impact Report Review/i })
    ).toHaveAttribute("href", "/moderator/impact-reports");
    expect(
      screen.getByRole("link", { name: /Platform Audit Logs/i })
    ).toHaveAttribute("href", "/moderator/audit-logs");
    expect(
      screen.queryByRole("link", { name: /Moderation History/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /User Management/i })
    ).toHaveAttribute("href", "/moderator/users");

    await waitFor(() => {
      expect(screen.getByLabelText("4 unread notifications")).toBeInTheDocument();
    });

    rerender(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <ModeratorLayoutClient>
          <div>Admin Content</div>
        </ModeratorLayoutClient>
      </AuthContext.Provider>
    );

    expect(screen.getByText("Admin Content")).toBeInTheDocument();
    expect(screen.getAllByText("Platform Admin").length).toBeGreaterThan(0);
  });

  it("blocks DONOR, VOLUNTEER, and NGO_ADMIN roles from Moderator workspace", () => {
    global.fetch = mockModeratorFetch();

    for (const deniedRole of ["DONOR", "VOLUNTEER", "NGO_ADMIN"] as const) {
      const { unmount } = render(
        <AuthContext.Provider value={makeAuth(deniedRole)}>
          <ModeratorLayoutClient>
            <div>Protected Moderator UI</div>
          </ModeratorLayoutClient>
        </AuthContext.Provider>
      );

      expect(screen.getByRole("alert")).toHaveTextContent(
        "Moderator workspace restricted"
      );
      expect(
        screen.queryByText("Protected Moderator UI")
      ).not.toBeInTheDocument();
      unmount();
    }
  });

  it("redirects unauthenticated users via existing AuthGuard flow", async () => {
    global.fetch = mockModeratorFetch();

    render(
      <AuthContext.Provider
        value={makeAuth("MODERATOR", { user: null, isAuthenticated: false })}
      >
        <ModeratorLayoutClient>
          <div>Protected Moderator UI</div>
        </ModeratorLayoutClient>
      </AuthContext.Provider>
    );

    expect(
      screen.queryByText("Protected Moderator UI")
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/login?next=%2Fmoderator");
    });
  });
});

describe("Module 5B — ModeratorDashboard", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders loading states initially and then accurate pagination.total counts, disabled future cards, and truthful SoD/audit labels", async () => {
    let resolveNgos: ((res: Response) => void) | undefined;
    const fetchMock = mockModeratorFetch({
      "/moderation/ngos": () =>
        new Promise<Response>((resolve) => {
          resolveNgos = resolve;
        }),
    });
    global.fetch = fetchMock;

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ModeratorDashboard />
      </AuthContext.Provider>
    );

    expect(
      screen.getByLabelText("Loading Pending NGO Verifications")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Loading live pending counts/i)
    ).toBeInTheDocument();

    resolveNgos?.(paginatedResponse([{ id: "ngo-1" }], 7));

    await waitFor(() => {
      expect(
        screen.getByText(/18 combined pending records reported below/i)
      ).toBeInTheDocument();
    });

    // Verify exact limit=1 filter queries (never using first-page length)
    const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(
      calledUrls.some(
        (u) =>
          u.includes("/moderation/ngos") &&
          u.includes("verificationStatus=PENDING") &&
          u.includes("limit=1")
      )
    ).toBe(true);
    expect(
      calledUrls.some(
        (u) =>
          u.includes("/moderation/campaigns") &&
          u.includes("status=PENDING_APPROVAL") &&
          u.includes("limit=1")
      )
    ).toBe(true);

    // All five summary cards are now live links with truthful SoD scope badges
    expect(
      screen.queryByText(/Queue pages are coming in a future stage/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Soon")).not.toBeInTheDocument();

    const expectedCards = [
      {
        label: "Pending NGO Verifications",
        href: "/moderator/ngos",
        scope: "Total · incl. self",
      },
      {
        label: "Pending Campaign Reviews",
        href: "/moderator/campaigns",
        scope: "Total · incl. self",
      },
      {
        label: "Pending Fulfillments",
        href: "/moderator/fulfillments",
        scope: "Actionable · SoD filtered",
      },
      {
        label: "Pending Expenses",
        href: "/moderator/expenses",
        scope: "Actionable · SoD filtered",
      },
      {
        label: "Pending Impact Reports",
        href: "/moderator/impact-reports",
        scope: "Actionable · SoD filtered",
      },
    ];

    for (const { label, href, scope } of expectedCards) {
      const cardLink = screen.getByRole("link", { name: new RegExp(label, "i") });
      expect(cardLink).toHaveAttribute("href", href);
      expect(cardLink).not.toHaveAttribute("aria-disabled");
      expect(within(cardLink).getByText("Open queue")).toBeInTheDocument();
      expect(within(cardLink).getByText(scope)).toBeInTheDocument();
    }

    // Audit trail section heading reflects unfiltered platform scope
    expect(
      screen.getByRole("heading", { name: "Recent Platform Audit Activity" })
    ).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Ngo Verification Verified")).toBeInTheDocument();
    expect(within(table).getByText("NGOProfile")).toBeInTheDocument();
    expect(within(table).getByText("Expense Receipt Accessed")).toBeInTheDocument();
    expect(within(table).getByText("CampaignExpense")).toBeInTheDocument();
    expect(screen.getByText("42 total logged events")).toBeInTheDocument();
  });

  it("renders clean empty state when queues are zero and no audit logs exist", async () => {
    global.fetch = mockModeratorFetch({
      "/moderation/ngos": () => Promise.resolve(paginatedResponse([], 0)),
      "/moderation/campaigns": () => Promise.resolve(paginatedResponse([], 0)),
      "/moderation/fulfillments": () => Promise.resolve(paginatedResponse([], 0)),
      "/moderation/expenses": () => Promise.resolve(paginatedResponse([], 0)),
      "/moderation/impact-reports": () =>
        Promise.resolve(paginatedResponse([], 0)),
      "/admin/audit-logs": () => Promise.resolve(paginatedResponse([], 0, 8)),
    });

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ModeratorDashboard />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/0 combined pending records reported below/i)
      ).toBeInTheDocument();
    });
    expect(screen.getByText("No platform audit activity yet")).toBeInTheDocument();
  });

  it("handles independent API failures without blocking healthy dashboard sections", async () => {
    global.fetch = mockModeratorFetch({
      "/moderation/expenses": () =>
        Promise.resolve(
          jsonResponse(
            { success: false, message: "Internal DB trace" },
            503
          )
        ),
      "/admin/audit-logs": () =>
        Promise.resolve(
          jsonResponse(
            { success: false, message: "Audit access forbidden" },
            403
          )
        ),
    });

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ModeratorDashboard />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "The server encountered an unexpected error. Please try again shortly."
        )
      ).toBeInTheDocument();
    });

    // Healthy summary cards still display their exact server totals
    const ngoCard = screen.getByRole("link", {
      name: /Pending NGO Verifications/i,
    });
    const campCard = screen.getByRole("link", {
      name: /Pending Campaign Reviews/i,
    });
    expect(within(ngoCard).getByText("7")).toBeInTheDocument();
    expect(within(campCard).getByText("3")).toBeInTheDocument();

    // Audit error renders independently
    expect(screen.getByText("Audit access forbidden")).toBeInTheDocument();
    expect(screen.queryByText("Internal DB trace")).not.toBeInTheDocument();
  });

  it("supports manual refresh and re-fetches live dashboard data", async () => {
    const fetchMock = mockModeratorFetch();
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ModeratorDashboard />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/18 combined pending records/i)
      ).toBeInTheDocument();
    });

    const initialCalls = fetchMock.mock.calls.length;
    await user.click(screen.getByRole("button", { name: /Refresh overview/i }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThan(initialCalls);
    });
  });
});

const sampleNgoItem = {
  id: "ngo-101",
  organizationName: "Hope Relief Trust",
  registrationNumber: "REG-2026-101",
  address: { city: "Pune", state: "Maharashtra", country: "India" },
  contactEmail: "contact@hope.example.org",
  verificationStatus: "PENDING",
  createdAt: "2026-12-20T10:00:00.000Z",
};

const sampleNgoVerification = {
  id: "ngo-101",
  organizationName: "Hope Relief Trust",
  registrationNumber: "REG-2026-101",
  verificationStatus: "PENDING",
  verificationDocuments: [
    {
      docType: "Registration Certificate",
      fileUrl: "https://storage.example.org/docs/reg-101.pdf",
      uploadedAt: "2026-12-21T08:00:00.000Z",
    },
    {
      docType: "Unsafe Script Link",
      fileUrl: "javascript:alert(1)",
      uploadedAt: "2026-12-21T08:05:00.000Z",
    },
  ],
};

const sampleCampaignItem = {
  id: "camp-202",
  ngoProfileId: "ngo-101",
  createdByUserId: "user-other",
  title: "School Drinking Water Project",
  slug: "school-drinking-water",
  summary: "Installing safe water units in 5 schools.",
  description: "Full campaign description with budget milestones.",
  category: "HEALTHCARE",
  images: [],
  currency: "INR",
  goalAmountMinor: 5000000,
  totalRaisedMinor: 1200000,
  totalSpentMinor: 0,
  successfulDonationCount: 4,
  location: { city: "Pune", state: "Maharashtra", country: "India" },
  startDate: "2026-12-01T00:00:00.000Z",
  endDate: "2027-03-01T00:00:00.000Z",
  status: "PENDING_APPROVAL",
  moderationHistory: [
    {
      decision: "REJECTED",
      moderatorId: "676f1234567890abcdef9999",
      notes: "Initial draft needed clearer timeline.",
      decidedAt: "2026-12-18T10:00:00.000Z",
    },
  ],
  submittedAt: "2026-12-22T09:00:00.000Z",
  createdAt: "2026-12-15T09:00:00.000Z",
};

describe("Module 5C — NGO Verification Queue & Details", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders NGO queue, supports status tabs, city filter, and pagination", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url.includes("page=2")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [
                {
                  ...sampleNgoItem,
                  id: "ngo-102",
                  organizationName: "Seva Care Foundation",
                },
              ],
              pagination: {
                page: 2,
                limit: 10,
                total: 12,
                totalPages: 2,
                hasNextPage: false,
                hasPrevPage: true,
              },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [sampleNgoItem],
            pagination: {
              page: 1,
              limit: 10,
              total: 12,
              totalPages: 2,
              hasNextPage: true,
              hasPrevPage: false,
            },
          },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationQueue />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: "Review" })
    ).toHaveAttribute("href", "/moderator/ngos/ngo-101");

    // Status tab filter
    await user.click(screen.getByRole("tab", { name: "Verified" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((c) =>
          String(c[0]).includes("verificationStatus=VERIFIED")
        )
      ).toBe(true);
    });

    // City filter
    await user.type(screen.getByLabelText(/City/i), "Pune");
    await user.click(screen.getByRole("button", { name: /Apply filter/i }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((c) => String(c[0]).includes("city=Pune"))
      ).toBe(true);
    });

    // Pagination next page
    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => {
      expect(screen.getByText("Seva Care Foundation")).toBeInTheDocument();
    });
  });

  it("loads NGO verification details, blocks unsafe doc links, validates notes, verifies, and prevents double submit", async () => {
    let resolveVerify: ((res: Response) => void) | undefined;
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/verify")) {
        return new Promise<Response>((resolve) => {
          resolveVerify = resolve;
        });
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { verification: sampleNgoVerification },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="ngo-101" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });

    // Safe document link allowed, unsafe javascript: blocked
    expect(
      screen.getByRole("link", { name: /Open document/i })
    ).toHaveAttribute("href", "https://storage.example.org/docs/reg-101.pdf");
    expect(
      screen.getByText("Unsafe document URL blocked")
    ).toBeInTheDocument();

    // Open verify modal & test required notes validation
    await user.click(screen.getByRole("button", { name: /Verify NGO/i }));
    await user.click(
      screen.getByRole("button", { name: /Confirm Verification/i })
    );
    expect(
      screen.getByText(/Please enter at least 3 characters/i)
    ).toBeInTheDocument();

    // Submit valid decision and verify duplicate click does not trigger second POST
    await user.type(
      screen.getByLabelText(/Verification notes/i),
      "All documents verified and valid."
    );
    const confirmBtn = screen.getByRole("button", {
      name: /Confirm Verification/i,
    });
    await user.click(confirmBtn);
    await user.click(confirmBtn);

    const postCalls = fetchMock.mock.calls.filter(
      (c) => (c[1] as RequestInit | undefined)?.method === "POST"
    );
    expect(postCalls).toHaveLength(1);

    resolveVerify?.(
      jsonResponse({
        success: true,
        message: "ok",
        data: {
          verification: {
            ...sampleNgoVerification,
            verificationStatus: "VERIFIED",
            verificationNotes: "All documents verified and valid.",
          },
        },
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("NGO verification decision recorded as VERIFIED.")
      ).toBeInTheDocument();
    });
  });

  it("displays 404 state for missing NGO and clear SoD restriction on self-verify 403", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce(
      jsonResponse({ success: false, message: "NGO profile not found" }, 404)
    );

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="missing-id" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Record not found")).toBeInTheDocument();
    });
    unmount();

    // SoD error on decision submit
    const user = userEvent.setup();
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: "SOD_VIOLATION",
              message: "You cannot verify or moderate an NGO you created",
            },
            403
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { verification: sampleNgoVerification },
        })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="ngo-101" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Verify NGO/i }));
    await user.type(
      screen.getByLabelText(/Verification notes/i),
      "Attempting self verification."
    );
    await user.click(
      screen.getByRole("button", { name: /Confirm Verification/i })
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Separation of Duties prevented this action/i)
      ).toBeInTheDocument();
    });
  });

  it("handles 409 conflict and 5xx backend errors safely during NGO decisions", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            { success: false, message: "Internal stack trace secret" },
            500
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { verification: sampleNgoVerification },
        })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="ngo-101" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Reject NGO/i }));
    await user.type(
      screen.getByLabelText(/Verification notes/i),
      "Missing required registration proof."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "The server encountered an unexpected error. Please try again shortly."
        )
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText("Internal stack trace secret")
    ).not.toBeInTheDocument();
  });
});

describe("Module 5C — Campaign Review Queue & Details", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders campaign queue with status filtering and pagination", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url.includes("page=2")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [
                {
                  ...sampleCampaignItem,
                  id: "camp-203",
                  title: "Rural Library Drive",
                },
              ],
              pagination: {
                page: 2,
                limit: 10,
                total: 15,
                totalPages: 2,
                hasNextPage: false,
                hasPrevPage: true,
              },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [sampleCampaignItem],
            pagination: {
              page: 1,
              limit: 10,
              total: 15,
              totalPages: 2,
              hasNextPage: true,
              hasPrevPage: false,
            },
          },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <CampaignReviewQueue />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("School Drinking Water Project")
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: "Review" })
    ).toHaveAttribute("href", "/moderator/campaigns/camp-202");

    await user.click(screen.getByRole("tab", { name: "Approved" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((c) =>
          String(c[0]).includes("status=APPROVED")
        )
      ).toBe(true);
    });

    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => {
      expect(screen.getByText("Rural Library Drive")).toBeInTheDocument();
    });
  });

  it("loads campaign details, displays safe NGO summary and history, approves and rejects with notes validation and double-submit lock", async () => {
    let resolveDecide: ((res: Response) => void) | undefined;
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST" && url.includes("/decide")) {
        return new Promise<Response>((resolve) => {
          resolveDecide = resolve;
        });
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            campaign: sampleCampaignItem,
            ngo: {
              id: "ngo-101",
              organizationName: "Hope Relief Trust",
              registrationNumber: "REG-2026-101",
              verificationStatus: "VERIFIED",
              location: { city: "Pune", state: "Maharashtra", country: "India" },
            },
          },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="camp-202" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("School Drinking Water Project")
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    expect(
      screen.getByText("Initial draft needed clearer timeline.")
    ).toBeInTheDocument();

    // Notes validation
    await user.click(screen.getByRole("button", { name: /Approve Campaign/i }));
    await user.click(screen.getByRole("button", { name: /Confirm Approval/i }));
    expect(
      screen.getByText(/Please enter at least 3 characters/i)
    ).toBeInTheDocument();

    // Valid submit + double click protection
    await user.type(
      screen.getByLabelText(/Moderation notes/i),
      "Timeline and goals are clear."
    );
    const approveBtn = screen.getByRole("button", { name: /Confirm Approval/i });
    await user.click(approveBtn);
    await user.click(approveBtn);

    const postCalls = fetchMock.mock.calls.filter(
      (c) => (c[1] as RequestInit | undefined)?.method === "POST"
    );
    expect(postCalls).toHaveLength(1);

    resolveDecide?.(
      jsonResponse({
        success: true,
        message: "ok",
        data: {
          campaign: {
            ...sampleCampaignItem,
            status: "APPROVED",
          },
        },
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText("Campaign decision recorded as APPROVED.")
      ).toBeInTheDocument();
    });
    // Non-pending campaign disables further decisions
    expect(
      screen.getByRole("button", { name: /Approve Campaign/i })
    ).toBeDisabled();
  });

  it("displays clear SoD restriction on self-authored campaign load and 404 on missing campaign", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          code: "SOD_VIOLATION",
          message: "You cannot review a campaign you created",
        },
        403
      )
    );

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="self-camp" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("Separation of Duties restriction")
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: /Return to Campaign Queue/i })
    ).toHaveAttribute("href", "/moderator/campaigns");
    unmount();

    global.fetch = vi.fn().mockResolvedValueOnce(
      jsonResponse({ success: false, message: "Campaign not found" }, 404)
    );

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="missing-camp" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Record not found")).toBeInTheDocument();
    });
  });

  it("handles 409 state conflict on campaign rejection cleanly", async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              message: "Only PENDING_APPROVAL campaigns can be moderated",
            },
            409
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { campaign: sampleCampaignItem },
        })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="camp-202" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("School Drinking Water Project")
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Reject Campaign/i }));
    await user.type(
      screen.getByLabelText(/Moderation notes/i),
      "Budget breakdown needs revision."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));

    await waitFor(() => {
      expect(
        within(screen.getByRole("dialog")).getByText(
          "Only PENDING_APPROVAL campaigns can be moderated"
        )
      ).toBeInTheDocument();
    });
  });

  it("handles campaign rejection (200) and 5xx backend errors safely", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            { success: false, message: "Internal campaign DB error" },
            500
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { campaign: sampleCampaignItem },
        })
      );
    });
    global.fetch = fetchMock;

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="camp-202" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("School Drinking Water Project")
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Reject Campaign/i }));
    await user.type(
      screen.getByLabelText(/Moderation notes/i),
      "Incomplete impact plan."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "The server encountered an unexpected error. Please try again shortly."
        )
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText("Internal campaign DB error")
    ).not.toBeInTheDocument();

    // Retry succeeds with 200 REJECTED
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { campaign: { ...sampleCampaignItem, status: "REJECTED" } },
        })
      )
    );
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Campaign decision recorded as REJECTED.")
      ).toBeInTheDocument();
    });
  });
});

describe("Module 5C — Security helpers & NGO 409 / SUSPENDED coverage", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("validates document URLs strictly and rejects malicious, encoded, and protocol-relative values", () => {
    expect(isSafeDocumentUrl("https://storage.example.org/docs/reg.pdf")).toBe(true);
    expect(isSafeDocumentUrl("http://localhost:5000/uploads/reg.pdf")).toBe(true);
    expect(isSafeDocumentUrl("/uploads/ngo/reg-101.pdf")).toBe(true);

    expect(isSafeDocumentUrl(undefined)).toBe(false);
    expect(isSafeDocumentUrl("")).toBe(false);
    expect(isSafeDocumentUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeDocumentUrl("JAVASCRIPT:alert(1)")).toBe(false);
    expect(isSafeDocumentUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeDocumentUrl("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeDocumentUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeDocumentUrl("//evil.example/doc.pdf")).toBe(false);
    expect(isSafeDocumentUrl("/other/path/doc.pdf")).toBe(false);
    expect(isSafeDocumentUrl("/uploads/")).toBe(false);
    expect(isSafeDocumentUrl("/uploads//evil.example")).toBe(false);
    expect(isSafeDocumentUrl("/uploads/a//b.pdf")).toBe(false);
    expect(isSafeDocumentUrl("/uploads/../secret.env")).toBe(false);
    expect(isSafeDocumentUrl("/uploads/%2e%2e/secret.env")).toBe(false);
    expect(isSafeDocumentUrl("/uploads/dir\\secret.pdf")).toBe(false);
    expect(isSafeDocumentUrl("/uploads/doc.pdf?x=1")).toBe(false);
    expect(isSafeDocumentUrl("https://example.org/\nreg.pdf")).toBe(false);
    expect(isSafeDocumentUrl(`https://example.org/${"a".repeat(500)}`)).toBe(false);
  });

  it("distinguishes 403 SOD_VIOLATION from non-SoD 403, 401, and 422 errors", () => {
    const sod = classifyModerationError(
      new ApiClientError({
        statusCode: 403,
        code: "SOD_VIOLATION",
        message: "Cannot review own record",
      })
    );
    expect(sod.isSodViolation).toBe(true);
    expect(sod.title).toBe("Separation of Duties restriction");

    const perm = classifyModerationError(
      new ApiClientError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Missing permission",
      })
    );
    expect(perm.isSodViolation).toBe(false);
    expect(perm.title).toBe("Access denied");

    const unauth = classifyModerationError(
      new ApiClientError({
        statusCode: 401,
        code: "UNAUTHENTICATED",
        message: "Token expired",
      })
    );
    expect(unauth.statusCode).toBe(401);

    const validation = classifyModerationError(
      new ApiClientError({
        statusCode: 422,
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        errors: [{ field: "notes", message: "Notes too short" }],
      })
    );
    expect(validation.title).toBe("Validation error");
    expect(validation.message).toBe("Notes too short");
  });

  it("handles NGO 409 conflict and completes SUSPENDED decision flow", async () => {
    const user = userEvent.setup();
    let callCount = 0;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve(
            jsonResponse(
              { success: false, message: "NGO status changed concurrently" },
              409
            )
          );
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              verification: {
                ...sampleNgoVerification,
                verificationStatus: "SUSPENDED",
                verificationNotes: "Compliance audit required.",
              },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { verification: sampleNgoVerification },
        })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="ngo-101" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Suspend NGO/i }));
    await user.type(
      screen.getByLabelText(/Verification notes/i),
      "Compliance audit required."
    );
    await user.click(
      screen.getByRole("button", { name: /Confirm Suspension/i })
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("dialog")).getByText(
          "NGO status changed concurrently"
        )
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: /Confirm Suspension/i })
    );
    await waitFor(() => {
      expect(
        screen.getByText("NGO verification decision recorded as SUSPENDED.")
      ).toBeInTheDocument();
    });
  });
});

const sampleFulfillmentItem = {
  id: "676f1234567890abcdef3001",
  requirementId: "676f1234567890abcdef3101",
  ngoProfileId: "676f1234567890abcdef1101",
  fulfilledQuantity: 15,
  unit: "kits",
  fulfillmentDate: "2026-12-24T10:00:00.000Z",
  verificationStatus: "PENDING",
  evidenceUrls: ["https://storage.example.org/ev/ful-1.jpg", "javascript:alert(1)"],
  notes: "Delivered to school office.",
  requirement: {
    id: "676f1234567890abcdef3101",
    resourceName: "Hygiene Kits",
    category: "HYGIENE_KITS",
    urgency: "HIGH",
    requiredQuantity: 30,
    onHandQuantity: 5,
    fulfilledQuantity: 10,
    shortageQuantity: 15,
    status: "PARTIALLY_FULFILLED",
  },
  ngo: {
    id: "676f1234567890abcdef1101",
    organizationName: "Seva Care Trust",
    verificationStatus: "VERIFIED",
  },
};

const sampleExpenseItem = {
  id: "676f1234567890abcdef4001",
  campaignId: "676f1234567890abcdef2101",
  ngoProfileId: "676f1234567890abcdef1101",
  category: "SUPPLIES",
  amountMinor: 45000,
  currency: "INR",
  description: "Water filter cartridges",
  vendorName: "AquaPure Supplies",
  expenseDate: "2026-12-23T09:00:00.000Z",
  verificationStatus: "PENDING",
  status: "ACTIVE",
  receiptUrl: "https://leak.example.org/should-never-appear-from-list.pdf",
  submittedBy: "secret-submitter-id-never-render",
  campaign: {
    id: "676f1234567890abcdef2101",
    title: "Clean Water Drive",
    status: "ACTIVE",
  },
  ngo: {
    id: "676f1234567890abcdef1101",
    organizationName: "Seva Care Trust",
    verificationStatus: "VERIFIED",
  },
};

const sampleImpactReportItem = {
  id: "676f1234567890abcdef5001",
  campaignId: "676f1234567890abcdef2101",
  ngoProfileId: "676f1234567890abcdef1101",
  title: "Q4 Water Impact Summary",
  beneficiariesReached: 320,
  resourcesDistributed: [{ resourceName: "Filter Kits", quantity: 20, unit: "kits" }],
  outcomesAchieved: "Installed clean drinking water systems in 3 schools.",
  supportingEvidenceUrls: ["https://storage.example.org/ev/rep-1.pdf", "javascript:evil()"],
  reportingPeriodStart: "2026-10-01T00:00:00.000Z",
  reportingPeriodEnd: "2026-12-20T00:00:00.000Z",
  currency: "INR",
  fundsReceivedMinor: 200000,
  fundsSpentMinor: 150000,
  verificationStatus: "PENDING",
  campaign: {
    id: "676f1234567890abcdef2101",
    title: "Clean Water Drive",
    status: "ACTIVE",
  },
  ngo: {
    id: "676f1234567890abcdef1101",
    organizationName: "Seva Care Trust",
    verificationStatus: "VERIFIED",
  },
};

describe("Module 5D — FulfillmentReview", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders queue, filters by status, paginates, handles empty and error states", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url.includes("verificationStatus=VERIFIED")) {
        return Promise.resolve(paginatedResponse([], 0, 10));
      }
      if (url.includes("page=2")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [
                {
                  ...sampleFulfillmentItem,
                  id: "676f1234567890abcdef3002",
                  requirement: {
                    ...sampleFulfillmentItem.requirement,
                    resourceName: "Blanket Bundles",
                  },
                },
              ],
              pagination: {
                page: 2,
                limit: 10,
                total: 12,
                totalPages: 2,
                hasNextPage: false,
                hasPrevPage: true,
              },
            },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [sampleFulfillmentItem],
            pagination: {
              page: 1,
              limit: 10,
              total: 12,
              totalPages: 2,
              hasNextPage: true,
              hasPrevPage: false,
            },
          },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <FulfillmentReview />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hygiene Kits")).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /Evidence 1/i })).toHaveAttribute(
      "href",
      "https://storage.example.org/ev/ful-1.jpg"
    );
    expect(screen.getByText("Unsafe link blocked")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => {
      expect(screen.getByText("Blanket Bundles")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: "Verified" }));
    await waitFor(() => {
      expect(screen.getByText("No fulfillments found")).toBeInTheDocument();
    });
  });

  it("supports VERIFIED (blank optional notes omitted), DISPUTED (notes sent), REJECTED, double-submit lock, SoD and 409 errors", async () => {
    let resolvePost: ((res: Response) => void) | undefined;
    const postBodies: unknown[] = [];
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => {
          resolvePost = resolve;
        });
      }
      return Promise.resolve(paginatedResponse([sampleFulfillmentItem], 1, 10));
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <FulfillmentReview />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hygiene Kits")).toBeInTheDocument();
    });

    // VERIFIED with no optional notes + double click protection
    await user.click(screen.getByRole("button", { name: /^Verify$/i }));
    const confirmBtn = screen.getByRole("button", { name: /Confirm Verification/i });
    await user.click(confirmBtn);
    await user.click(confirmBtn);
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({ decision: "VERIFIED" });
    resolvePost?.(jsonResponse({ success: true, message: "ok", data: {} }));
    await waitFor(() => {
      expect(screen.getByText(/marked as VERIFIED/i)).toBeInTheDocument();
    });

    // DISPUTED with optional notes
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          jsonResponse({ success: false, code: "SOD_VIOLATION", message: "Self verify denied" }, 403)
        );
      }
      return Promise.resolve(paginatedResponse([sampleFulfillmentItem], 1, 10));
    });
    await user.click(screen.getByRole("button", { name: /^Dispute$/i }));
    await user.type(screen.getByLabelText(/Review notes/i), "Photo blurry");
    await user.click(screen.getByRole("button", { name: /Confirm Dispute/i }));
    await waitFor(() => {
      expect(screen.getByText("Self verify denied")).toBeInTheDocument();
    });
    expect(postBodies[1]).toEqual({ decision: "DISPUTED", notes: "Photo blurry" });
    await user.click(screen.getByRole("button", { name: /Cancel/i }));

    // REJECTED returns 409 conflict
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          jsonResponse({ success: false, message: "Fulfillment already finalized" }, 409)
        );
      }
      return Promise.resolve(paginatedResponse([sampleFulfillmentItem], 1, 10));
    });
    await user.click(screen.getByRole("button", { name: /^Reject$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));
    await waitFor(() => {
      expect(screen.getByText("Fulfillment already finalized")).toBeInTheDocument();
    });
    expect(postBodies[2]).toEqual({ decision: "REJECTED" });
  });
});

describe("Module 5D — ExpenseVerification", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("masks receiptUrl/submittedBy in list, does NOT preload receipt, and fetches receipt only on click", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url.includes("/receipt")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              expenseId: sampleExpenseItem.id,
              receiptUrl: "https://storage.example.org/receipts/exp-4001.pdf",
            },
          })
        );
      }
      return Promise.resolve(paginatedResponse([sampleExpenseItem], 1, 10));
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ExpenseVerification />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Clean Water Drive")).toBeInTheDocument();
    });

    // Sensitive fields from list payload are never rendered
    expect(
      screen.queryByText(/should-never-appear-from-list/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/secret-submitter-id-never-render/i)
    ).not.toBeInTheDocument();
    // Receipt endpoint was NOT preloaded
    expect(
      fetchMock.mock.calls.some((c) => String(c[0]).includes("/receipt"))
    ).toBe(false);

    // Explicit click triggers audited on-demand fetch
    await user.click(screen.getByRole("button", { name: /View receipt/i }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Open receipt/i })).toHaveAttribute(
        "href",
        "https://storage.example.org/receipts/exp-4001.pdf"
      );
    });
    expect(
      fetchMock.mock.calls.filter((c) => String(c[0]).includes("/receipt"))
    ).toHaveLength(1);
  });

  it("handles receipt errors (SoD 403), submits VERIFIED/REJECTED with strict { decision } body, prevents double submit, and handles 409", async () => {
    let resolvePost: ((res: Response) => void) | undefined;
    const postBodies: unknown[] = [];
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/receipt")) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: "SOD_VIOLATION",
              message: "Cannot access receipt for own expense",
            },
            403
          )
        );
      }
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => {
          resolvePost = resolve;
        });
      }
      return Promise.resolve(paginatedResponse([sampleExpenseItem], 1, 10));
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ExpenseVerification />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Clean Water Drive")).toBeInTheDocument();
    });

    // Receipt SoD error
    await user.click(screen.getByRole("button", { name: /View receipt/i }));
    await waitFor(() => {
      expect(
        screen.getByText("Cannot access receipt for own expense")
      ).toBeInTheDocument();
    });

    // Verify modal has NO notes textarea and sends strictly { decision }
    await user.click(screen.getByRole("button", { name: /^Verify$/i }));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    const confirmBtn = screen.getByRole("button", { name: /Confirm Verification/i });
    await user.click(confirmBtn);
    await user.click(confirmBtn);
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({ decision: "VERIFIED" });

    resolvePost?.(jsonResponse({ success: true, message: "ok", data: { expense: {} } }));
    await waitFor(() => {
      expect(screen.getByText(/marked as VERIFIED/i)).toBeInTheDocument();
    });

    // REJECTED returns 409 conflict
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          jsonResponse({ success: false, message: "Only PENDING active expenses may be verified" }, 409)
        );
      }
      return Promise.resolve(paginatedResponse([sampleExpenseItem], 1, 10));
    });
    await user.click(screen.getByRole("button", { name: /^Reject$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));
    await waitFor(() => {
      expect(
        screen.getByText("Only PENDING active expenses may be verified")
      ).toBeInTheDocument();
    });
    expect(postBodies[1]).toEqual({ decision: "REJECTED" });
  });
});

describe("Module 5D — ImpactReportReview", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("omits DRAFT tab, filters status, blocks unsafe evidence, submits strict { decision } bodies, locks double submit, and handles SoD/409", async () => {
    let resolvePost: ((res: Response) => void) | undefined;
    const postBodies: unknown[] = [];
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => {
          resolvePost = resolve;
        });
      }
      if (url.includes("verificationStatus=VERIFIED")) {
        return Promise.resolve(paginatedResponse([], 0, 10));
      }
      return Promise.resolve(paginatedResponse([sampleImpactReportItem], 1, 10));
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ImpactReportReview />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Q4 Water Impact Summary")).toBeInTheDocument();
    });

    // No DRAFT filter tab exposed
    expect(screen.queryByRole("tab", { name: /Draft/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Evidence 1/i })).toHaveAttribute(
      "href",
      "https://storage.example.org/ev/rep-1.pdf"
    );
    expect(screen.getByText("Unsafe link blocked")).toBeInTheDocument();

    // Verify modal has NO notes input and sends strictly { decision }
    await user.click(screen.getByRole("button", { name: /^Verify$/i }));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    const confirmBtn = screen.getByRole("button", { name: /Confirm Verification/i });
    await user.click(confirmBtn);
    await user.click(confirmBtn);
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({ decision: "VERIFIED" });

    resolvePost?.(jsonResponse({ success: true, message: "ok", data: { report: {} } }));
    await waitFor(() => {
      expect(screen.getByText(/marked as VERIFIED/i)).toBeInTheDocument();
    });

    // Reject hits 409 conflict (preserve Verified empty-state handling)
    fetchMock.mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        postBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          jsonResponse({ success: false, message: "Only PENDING impact reports may be verified" }, 409)
        );
      }
      if (url.includes("verificationStatus=VERIFIED")) {
        return Promise.resolve(paginatedResponse([], 0, 10));
      }
      return Promise.resolve(paginatedResponse([sampleImpactReportItem], 1, 10));
    });
    await user.click(screen.getByRole("button", { name: /^Reject$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));
    await waitFor(() => {
      expect(
        screen.getByText("Only PENDING impact reports may be verified")
      ).toBeInTheDocument();
    });
    expect(postBodies[1]).toEqual({ decision: "REJECTED" });
    await user.click(screen.getByRole("button", { name: /Cancel/i }));

    // Filter to Verified shows empty state
    await user.click(screen.getByRole("tab", { name: "Verified" }));
    await waitFor(() => {
      expect(screen.getByText("No submitted impact reports found")).toBeInTheDocument();
    });
  });

  it("handles 403 SOD_VIOLATION on verify without retrying or showing success", async () => {
    let postCount = 0;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postCount += 1;
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: "SOD_VIOLATION",
              message: "You cannot verify an impact report you created.",
            },
            403
          )
        );
      }
      return Promise.resolve(paginatedResponse([sampleImpactReportItem], 1, 10));
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <ImpactReportReview />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Q4 Water Impact Summary")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^Verify$/i }));
    const dialog = screen.getByRole("dialog", { name: /Verify impact report/i });
    await user.click(
      within(dialog).getByRole("button", { name: /Confirm Verification/i })
    );

    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "You cannot verify an impact report you created."
      );
    });
    expect(postCount).toBe(1);
    expect(screen.queryByText(/marked as VERIFIED/i)).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

const richAuditLogs = [
  {
    id: "audit-5e-1",
    actorUserId: "676f1234567890abcdef0001",
    actorRole: "MODERATOR",
    action: "USER_ACCOUNT_STATUS_UPDATED",
    entityType: "User",
    entityId: "676f1234567890abcdef8888",
    timestamp: "2026-12-28T11:00:00.000Z",
    ipAddress: "203.0.113.42",
    metadata: {
      previousStatus: "ACTIVE",
      newStatus: "SUSPENDED",
      reason: "Policy violation reported by victim@example.org",
      secretToken: "must-never-appear-token",
      passwordHash: "must-never-appear-hash",
    },
  },
  {
    id: "audit-5e-2",
    actorUserId: "676f1234567890abcdef0002",
    actorRole: "PLATFORM_ADMIN",
    action: "NGO_VERIFICATION_VERIFIED",
    entityType: "NGOProfile",
    entityId: "676f1234567890abcdef9999",
    timestamp: "2026-12-28T11:15:00.000Z",
    ipAddress: "198.51.100.10",
    metadata: {
      previousStatus: "PENDING",
      newStatus: "VERIFIED",
      receiptUrl: "https://leak.example.org/never.pdf",
      email: "hidden@example.org",
    },
  },
];

const sampleUsers = [
  {
    id: "user-moderator",
    fullName: "Ananya Rao",
    email: "moderator@socialsync.org",
    role: "MODERATOR" as const,
    accountStatus: "ACTIVE" as const,
    emailVerified: true,
    isDeleted: false,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "user-peer-mod",
    fullName: "Karan Verma",
    email: "karan@socialsync.org",
    role: "MODERATOR" as const,
    accountStatus: "ACTIVE" as const,
    emailVerified: true,
    isDeleted: false,
    createdAt: "2026-12-02T10:00:00.000Z",
  },
  {
    id: "user-admin",
    fullName: "Meera Nair",
    email: "admin@socialsync.org",
    role: "PLATFORM_ADMIN" as const,
    accountStatus: "ACTIVE" as const,
    emailVerified: true,
    isDeleted: false,
    createdAt: "2026-12-03T10:00:00.000Z",
  },
  {
    id: "user-donor-1",
    fullName: "Priya Sharma",
    email: "priya@example.org",
    role: "DONOR" as const,
    accountStatus: "ACTIVE" as const,
    emailVerified: true,
    isDeleted: false,
    createdAt: "2026-12-04T10:00:00.000Z",
  },
];

describe("Module 5E — AuditLogExplorer", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("lists read-only platform audit logs, humanizes actions, hides ipAddress/sensitive metadata, and filters/sorts/paginates", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url.includes("page=2")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [richAuditLogs[1]],
              pagination: {
                page: 2,
                limit: 20,
                total: 25,
                totalPages: 2,
                hasNextPage: false,
                hasPrevPage: true,
              },
            },
          })
        );
      }
      if (url.includes("entityType=User")) {
        return Promise.resolve(paginatedResponse([], 0, 20));
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: richAuditLogs,
            pagination: {
              page: 1,
              limit: 20,
              total: 25,
              totalPages: 2,
              hasNextPage: true,
              hasPrevPage: false,
            },
          },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <AuditLogExplorer />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("User Account Status Updated")).toBeInTheDocument();
    });
    expect(screen.getByText("Ngo Verification Verified")).toBeInTheDocument();
    expect(screen.getByText(/Read-only Platform Audit Logs/i)).toBeInTheDocument();
    expect(screen.getByText(/Previous Status: ACTIVE/i)).toBeInTheDocument();
    expect(screen.getByText(/Reason: Recorded/i)).toBeInTheDocument();
    expect(screen.queryByText(/Policy violation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/victim@example\.org/i)).not.toBeInTheDocument();

    // Sensitive data & IP addresses are NEVER rendered
    expect(screen.queryByText(/203\.0\.113\.42/)).not.toBeInTheDocument();
    expect(screen.queryByText(/198\.51\.100\.10/)).not.toBeInTheDocument();
    expect(screen.queryByText(/must-never-appear-token/)).not.toBeInTheDocument();
    expect(screen.queryByText(/must-never-appear-hash/)).not.toBeInTheDocument();
    expect(screen.queryByText(/leak\.example\.org/)).not.toBeInTheDocument();
    expect(screen.queryByText(/hidden@example\.org/)).not.toBeInTheDocument();

    // Read-only: no edit/delete action buttons
    expect(screen.queryByRole("button", { name: /delete|edit/i })).not.toBeInTheDocument();

    // Sort toggle
    await user.click(screen.getByRole("button", { name: /Newest first/i }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((c) => String(c[0]).includes("sortOrder=asc"))
      ).toBe(true);
    });

    // Pagination
    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("page=2"))).toBe(true);
    });

    // Invalid ObjectId validation prevents request
    await user.type(screen.getByLabelText(/NGO Profile ID/i), "bad-id");
    await user.click(screen.getByRole("button", { name: /Apply filters/i }));
    expect(
      screen.getByText("NGO Profile ID must be a valid 24-character hex ObjectId.")
    ).toBeInTheDocument();

    // Clear + valid action/entity filter shows empty state
    await user.click(screen.getByRole("button", { name: /Clear filters/i }));
    await user.type(screen.getByLabelText(/Action/i), "USER_ACCOUNT_STATUS_UPDATED");
    await user.type(screen.getByLabelText(/Entity Type/i), "User");
    await user.click(screen.getByRole("button", { name: /Apply filters/i }));
    await waitFor(() => {
      expect(screen.getByText("No platform audit logs found")).toBeInTheDocument();
    });
  });

  it("displays API error state gracefully when audit log endpoint fails", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ success: false, message: "Forbidden audit read" }, 403)
    );

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <AuditLogExplorer />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Forbidden audit read")).toBeInTheDocument();
    });
  });

  it("recovers from an initial fetch failure when Try again is clicked", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ success: false, message: "Temporary outage" }, 503)
      )
      .mockResolvedValueOnce(paginatedResponse([richAuditLogs[0]], 1, 20));
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <AuditLogExplorer />
      </AuthContext.Provider>
    );

    const expectedError =
      "The server encountered an unexpected error. Please try again shortly.";
    await waitFor(() => {
      expect(screen.getByText(expectedError)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(
        screen.getByText("User Account Status Updated")
      ).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(expectedError)).not.toBeInTheDocument();
  });
});

describe("Module 5E — UserManagement", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("enforces MODERATOR action visibility (no role assignment, no self/peer/admin status actions)", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      paginatedResponse(sampleUsers, sampleUsers.length, 20)
    );

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    // MODERATOR never sees Assign role buttons
    expect(
      screen.queryByRole("button", { name: /Assign role/i })
    ).not.toBeInTheDocument();

    // Only the single DONOR row gets Manage status; self/peer mod/admin are hidden
    expect(screen.getAllByRole("button", { name: /Manage status/i })).toHaveLength(1);
    const selfRow = screen.getByText("Ananya Rao").closest("tr");
    const peerRow = screen.getByText("Karan Verma").closest("tr");
    const adminRow = screen.getByText("Meera Nair").closest("tr");
    expect(selfRow).not.toBeNull();
    expect(peerRow).not.toBeNull();
    expect(adminRow).not.toBeNull();
    expect(within(selfRow as HTMLElement).getByText("Self")).toBeInTheDocument();
    expect(within(peerRow as HTMLElement).getByText("Restricted")).toBeInTheDocument();
    expect(within(adminRow as HTMLElement).getByText("Restricted")).toBeInTheDocument();
  });

  it("prevents PLATFORM_ADMIN self-role and self-status modification while allowing actions on other users", async () => {
    const selfAdmin = {
      id: "user-platform_admin",
      fullName: "Meera Admin",
      email: "platform_admin@socialsync.org",
      role: "PLATFORM_ADMIN" as const,
      accountStatus: "ACTIVE" as const,
      emailVerified: true,
      isDeleted: false,
      createdAt: "2026-12-01T10:00:00.000Z",
    };

    global.fetch = vi.fn().mockResolvedValue(
      paginatedResponse([selfAdmin, sampleUsers[1], sampleUsers[3]], 3, 20)
    );

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Meera Admin")).toBeInTheDocument();
    });

    const selfRow = screen.getByText("Meera Admin").closest("tr");
    const peerModRow = screen.getByText("Karan Verma").closest("tr");
    const donorRow = screen.getByText("Priya Sharma").closest("tr");

    expect(selfRow).not.toBeNull();
    expect(peerModRow).not.toBeNull();
    expect(donorRow).not.toBeNull();

    // Self row hides both Manage status and Assign role
    expect(within(selfRow as HTMLElement).getByText("You")).toBeInTheDocument();
    expect(within(selfRow as HTMLElement).getByText("Self")).toBeInTheDocument();
    expect(
      within(selfRow as HTMLElement).queryByRole("button", { name: /Manage status/i })
    ).not.toBeInTheDocument();
    expect(
      within(selfRow as HTMLElement).queryByRole("button", { name: /Assign role/i })
    ).not.toBeInTheDocument();

    // Other users (including MODERATOR and DONOR) expose both actions
    expect(
      within(peerModRow as HTMLElement).getByRole("button", { name: /Manage status/i })
    ).toBeInTheDocument();
    expect(
      within(peerModRow as HTMLElement).getByRole("button", { name: /Assign role/i })
    ).toBeInTheDocument();
    expect(
      within(donorRow as HTMLElement).getByRole("button", { name: /Manage status/i })
    ).toBeInTheDocument();
    expect(
      within(donorRow as HTMLElement).getByRole("button", { name: /Assign role/i })
    ).toBeInTheDocument();
  });

  it("supports filtering, status update with reason validation, double-submit lock, and queue refresh", async () => {
    let resolvePatch: ((res: Response) => void) | undefined;
    const patchBodies: unknown[] = [];
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PATCH") {
        patchBodies.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => {
          resolvePatch = resolve;
        });
      }
      if (url.includes("accountStatus=SUSPENDED")) {
        return Promise.resolve(paginatedResponse([], 0, 20));
      }
      return Promise.resolve(paginatedResponse([sampleUsers[3]], 1, 20));
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Manage status/i }));
    // Short reason (< 3 chars) blocked
    await user.type(screen.getByLabelText(/Reason \(optional\)/i), "no");
    await user.click(screen.getByRole("button", { name: /Confirm status update/i }));
    expect(
      screen.getByText("Reason must be at least 3 characters when provided.")
    ).toBeInTheDocument();

    // Valid reason + double click protection
    await user.clear(screen.getByLabelText(/Reason \(optional\)/i));
    await user.type(screen.getByLabelText(/Reason \(optional\)/i), "Policy violation");
    const submitBtn = screen.getByRole("button", { name: /Confirm status update/i });
    await user.click(submitBtn);
    await user.click(submitBtn);
    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toEqual({
      accountStatus: "SUSPENDED",
      reason: "Policy violation",
    });

    resolvePatch?.(
      jsonResponse({
        success: true,
        message: "ok",
        data: { user: { ...sampleUsers[3], accountStatus: "SUSPENDED" } },
      })
    );
    await waitFor(() => {
      expect(
        screen.getByText(/Account status for Priya Sharma updated to SUSPENDED/i)
      ).toBeInTheDocument();
    });

    // Status filter shows empty state
    await user.selectOptions(screen.getByLabelText(/Account Status/i), "SUSPENDED");
    await waitFor(() => {
      expect(screen.getByText("No users found")).toBeInTheDocument();
    });
  });

  it("allows PLATFORM_ADMIN role assignment with session-revocation warning and handles 403/409 errors", async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: "PRIVILEGE_ESCALATION_DENIED",
              message: "Requested platform role assignment is not permitted",
            },
            403
          )
        );
      }
      return Promise.resolve(paginatedResponse([sampleUsers[3]], 1, 20));
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Assign role/i }));
    expect(screen.getByText(/Session revocation warning/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Target platform role/i), "MODERATOR");
    await user.click(screen.getByRole("button", { name: /Confirm role assignment/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Requested platform role assignment is not permitted")
      ).toBeInTheDocument();
    });

    // Retry succeeds with 200
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: { user: { ...sampleUsers[3], role: "MODERATOR" } },
        })
      )
    );
    await user.click(screen.getByRole("button", { name: /Confirm role assignment/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Platform role for Priya Sharma updated to Moderator/i)
      ).toBeInTheDocument();
    });
  });

  it("displays API error state when user directory request fails", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ success: false, message: "Server offline" }, 503)
    );

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "The server encountered an unexpected error. Please try again shortly."
        )
      ).toBeInTheDocument();
    });
  });

  it("handles 409 Conflict on status update without retrying, closing modal, or showing false success", async () => {
    let patchCount = 0;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        patchCount += 1;
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: "CONFLICT",
              message: "Account status was updated by another administrator.",
            },
            409
          )
        );
      }
      return Promise.resolve(paginatedResponse([sampleUsers[3]], 1, 20));
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Manage status/i }));
    const dialog = screen.getByRole("dialog", { name: /Update account status/i });
    await user.click(
      within(dialog).getByRole("button", { name: /Confirm status update/i })
    );

    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "Account status was updated by another administrator."
      );
    });
    expect(patchCount).toBe(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByText(/updated to SUSPENDED/i)).not.toBeInTheDocument();
  });

  it("omits reason from status and role update payloads when blank or whitespace-only", async () => {
    const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    global.fetch = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        patchCalls.push({
          url: String(input),
          body: JSON.parse(String(init.body)) as Record<string, unknown>,
        });
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { user: sampleUsers[3] },
          })
        );
      }
      return Promise.resolve(paginatedResponse([sampleUsers[3]], 1, 20));
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    // Status update with whitespace-only reason omits `reason` completely
    await user.click(screen.getByRole("button", { name: /Manage status/i }));
    const statusDialog = screen.getByRole("dialog", {
      name: /Update account status/i,
    });
    await user.type(within(statusDialog).getByLabelText(/Reason \(optional\)/i), "   ");
    await user.click(
      within(statusDialog).getByRole("button", { name: /Confirm status update/i })
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Wait for post-submit table refresh so row action buttons return
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Assign role/i })).toBeInTheDocument();
    });

    // Role update with blank reason omits `reason` completely
    await user.click(screen.getByRole("button", { name: /Assign role/i }));
    const roleDialog = screen.getByRole("dialog", {
      name: /Assign platform role/i,
    });
    await user.selectOptions(
      within(roleDialog).getByLabelText(/Target platform role/i),
      "MODERATOR"
    );
    await user.click(
      within(roleDialog).getByRole("button", { name: /Confirm role assignment/i })
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(patchCalls).toHaveLength(2);
    expect(patchCalls[0].url).toContain("/admin/users/user-donor-1/status");
    expect(patchCalls[0].body).toEqual({ accountStatus: "SUSPENDED" });
    expect("reason" in patchCalls[0].body).toBe(false);

    expect(patchCalls[1].url).toContain("/admin/users/user-donor-1/role");
    expect(patchCalls[1].body).toEqual({ role: "MODERATOR" });
    expect("reason" in patchCalls[1].body).toBe(false);
  });
});

describe("Module 5F-C3 — UserManagement modal accessibility", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function resolveDescriptionText(dialog: HTMLElement): string {
    const raw = dialog.getAttribute("aria-describedby") ?? "";
    const ids = raw.split(/\s+/).filter(Boolean);
    return ids
      .map((id) => {
        const el = document.getElementById(id);
        expect(el).not.toBeNull();
        return el?.textContent ?? "";
      })
      .join(" ");
  }

  it("manages status modal focus, Tab/Shift+Tab trap, Escape guard, dialog description, and textarea error ARIA", async () => {
    let resolvePatch: ((res: Response) => void) | undefined;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return new Promise<Response>((resolve) => {
          resolvePatch = resolve;
        });
      }
      return Promise.resolve(paginatedResponse([sampleUsers[3]], 1, 20));
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    const trigger = screen.getByRole("button", { name: /Manage status/i });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: /Update account status/i });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    // Initial focus moves to target status select
    const statusSelect = within(dialog).getByLabelText(/Target account status/i);
    expect(statusSelect).toHaveFocus();

    // Dynamic aria-describedby includes subtitle + session-revocation warning for SUSPENDED
    const suspendedDesc = resolveDescriptionText(dialog);
    expect(suspendedDesc).toContain("Priya Sharma");
    expect(suspendedDesc).toContain("immediately revokes all active sessions");

    // Switching to ACTIVE drops the warning ID so aria-describedby has no dangling reference
    await user.selectOptions(statusSelect, "ACTIVE");
    const activeDesc = resolveDescriptionText(dialog);
    expect(activeDesc).toContain("Priya Sharma");
    expect(activeDesc).not.toContain("immediately revokes all active sessions");
    await user.selectOptions(statusSelect, "SUSPENDED");

    // Textarea error ARIA: invalid short reason links aria-describedby to alert element
    const reasonInput = within(dialog).getByLabelText(/Reason \(optional\)/i);
    expect(reasonInput).toHaveAttribute("aria-invalid", "false");
    expect(reasonInput).not.toHaveAttribute("aria-describedby");

    await user.type(reasonInput, "no");
    const confirmBtn = within(dialog).getByRole("button", {
      name: /Confirm status update/i,
    });
    await user.click(confirmBtn);

    expect(reasonInput).toHaveAttribute("aria-invalid", "true");
    const errId = reasonInput.getAttribute("aria-describedby");
    expect(errId).toBeTruthy();
    const errEl = document.getElementById(String(errId));
    expect(errEl).toHaveAttribute("role", "alert");
    expect(errEl).toHaveTextContent(
      "Reason must be at least 3 characters when provided."
    );

    // Tab / Shift+Tab focus trap inside status modal
    const closeBtn = within(dialog).getByRole("button", { name: /Close modal/i });
    confirmBtn.focus();
    await user.tab();
    expect(closeBtn).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirmBtn).toHaveFocus();

    // Escape closes modal and restores focus to trigger
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Cancel and Close button also restore focus to trigger
    await user.click(trigger);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /Cancel/i })
    );
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /Close modal/i,
      })
    );
    expect(trigger).toHaveFocus();

    // Escape is blocked while submitting and aria-busy is set
    await user.click(trigger);
    const activeDialog = screen.getByRole("dialog");
    await user.click(
      within(activeDialog).getByRole("button", { name: /Confirm status update/i })
    );
    expect(activeDialog).toHaveAttribute("aria-busy", "true");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    resolvePatch?.(
      jsonResponse({
        success: true,
        message: "ok",
        data: { user: { ...sampleUsers[3], accountStatus: "SUSPENDED" } },
      })
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(
        screen.getByText(/Account status for Priya Sharma updated to SUSPENDED/i)
      ).toBeInTheDocument();
    });
  });

  it("manages role modal focus, Tab/Shift+Tab trap, Escape/backdrop restoration, dialog description, and textarea error ARIA", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      paginatedResponse([sampleUsers[3]], 1, 20)
    );
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("PLATFORM_ADMIN")}>
        <UserManagement />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Sharma")).toBeInTheDocument();
    });

    const trigger = screen.getByRole("button", { name: /Assign role/i });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: /Assign platform role/i });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    // Initial focus moves to target platform role select
    const roleSelect = within(dialog).getByLabelText(/Target platform role/i);
    expect(roleSelect).toHaveFocus();

    // aria-describedby includes subtitle + session-revocation warning
    const descText = resolveDescriptionText(dialog);
    expect(descText).toContain("Priya Sharma");
    expect(descText).toContain("Session revocation warning");

    // Textarea error ARIA: invalid short reason links aria-describedby to alert element
    const reasonInput = within(dialog).getByLabelText(/Reason \(optional\)/i);
    expect(reasonInput).toHaveAttribute("aria-invalid", "false");
    expect(reasonInput).not.toHaveAttribute("aria-describedby");

    await user.type(reasonInput, "x");
    const confirmBtn = within(dialog).getByRole("button", {
      name: /Confirm role assignment/i,
    });
    await user.click(confirmBtn);

    expect(reasonInput).toHaveAttribute("aria-invalid", "true");
    const errId = reasonInput.getAttribute("aria-describedby");
    expect(errId).toBeTruthy();
    const errEl = document.getElementById(String(errId));
    expect(errEl).toHaveAttribute("role", "alert");
    expect(errEl).toHaveTextContent(
      "Reason must be at least 3 characters when provided."
    );

    // Tab / Shift+Tab focus trap inside role modal
    const closeBtn = within(dialog).getByRole("button", { name: /Close modal/i });
    confirmBtn.focus();
    await user.tab();
    expect(closeBtn).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirmBtn).toHaveFocus();

    // Escape closes modal and restores focus to trigger
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Backdrop click closes modal and restores focus to trigger
    await user.click(trigger);
    const backdrop = screen
      .getByRole("dialog")
      .querySelector('[aria-hidden="true"]');
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as HTMLElement);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

describe("Module 5F-B — 409 conflict auto-refresh", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("refreshes NGO details on 409 without retrying POST, preserves conflict message, and updates buttons to latest status", async () => {
    let getCalls = 0;
    let postCalls = 0;
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postCalls += 1;
        return Promise.resolve(
          jsonResponse(
            { success: false, message: "NGO status changed by another moderator" },
            409
          )
        );
      }
      getCalls += 1;
      const status = getCalls === 1 ? "PENDING" : "SUSPENDED";
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            verification: {
              ...sampleNgoVerification,
              verificationStatus: status,
            },
          },
        })
      );
    });
    global.fetch = fetchMock;
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="ngo-101" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Suspend NGO/i }));
    await user.type(
      screen.getByLabelText(/Verification notes/i),
      "Audit review required."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Suspension/i }));

    await waitFor(() => {
      expect(getCalls).toBe(2);
    });

    // Never retried the failed POST mutation
    expect(postCalls).toBe(1);
    // Modal stayed open and conflict message remains visible (modal + banner)
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("NGO status changed by another moderator")
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("NGO status changed by another moderator").length
    ).toBeGreaterThanOrEqual(2);

    // Closing modal reveals updated status & disabled matching button while others stay enabled
    await user.click(within(dialog).getByRole("button", { name: /Cancel/i }));
    expect(
      screen.getByRole("button", { name: /Suspended \(current\)/i })
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: /Verify NGO/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Reject NGO/i })).toBeEnabled();
    // Conflict banner persists after modal close
    expect(
      screen.getByText("NGO status changed by another moderator")
    ).toBeInTheDocument();
  });

  it("preserves original NGO conflict message when auto-refresh fails", async () => {
    let getCalls = 0;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            { success: false, message: "NGO conflict from concurrent edit" },
            409
          )
        );
      }
      getCalls += 1;
      if (getCalls === 1) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { verification: sampleNgoVerification },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({ success: false, message: "Temporary outage" }, 503)
      );
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <NgoVerificationDetails ngoId="ngo-101" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("Hope Relief Trust")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Verify NGO/i }));
    await user.type(
      screen.getByLabelText(/Verification notes/i),
      "Checking concurrent failure."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Verification/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Could not refresh the latest NGO status/i)
      ).toBeInTheDocument();
    });
    // Original conflict message is NOT hidden by refresh error
    expect(
      screen.getAllByText("NGO conflict from concurrent edit").length
    ).toBeGreaterThanOrEqual(2);
  });

  it("refreshes campaign details on 409 without retrying POST, preserves conflict message, and disables actions for non-pending status", async () => {
    let getCalls = 0;
    let postCalls = 0;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        postCalls += 1;
        return Promise.resolve(
          jsonResponse(
            { success: false, message: "Campaign already moderated" },
            409
          )
        );
      }
      getCalls += 1;
      const status = getCalls === 1 ? "PENDING_APPROVAL" : "APPROVED";
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            campaign: { ...sampleCampaignItem, status },
          },
        })
      );
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="camp-202" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("School Drinking Water Project")
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Reject Campaign/i }));
    await user.type(
      screen.getByLabelText(/Moderation notes/i),
      "Needs revised breakdown."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Rejection/i }));

    await waitFor(() => {
      expect(getCalls).toBe(2);
    });

    expect(postCalls).toBe(1);
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Campaign already moderated")
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /Cancel/i }));
    expect(
      screen.getByRole("button", { name: /Approve Campaign/i })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Reject Campaign/i })
    ).toBeDisabled();
    expect(screen.getByText("Campaign already moderated")).toBeInTheDocument();
  });

  it("preserves original campaign conflict message when auto-refresh fails", async () => {
    let getCalls = 0;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            { success: false, message: "Campaign state conflict detected" },
            409
          )
        );
      }
      getCalls += 1;
      if (getCalls === 1) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: { campaign: sampleCampaignItem },
          })
        );
      }
      return Promise.resolve(
        jsonResponse({ success: false, message: "Network drop" }, 503)
      );
    });
    const user = userEvent.setup();

    render(
      <AuthContext.Provider value={makeAuth("MODERATOR")}>
        <CampaignReviewDetails campaignId="camp-202" />
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("School Drinking Water Project")
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Approve Campaign/i }));
    await user.type(
      screen.getByLabelText(/Moderation notes/i),
      "Testing refresh failure."
    );
    await user.click(screen.getByRole("button", { name: /Confirm Approval/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Could not refresh the latest campaign status/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.getAllByText("Campaign state conflict detected").length
    ).toBeGreaterThanOrEqual(2);
  });
});
