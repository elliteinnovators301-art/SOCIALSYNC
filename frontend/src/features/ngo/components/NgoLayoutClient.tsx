"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Boxes,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  Gift,
  HandCoins,
  LayoutDashboard,
  Megaphone,
  PackageCheck,
  Receipt,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import {
  DashboardShell,
  type DashboardNavItem,
} from "@/components/layout/DashboardShell";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState } from "@/components/public/UiStates";
import { AuthGuard } from "@/features/auth/components/AuthGuard";
import { NotificationBellButton } from "@/features/notifications/components/NotificationBellButton";
import {
  NgoWorkspaceProvider,
  useNgoWorkspace,
} from "../context/NgoWorkspaceContext";

interface PageMeta {
  title: string;
  description: string;
}

function resolveNgoHeader(pathname: string | null): PageMeta {
  if (!pathname || pathname === "/ngo") {
    return {
      title: "NGO Admin Dashboard",
      description:
        "Oversee campaigns, donations, volunteer shifts, requirements, expenses, and impact reporting from one workspace.",
    };
  }
  if (pathname.startsWith("/ngo/profile")) {
    return {
      title: "NGO Profile & Verification",
      description:
        "Manage your organization profile and submit verification documents for platform moderation.",
    };
  }
  if (pathname === "/ngo/campaigns") {
    return {
      title: "Campaign Management",
      description:
        "Create, submit, publish, and track all fundraising campaigns for your NGO.",
    };
  }
  if (pathname === "/ngo/campaigns/new") {
    return {
      title: "Create Campaign",
      description:
        "Draft a new campaign with funding goals, timeline, and location details.",
    };
  }
  if (pathname.endsWith("/edit") && pathname.startsWith("/ngo/campaigns/")) {
    return {
      title: "Edit Campaign",
      description: "Update campaign details, funding goal, or schedule.",
    };
  }
  if (pathname.endsWith("/updates") && pathname.startsWith("/ngo/campaigns/")) {
    return {
      title: "Campaign Progress & Updates",
      description:
        "Publish milestone updates and transparent progress notes for donors and volunteers.",
    };
  }
  if (pathname.startsWith("/ngo/donations")) {
    return {
      title: "Donation Management",
      description:
        "Review incoming sandbox donations with automatic donor anonymity masking.",
    };
  }
  if (pathname.startsWith("/ngo/volunteers/opportunities")) {
    return {
      title: "Volunteer Opportunity Management",
      description:
        "Publish and manage volunteer roles linked to your NGO campaigns.",
    };
  }
  if (pathname.startsWith("/ngo/volunteers/shifts")) {
    return {
      title: "Shift Creation & Scheduling",
      description:
        "Create scheduled shifts and enforce capacity limits for each opportunity.",
    };
  }
  if (pathname.startsWith("/ngo/volunteers/registrations")) {
    return {
      title: "Volunteer Registrations & Attendance",
      description:
        "Approve or reject applicants and record verified attendance hours.",
    };
  }
  if (pathname === "/ngo/requirements") {
    return {
      title: "Requirements Management",
      description:
        "Track resource shortages, on-hand inventory, and fulfillment progress.",
    };
  }
  if (
    pathname === "/ngo/requirements/new" ||
    (pathname.startsWith("/ngo/requirements/") && pathname.endsWith("/edit"))
  ) {
    return {
      title: pathname === "/ngo/requirements/new" ? "Create Requirement" : "Edit Requirement",
      description:
        "Define urgent supply quantities, deadlines, and service locations.",
    };
  }
  if (pathname.startsWith("/ngo/contributions")) {
    return {
      title: "Contributions & Pledges",
      description:
        "Track in-kind pledges and linked sandbox donation contributions against NGO requirements.",
    };
  }
  if (pathname.startsWith("/ngo/fulfillments")) {
    return {
      title: "Requirement Fulfillments",
      description:
        "Submit completed deliveries for independent moderation verification and track verification outcomes.",
    };
  }
  if (pathname.startsWith("/ngo/resources")) {
    return {
      title: "Resource Inventory & Redistribution",
      description:
        "List surplus supplies, request inter-NGO transfers, and confirm deliveries.",
    };
  }
  if (pathname.startsWith("/ngo/expenses")) {
    return {
      title: "Expense Management",
      description:
        "Record campaign expenditures with vendor notes, receipt URLs, and void controls.",
    };
  }
  if (pathname.startsWith("/ngo/impact-reports")) {
    return {
      title: "Impact Reporting",
      description:
        "Draft and submit outcome-based impact reports for moderation and public transparency.",
    };
  }
  if (pathname.startsWith("/ngo/team")) {
    return {
      title: "Team & Invitations",
      description:
        "Manage NGO member roles, pending invitations, and workspace ownership transfer.",
    };
  }
  return {
    title: "NGO Admin Workspace",
    description: "Manage your NGO operations on SOCIALSYNC.",
  };
}

function NgoShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { memberships, activeNgoId, activeNgo, loading, error, setActiveNgoId, refreshWorkspace } =
    useNgoWorkspace();

  const meta = resolveNgoHeader(pathname);
  const activeMembership = memberships.find((m) => m.ngoProfileId === activeNgoId);
  const activeRole = activeMembership?.role ?? null;
  const isOwnerOrAdmin = activeRole === "NGO_OWNER" || activeRole === "NGO_ADMIN";
  const canManageTeam = isOwnerOrAdmin;
  const canReadDonations = isOwnerOrAdmin || activeRole === "FINANCE_MANAGER";
  const canManageVolunteers = isOwnerOrAdmin || activeRole === "COORDINATOR";
  const canManageRequirements = isOwnerOrAdmin || activeRole === "COORDINATOR";
  const canReadContributions =
    isOwnerOrAdmin ||
    activeRole === "COORDINATOR" ||
    activeRole === "FINANCE_MANAGER";
  const canManageFulfillments =
    isOwnerOrAdmin ||
    activeRole === "COORDINATOR" ||
    activeRole === "FINANCE_MANAGER";
  const canManageResources = isOwnerOrAdmin || activeRole === "COORDINATOR";
  const canManageExpenses = isOwnerOrAdmin || activeRole === "FINANCE_MANAGER";
  const canReadImpactReports =
    isOwnerOrAdmin ||
    activeRole === "CAMPAIGN_MANAGER" ||
    activeRole === "FINANCE_MANAGER";

  const navItems: DashboardNavItem[] = [
    { label: "Dashboard", href: "/ngo", icon: LayoutDashboard, exact: true },
    { label: "NGO Profile & Verify", href: "/ngo/profile", icon: Building2 },
    ...(canManageTeam
      ? [{ label: "Team & Invitations", href: "/ngo/team", icon: UserPlus }]
      : []),
    { label: "Campaigns", href: "/ngo/campaigns", icon: Megaphone },
    ...(canReadDonations
      ? [{ label: "Donations", href: "/ngo/donations", icon: HandCoins }]
      : []),
    ...(canManageVolunteers
      ? [
          { label: "Opportunities", href: "/ngo/volunteers/opportunities", icon: Users },
          { label: "Shift Scheduling", href: "/ngo/volunteers/shifts", icon: CalendarClock },
          { label: "Registrations & Attendance", href: "/ngo/volunteers/registrations", icon: ClipboardCheck },
        ]
      : []),
    ...(canManageRequirements
      ? [{ label: "Requirements", href: "/ngo/requirements", icon: ClipboardList }]
      : []),
    ...(canReadContributions
      ? [{ label: "Contributions", href: "/ngo/contributions", icon: Gift }]
      : []),
    ...(canManageFulfillments
      ? [{ label: "Fulfillments", href: "/ngo/fulfillments", icon: PackageCheck }]
      : []),
    ...(canManageResources
      ? [{ label: "Resource Inventory", href: "/ngo/resources", icon: Boxes }]
      : []),
    ...(canManageExpenses
      ? [{ label: "Expenses", href: "/ngo/expenses", icon: Receipt }]
      : []),
    ...(canReadImpactReports
      ? [{ label: "Impact Reports", href: "/ngo/impact-reports", icon: FileBarChart2 }]
      : []),
  ];

  const secondaryNavItems: DashboardNavItem[] = [
    { label: "Notifications", href: "/notifications", icon: Bell, exact: true },
    { label: "My Account", href: "/account", icon: User, exact: true },
  ];

  const headerActions = (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {activeNgo && (
        <StatusBadge
          status={activeNgo.verificationStatus}
          className="px-2 text-[11px] sm:px-2.5 sm:text-xs"
        />
      )}
      {memberships.length > 1 && (
        <select
          aria-label="Select active NGO workspace"
          value={activeNgoId ?? ""}
          onChange={(e) => setActiveNgoId(e.target.value)}
          className="rounded-xl border border-surface-line bg-surface-soft px-2.5 py-1.5 text-xs font-semibold text-ink-900"
        >
          {memberships.map((m) => (
            <option key={m.id} value={m.ngoProfileId}>
              {m.organizationName ?? "NGO Workspace"}
            </option>
          ))}
        </select>
      )}
      <NotificationBellButton />
    </div>
  );

  const isProfilePage = pathname?.startsWith("/ngo/profile");

  return (
    <DashboardShell
      title={meta.title}
      description={meta.description}
      roleLabel={activeNgo ? activeNgo.organizationName : "NGO Admin"}
      brandHref="/ngo"
      navItems={navItems}
      secondaryNavItems={secondaryNavItems}
      headerActions={headerActions}
    >
      {error ? (
        <ErrorState
          title="Unable to load NGO workspace"
          description={error}
          onRetry={() => void refreshWorkspace()}
        />
      ) : !loading && !activeNgoId && !isProfilePage ? (
        <EmptyState
          title="No active NGO workspace yet"
          description="Register your NGO profile to bootstrap your tenant workspace, submit verification documents, and unlock campaigns, shifts, and reporting."
          action={
            <Link
              href="/ngo/profile"
              className="inline-flex items-center rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
            >
              Create NGO Profile
            </Link>
          }
        />
      ) : (
        children
      )}
    </DashboardShell>
  );
}

export function NgoLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <NgoWorkspaceProvider>
        <NgoShellInner>{children}</NgoShellInner>
      </NgoWorkspaceProvider>
    </AuthGuard>
  );
}
