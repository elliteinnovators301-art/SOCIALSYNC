import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "@/providers/AuthProvider";
import type {
  AuthContextValue,
  SafeUserDto,
  UserRole,
} from "@/features/auth/types/auth.types";
import {
  isSafeNotificationDto,
  notificationApi,
  resolveNotificationDestination,
} from "@/features/notifications/services/notification.api";
import {
  formatRelativeTimestamp,
  formatUnreadBadgeDisplay,
  formatUnreadBadgeLabel,
  mapNotificationErrorMessage,
} from "@/features/notifications/utils/notification-format";
import { NotificationProvider } from "@/features/notifications/context/NotificationProvider";
import { NotificationBellButton } from "@/features/notifications/components/NotificationBellButton";
import { NotificationCenter } from "@/features/notifications/components/NotificationCenter";
import type { SafeNotificationDto } from "@/features/notifications/types/notification.types";
import { ApiClientError } from "@/lib/api/api-client";

let mockPathname = "/donor";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeUser(id: string, role: UserRole = "DONOR"): SafeUserDto {
  return {
    id,
    fullName: `User ${id}`,
    email: `${id}@example.org`,
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
}

function makeAuth(user: SafeUserDto | null): AuthContextValue {
  return {
    user,
    isAuthenticated: Boolean(user),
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
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
  };
}

const VALID_ID = "507f1f77bcf86cd799439011";
const VALID_ID_2 = "507f1f77bcf86cd799439012";
const VALID_USER = "507f1f77bcf86cd799439099";

function makeNote(
  overrides: Partial<SafeNotificationDto> = {}
): SafeNotificationDto {
  return {
    id: VALID_ID,
    recipientUserId: VALID_USER,
    type: "DONATION",
    title: "Donation confirmed",
    message: "Your sandbox donation receipt is ready.",
    relatedEntityType: "Donation",
    relatedEntityId: VALID_ID_2,
    isRead: false,
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    ...overrides,
  };
}

describe("Module 6 Stage 2 — Notification API, validation & helpers", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockPathname = "/donor";
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("validates SafeNotificationDto and rejects invalid payloads", () => {
    expect(isSafeNotificationDto(makeNote())).toBe(true);
    expect(isSafeNotificationDto({ ...makeNote(), type: "UNKNOWN" })).toBe(false);
    expect(isSafeNotificationDto({ ...makeNote(), isRead: "false" })).toBe(false);
    expect(isSafeNotificationDto(null)).toBe(false);
  });

  it("resolves safe role-scoped destinations and blocks malformed IDs", () => {
    expect(
      resolveNotificationDestination(makeNote(), "DONOR")
    ).toEqual({
      href: `/donor/donations/${VALID_ID_2}`,
      label: "View donation",
    });

    expect(
      resolveNotificationDestination(
        makeNote({ relatedEntityId: "../../evil" }),
        "DONOR"
      )
    ).toEqual({
      href: "/donor/donations",
      label: "View donations",
    });

    expect(
      resolveNotificationDestination(
        makeNote({ type: "RESOURCE_REQUEST" }),
        "NGO_ADMIN"
      )
    ).toEqual({ href: "/ngo/resources", label: "Open resources" });

    expect(
      resolveNotificationDestination(
        makeNote({ type: "RESOURCE_REQUEST" }),
        "DONOR"
      )
    ).toBeNull();

    expect(
      resolveNotificationDestination(
        makeNote({ type: "SYSTEM" }),
        "MODERATOR"
      )
    ).toBeNull();
  });

  it("formats unread labels, badge caps, relative timestamps, and safe errors", () => {
    expect(formatUnreadBadgeLabel(4)).toBe("4 unread notifications");
    expect(formatUnreadBadgeLabel(0)).toBe("No unread notifications");
    expect(formatUnreadBadgeDisplay(120)).toBe("99+");
    expect(formatUnreadBadgeDisplay(4)).toBe("4");

    const now = new Date("2027-01-01T12:00:00.000Z").getTime();
    expect(formatRelativeTimestamp("2027-01-01T11:59:45.000Z", now)).toBe(
      "Just now"
    );
    expect(formatRelativeTimestamp("2027-01-01T11:55:00.000Z", now)).toBe(
      "5m ago"
    );
    expect(formatRelativeTimestamp("2027-01-01T10:00:00.000Z", now)).toBe(
      "2h ago"
    );

    const safeMsg = mapNotificationErrorMessage(
      new ApiClientError({
        message: "Internal Mongo Stack Trace secret-token-xyz",
        statusCode: 500,
        code: "INTERNAL_SERVER_ERROR",
      })
    );
    expect(safeMsg).not.toContain("Mongo");
    expect(safeMsg).not.toContain("secret-token-xyz");
  });

  it("sends filtered list requests and empty-body read mutations", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { unreadCount: 3 } })
        );
      }
      if (url.includes("/notifications/read-all")) {
        expect(init?.method).toBe("POST");
        expect(init?.body).toBeUndefined();
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { updatedCount: 3 } })
        );
      }
      if (url.includes(`/notifications/${VALID_ID}/read`)) {
        expect(init?.method).toBe("PATCH");
        expect(init?.body).toBeUndefined();
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              notification: makeNote({
                isRead: true,
                readAt: "2027-01-01T12:00:00.000Z",
              }),
            },
          })
        );
      }
      expect(url).toContain("isRead=false");
      expect(url).toContain("type=DONATION");
      expect(url).toContain("page=2");
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [makeNote()],
            pagination: {
              page: 2,
              limit: 10,
              total: 11,
              totalPages: 2,
              hasNextPage: false,
              hasPrevPage: true,
            },
          },
        })
      );
    });
    global.fetch = fetchMock;

    const listRes = await notificationApi.list({
      page: 2,
      limit: 10,
      isRead: false,
      type: "DONATION",
    });
    expect(listRes.data?.items).toHaveLength(1);

    const unreadRes = await notificationApi.getUnreadCount();
    expect(unreadRes.data?.unreadCount).toBe(3);

    const readRes = await notificationApi.markAsRead(VALID_ID);
    expect(readRes.data?.notification.isRead).toBe(true);

    const readAllRes = await notificationApi.markAllAsRead();
    expect(readAllRes.data?.updatedCount).toBe(3);
  });
});

describe("Module 6 Stage 2 — NotificationProvider, Bell & NotificationCenter UI", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockPathname = "/donor";
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("clears cached state on user switch and discards stale in-flight responses", async () => {
    let resolveUserAUnread!: (res: Response) => void;
    let callCount = 0;

    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/notifications/unread-count")) {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveUserAUnread = resolve;
          });
        }
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { unreadCount: 1 } })
        );
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    const userA = makeUser("user-a", "DONOR");
    const userB = makeUser("user-b", "DONOR");

    const { rerender } = render(
      <AuthContext.Provider value={makeAuth(userA)}>
        <NotificationProvider pollIntervalMs={0}>
          <NotificationBellButton />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    // Switch to User B BEFORE User A's response resolves
    rerender(
      <AuthContext.Provider value={makeAuth(userB)}>
        <NotificationProvider pollIntervalMs={0}>
          <NotificationBellButton />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText("1 unread notifications")).toBeInTheDocument();
    });

    // Now stale User A response resolves with 99 unread — MUST be ignored!
    resolveUserAUnread(
      jsonResponse({ success: true, message: "ok", data: { unreadCount: 99 } })
    );

    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByLabelText("1 unread notifications")).toBeInTheDocument();
    expect(
      screen.queryByLabelText("99 unread notifications")
    ).not.toBeInTheDocument();

    // Logging out resets badge to zero immediately
    rerender(
      <AuthContext.Provider value={makeAuth(null)}>
        <NotificationProvider pollIntervalMs={0}>
          <NotificationBellButton />
        </NotificationProvider>
      </AuthContext.Provider>
    );
    expect(screen.getByLabelText("No unread notifications")).toBeInTheDocument();
  });

  it("opens bell popover without auto-marking read, marks single item read, and closes on Escape restoring focus", async () => {
    const user = userEvent.setup();
    let patchCalls = 0;
    let unread = 1;

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { unreadCount: unread } })
        );
      }
      if (url.includes(`/notifications/${VALID_ID}/read`) && init?.method === "PATCH") {
        patchCalls += 1;
        unread = 0;
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              notification: makeNote({
                isRead: true,
                readAt: "2027-01-01T12:00:00.000Z",
              }),
            },
          })
        );
      }
      if (url.includes("/notifications?")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [makeNote()],
              pagination: {
                page: 1,
                limit: 5,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          })
        );
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    render(
      <AuthContext.Provider value={makeAuth(makeUser(VALID_USER, "DONOR"))}>
        <NotificationProvider pollIntervalMs={0}>
          <NotificationBellButton />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    const bell = await screen.findByLabelText("1 unread notifications");
    await user.click(bell);

    const dialog = await screen.findByRole("dialog", { name: "Notifications" });
    expect(within(dialog).getByText("Donation confirmed")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "View all notifications" })
    ).toHaveAttribute("href", "/notifications");
    // Must NOT auto-mark read on open
    expect(patchCalls).toBe(0);

    // Explicit click marks item read and syncs unread badge
    await user.click(within(dialog).getByRole("button", { name: "Mark as read" }));
    await waitFor(() => {
      expect(patchCalls).toBe(1);
      expect(screen.getByLabelText("No unread notifications")).toBeInTheDocument();
    });

    // Escape closes popover and restores focus to bell trigger
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it("supports NotificationCenter filters, mark-all-read, pagination, and safe error states", async () => {
    const user = userEvent.setup();
    const seenUrls: string[] = [];

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      seenUrls.push(String(url));
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { unreadCount: 2 } })
        );
      }
      if (url.includes("/notifications/read-all") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { updatedCount: 2 } })
        );
      }
      if (url.includes("type=SYSTEM")) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: [],
              pagination: {
                page: 1,
                limit: 20,
                total: 0,
                totalPages: 0,
                hasNextPage: false,
                hasPrevPage: false,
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
            items: [
              makeNote({ id: VALID_ID, title: "First alert", isRead: false }),
              makeNote({
                id: VALID_ID_2,
                type: "MODERATION",
                title: "Second alert",
                isRead: false,
                relatedEntityType: "ImpactReport",
              }),
            ],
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

    render(
      <AuthContext.Provider value={makeAuth(makeUser(VALID_USER, "DONOR"))}>
        <NotificationProvider pollIntervalMs={0}>
          <NotificationCenter />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    expect(await screen.findByText("First alert")).toBeInTheDocument();
    expect(screen.getByText("Second alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).toBeEnabled();

    // Filter by Unread tab
    await user.click(screen.getByRole("tab", { name: "Unread" }));
    await waitFor(() => {
      expect(seenUrls.some((u) => u.includes("isRead=false"))).toBe(true);
    });

    // Filter by type -> shows empty filtered state with clear action
    await user.selectOptions(
      screen.getByLabelText("Type"),
      "SYSTEM"
    );
    expect(
      await screen.findByText("No notifications match your filters")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("First alert")).toBeInTheDocument();

    // Mark all as read clears unread count
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => {
      expect(screen.queryByText("2 unread")).not.toBeInTheDocument();
    });
  });

  it("displays safe error state with retry when NotificationCenter list load fails", async () => {
    const user = userEvent.setup();
    let fail = true;

    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { unreadCount: 0 } })
        );
      }
      if (fail) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              message: "Internal DB error stack secret-xyz",
              code: "INTERNAL_SERVER_ERROR",
            },
            500
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [makeNote({ title: "Recovered alert" })],
            pagination: {
              page: 1,
              limit: 20,
              total: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          },
        })
      );
    });

    render(
      <AuthContext.Provider value={makeAuth(makeUser(VALID_USER, "DONOR"))}>
        <NotificationProvider pollIntervalMs={0}>
          <NotificationCenter />
        </NotificationProvider>
      </AuthContext.Provider>
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Unable to load notifications/i);
    expect(alert).not.toHaveTextContent("secret-xyz");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Recovered alert")).toBeInTheDocument();
  });
});
