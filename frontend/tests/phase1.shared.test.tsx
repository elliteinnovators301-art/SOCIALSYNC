import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Home, ShieldCheck } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { FilterTabs } from "@/components/common/FilterTabs";
import { RoleGuard } from "@/components/common/RoleGuard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { AuthContext } from "@/providers/AuthProvider";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";

const mockReplace = vi.fn();
let mockPathname = "/donor";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

function makeAuthValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: null,
    isAuthenticated: false,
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

function makeUser(role: SafeUserDto["role"]): SafeUserDto {
  return {
    id: "user-1",
    fullName: "Priya Sharma",
    email: "priya@example.org",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
  };
}

function renderWithAuth(ui: React.ReactElement, value: AuthContextValue) {
  return render(
    <AuthContext.Provider value={value}>{ui}</AuthContext.Provider>
  );
}

describe("Phase 1 shared frontend foundation", () => {
  afterEach(() => {
    mockReplace.mockReset();
    mockPathname = "/donor";
  });

  it("RoleGuard renders loading state while initializing", () => {
    renderWithAuth(
      <RoleGuard allowedRoles={["DONOR"]}>
        <div>Donor content</div>
      </RoleGuard>,
      makeAuthValue({ isInitialized: false })
    );
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("Donor content")).not.toBeInTheDocument();
  });

  it("RoleGuard redirects unauthenticated users via AuthGuard", async () => {
    renderWithAuth(
      <RoleGuard allowedRoles={["DONOR"]}>
        <div>Donor content</div>
      </RoleGuard>,
      makeAuthValue({ isInitialized: true, isAuthenticated: false })
    );
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/login?next=%2Fdonor");
    });
    expect(screen.queryByText("Donor content")).not.toBeInTheDocument();
  });

  it("RoleGuard blocks unauthorized roles and allows matching roles", () => {
    const { rerender } = renderWithAuth(
      <RoleGuard allowedRoles={["MODERATOR", "PLATFORM_ADMIN"]}>
        <div>Moderator workspace</div>
      </RoleGuard>,
      makeAuthValue({
        isAuthenticated: true,
        user: makeUser("DONOR"),
      })
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Access restricted");
    expect(screen.queryByText("Moderator workspace")).not.toBeInTheDocument();

    rerender(
      <AuthContext.Provider
        value={makeAuthValue({
          isAuthenticated: true,
          user: makeUser("MODERATOR"),
        })}
      >
        <RoleGuard allowedRoles={["MODERATOR", "PLATFORM_ADMIN"]}>
          <div>Moderator workspace</div>
        </RoleGuard>
      </AuthContext.Provider>
    );
    expect(screen.getByText("Moderator workspace")).toBeInTheDocument();

    rerender(
      <AuthContext.Provider
        value={makeAuthValue({
          isAuthenticated: true,
          user: makeUser("PLATFORM_ADMIN"),
        })}
      >
        <RoleGuard allowedRoles={["MODERATOR", "PLATFORM_ADMIN"]}>
          <div>Moderator workspace</div>
        </RoleGuard>
      </AuthContext.Provider>
    );
    expect(screen.getByText("Moderator workspace")).toBeInTheDocument();
  });

  it("StatusBadge formats canonical statuses with consistent labels", () => {
    render(
      <div>
        <StatusBadge status="PENDING_APPROVAL" />
        <StatusBadge status="VERIFIED" />
        <StatusBadge status="FAILED" />
        <StatusBadge status="SUCCEEDED" label="Completed (Sandbox)" />
      </div>
    );
    expect(screen.getByText("Pending Approval")).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Completed (Sandbox)")).toBeInTheDocument();
  });

  it("ConfirmDecisionModal validates required notes and prevents double submit", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ConfirmDecisionModal
        open
        title="Reject campaign"
        description="Please explain why this submission is rejected."
        actionLabel="Reject"
        tone="danger"
        requireNotes
        minNotesLength={5}
        onConfirm={onConfirm}
        onClose={onClose}
      />
    );

    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(screen.getByRole("alert")).toHaveTextContent("at least 5 characters");
    expect(onConfirm).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Decision notes/i), "  Missing documentation  ");
    await user.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledWith("Missing documentation");
    });
  });

  it("DataTable handles loading, empty, error, and populated states", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    type Row = { id: string; title: string };
    const columns: DataTableColumn<Row>[] = [
      { key: "title", header: "Title", render: (r) => r.title },
    ];

    const { rerender } = render(
      <DataTable
        columns={columns}
        data={[]}
        keyExtractor={(r) => r.id}
        loading
      />
    );
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");

    rerender(
      <DataTable
        columns={columns}
        data={[]}
        keyExtractor={(r) => r.id}
        emptyTitle="No queues pending"
      />
    );
    expect(screen.getByText("No queues pending")).toBeInTheDocument();

    rerender(
      <DataTable
        columns={columns}
        data={[]}
        keyExtractor={(r) => r.id}
        error="Server error"
        onRetry={onRetry}
      />
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <DataTable
        columns={columns}
        data={[{ id: "1", title: "Winter Blankets" }]}
        keyExtractor={(r) => r.id}
        renderActions={(r) => <button type="button">Inspect {r.id}</button>}
      />
    );
    expect(screen.getByText("Winter Blankets")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inspect 1" })).toBeInTheDocument();
  });

  it("FilterTabs manages active state and fires onChange", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FilterTabs
        value="PENDING"
        onChange={onChange}
        options={[
          { value: "PENDING", label: "Pending", count: 4 },
          { value: "VERIFIED", label: "Verified", count: 12 },
        ]}
      />
    );
    expect(screen.getByRole("tab", { name: /Pending/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await user.click(screen.getByRole("tab", { name: /Verified/i }));
    expect(onChange).toHaveBeenCalledWith("VERIFIED");
  });

  it("DashboardShell renders navigation, active state, badge, and mobile drawer toggle", async () => {
    const user = userEvent.setup();
    mockPathname = "/donor";
    renderWithAuth(
      <DashboardShell
        title="Donor Workspace"
        description="Overview of your contributions."
        roleLabel="Donor"
        navItems={[
          { label: "Dashboard", href: "/donor", icon: Home, exact: true },
          { label: "Notifications", href: "/notifications", icon: ShieldCheck, badge: 3 },
        ]}
      >
        <div>Body content</div>
      </DashboardShell>,
      makeAuthValue({
        isAuthenticated: true,
        user: makeUser("DONOR"),
      })
    );

    expect(screen.getByRole("heading", { name: "Donor Workspace" })).toBeInTheDocument();
    expect(screen.getByText("Overview of your contributions.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(screen.getByLabelText("3 unread")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.getByRole("dialog", { name: "Mobile dashboard navigation" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close navigation sidebar" }));
    expect(
      screen.queryByRole("dialog", { name: "Mobile dashboard navigation" })
    ).not.toBeInTheDocument();
  });

  it("DashboardShell mobile drawer handles aria-controls, initial focus, Tab/Shift+Tab trap, Escape, backdrop, close button, and pathname focus restoration", async () => {
    const user = userEvent.setup();
    mockPathname = "/donor";

    const shell = (
      <DashboardShell
        title="Donor Workspace"
        description="Overview of your contributions."
        roleLabel="Donor"
        navItems={[
          { label: "Dashboard", href: "/donor", icon: Home, exact: true },
          { label: "Notifications", href: "/notifications", icon: ShieldCheck, badge: 3 },
        ]}
      >
        <button type="button">Main Area Action</button>
      </DashboardShell>
    );

    const { rerender } = renderWithAuth(
      shell,
      makeAuthValue({ isAuthenticated: true, user: makeUser("DONOR") })
    );

    const trigger = screen.getByRole("button", { name: "Open navigation menu" });
    const controlsId = trigger.getAttribute("aria-controls");
    expect(controlsId).toBeTruthy();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    // Desktop/closed state must never steal focus on initial render
    expect(document.activeElement).toBe(document.body);

    // 1. Open -> aria-expanded=true, drawer id matches aria-controls, focus moves to close button
    await user.click(trigger);
    const drawer = screen.getByRole("dialog", { name: "Mobile dashboard navigation" });
    expect(drawer).toHaveAttribute("id", controlsId);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const closeBtn = within(drawer).getByRole("button", {
      name: "Close navigation sidebar",
    });
    expect(closeBtn).toHaveFocus();

    // 2. Tab trap forward (from last element wraps to first) & backward (Shift+Tab from first wraps to last)
    const signOutBtn = within(drawer).getByRole("button", { name: "Sign out" });
    const firstLink = within(drawer).getAllByRole("link")[0];
    signOutBtn.focus();
    await user.tab();
    expect(firstLink).toHaveFocus();

    await user.tab({ shift: true });
    expect(signOutBtn).toHaveFocus();

    // 3. Escape closes drawer and restores focus to trigger
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("dialog", { name: "Mobile dashboard navigation" })
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // 4. Close button closes drawer and restores focus to trigger
    await user.click(trigger);
    await user.click(
      screen.getByRole("button", { name: "Close navigation sidebar" })
    );
    expect(
      screen.queryByRole("dialog", { name: "Mobile dashboard navigation" })
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // 5. Backdrop click closes drawer and restores focus to trigger
    await user.click(trigger);
    const openDrawer = screen.getByRole("dialog", {
      name: "Mobile dashboard navigation",
    });
    const backdrop = openDrawer.querySelector("[aria-hidden='true']");
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as HTMLElement);
    expect(
      screen.queryByRole("dialog", { name: "Mobile dashboard navigation" })
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // 6. Route navigation (pathname change) closes drawer and restores focus to trigger
    await user.click(trigger);
    expect(
      screen.getByRole("dialog", { name: "Mobile dashboard navigation" })
    ).toBeInTheDocument();
    mockPathname = "/notifications";
    rerender(
      <AuthContext.Provider
        value={makeAuthValue({ isAuthenticated: true, user: makeUser("DONOR") })}
      >
        {shell}
      </AuthContext.Provider>
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Mobile dashboard navigation" })
      ).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it("ConfirmDecisionModal manages initial focus, Tab/Shift+Tab trap, Escape guard, aria-busy, and focus restoration", async () => {
    const user = userEvent.setup();

    function ModalHarness({
      showNotes = true,
      submitting = false,
      unmountOnSuccess = false,
    }: {
      showNotes?: boolean;
      submitting?: boolean;
      unmountOnSuccess?: boolean;
    }) {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Decision
          </button>
          <button type="button">Outside Button</button>
          {unmountOnSuccess ? (
            open ? (
              <ConfirmDecisionModal
                open={true}
                title="Verify record"
                description="Confirm action."
                actionLabel="Confirm"
                showNotes={showNotes}
                isSubmitting={submitting}
                onConfirm={async () => {
                  setOpen(false);
                }}
                onClose={() => setOpen(false)}
              />
            ) : null
          ) : (
            <ConfirmDecisionModal
              open={open}
              title="Verify record"
              description="Confirm action."
              actionLabel="Confirm"
              showNotes={showNotes}
              isSubmitting={submitting}
              onConfirm={async () => {
                setOpen(false);
              }}
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      );
    }

    // 1. showNotes={true}: initial focus goes to notes textarea; Tab/Shift+Tab trap; Escape closes & restores focus
    const { rerender } = render(<ModalHarness showNotes={true} />);
    const trigger = screen.getByRole("button", { name: "Open Decision" });
    await user.click(trigger);

    const textarea = screen.getByLabelText(/Decision notes/i);
    const closeBtn = screen.getByRole("button", { name: "Close modal" });
    const confirmBtn = screen.getByRole("button", { name: "Confirm" });
    expect(textarea).toHaveFocus();

    // Tab forward past Confirm wraps to Close modal (never escapes to Outside Button)
    confirmBtn.focus();
    await user.tab();
    expect(closeBtn).toHaveFocus();

    // Shift+Tab backward from Close modal wraps to Confirm
    await user.tab({ shift: true });
    expect(confirmBtn).toHaveFocus();

    // Escape closes modal and restores focus to trigger
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // 2. Successful submit restores focus even when modal is unmounted on success
    rerender(<ModalHarness showNotes={false} unmountOnSuccess={true} />);
    const triggerUnmount = screen.getByRole("button", { name: "Open Decision" });
    await user.click(triggerUnmount);
    // showNotes={false}: initial focus lands on first interactive element (Close modal)
    expect(screen.getByRole("button", { name: "Close modal" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(triggerUnmount).toHaveFocus();

    // 3. Submitting state sets aria-busy="true" and blocks Escape close
    const onCloseBlocked = vi.fn();
    rerender(
      <ConfirmDecisionModal
        open={true}
        title="Busy dialog"
        description="Submitting in progress."
        actionLabel="Confirm"
        isSubmitting={true}
        onConfirm={vi.fn()}
        onClose={onCloseBlocked}
      />
    );
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    await user.keyboard("{Escape}");
    expect(onCloseBlocked).not.toHaveBeenCalled();
  });
});
