"use client";

import React from "react";
import {
  Bell,
  Building2,
  ClipboardCheck,
  FileBarChart2,
  History,
  LayoutDashboard,
  Megaphone,
  Receipt,
  User,
  Users,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { RoleGuard } from "@/components/common/RoleGuard";
import {
  DashboardShell,
  type DashboardNavItem,
} from "@/components/layout/DashboardShell";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useModeratorUnreadCount } from "../hooks/useModeratorHooks";

interface PageMeta {
  title: string;
  description: string;
}

function resolveModeratorHeader(pathname: string | null): PageMeta {
  if (!pathname || pathname === "/moderator") {
    return {
      title: "Moderator Dashboard",
      description:
        "Monitor pending platform verification queues and review recent platform audit activity.",
    };
  }
  if (pathname === "/moderator/ngos") {
    return {
      title: "NGO Verification Queue",
      description:
        "Review registered NGO profiles, filter by verification status or city, and open records for review.",
    };
  }
  if (pathname.startsWith("/moderator/ngos/")) {
    return {
      title: "NGO Verification Details",
      description:
        "Inspect authorized verification documents and record an audited moderation decision.",
    };
  }
  if (pathname === "/moderator/campaigns") {
    return {
      title: "Campaign Review Queue",
      description:
        "Inspect submitted campaigns, filter by status, and navigate to campaign review details.",
    };
  }
  if (pathname.startsWith("/moderator/campaigns/")) {
    return {
      title: "Campaign Review Details",
      description:
        "Evaluate campaign details, funding targets, and moderation history before deciding.",
    };
  }
  if (pathname.startsWith("/moderator/fulfillments")) {
    return {
      title: "Requirement Fulfillment Review",
      description:
        "Verify delivered requirement fulfillments submitted by NGOs. Your own records are excluded by Separation of Duties.",
    };
  }
  if (pathname.startsWith("/moderator/expenses")) {
    return {
      title: "Expense Verification",
      description:
        "Inspect active submitted campaign expenses, fetch receipts on demand (audited), and record verification decisions.",
    };
  }
  if (pathname.startsWith("/moderator/impact-reports")) {
    return {
      title: "Impact Report Review",
      description:
        "Review submitted non-draft NGO impact reports and verify or reject them for public publication.",
    };
  }
  if (pathname.startsWith("/moderator/audit-logs")) {
    return {
      title: "Platform Audit Logs",
      description:
        "Read-only explorer of immutable platform-wide audit events, including moderation, finance, and account changes.",
    };
  }
  if (pathname.startsWith("/moderator/users")) {
    return {
      title: "User Management",
      description:
        "Review platform accounts, filter by role or status, and perform authorized status or role updates.",
    };
  }
  return {
    title: "Moderator Workspace",
    description: "Review platform verification queues and maintain trust.",
  };
}

export function ModeratorLayoutClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user, isAuthenticated } = useAuth();
  const unreadCount = useModeratorUnreadCount(isAuthenticated);
  const meta = resolveModeratorHeader(pathname);

  const navItems: DashboardNavItem[] = [
    {
      label: "Dashboard",
      href: "/moderator",
      icon: LayoutDashboard,
      exact: true,
    },
    {
      label: "NGO Verification",
      href: "/moderator/ngos",
      icon: Building2,
    },
    {
      label: "Campaign Review",
      href: "/moderator/campaigns",
      icon: Megaphone,
    },
    {
      label: "Fulfillment Review",
      href: "/moderator/fulfillments",
      icon: ClipboardCheck,
    },
    {
      label: "Expense Verification",
      href: "/moderator/expenses",
      icon: Receipt,
    },
    {
      label: "Impact Report Review",
      href: "/moderator/impact-reports",
      icon: FileBarChart2,
    },
    {
      label: "Platform Audit Logs",
      href: "/moderator/audit-logs",
      icon: History,
    },
    {
      label: "User Management",
      href: "/moderator/users",
      icon: Users,
    },
  ];

  const secondaryNavItems: DashboardNavItem[] = [
    { label: "My Account", href: "/account", icon: User, exact: true },
  ];

  const roleLabel =
    user?.role === "PLATFORM_ADMIN" ? "Platform Admin" : "Moderator";

  return (
    <RoleGuard
      allowedRoles={["MODERATOR", "PLATFORM_ADMIN"]}
      unauthorizedTitle="Moderator workspace restricted"
      unauthorizedMessage="This workspace is restricted to Moderator and Platform Admin accounts."
    >
      <DashboardShell
        title={meta.title}
        description={meta.description}
        roleLabel={roleLabel}
        brandHref="/moderator"
        navItems={navItems}
        secondaryNavItems={secondaryNavItems}
        headerActions={
          <span
            aria-label={
              unreadCount > 0
                ? `${unreadCount} unread notifications`
                : "No unread notifications"
            }
            title="Full Notification Center coming in Module 6"
            className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-surface-soft px-3 py-2 text-xs font-semibold text-ink-700"
          >
            <Bell className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
            <span>{unreadCount}</span>
          </span>
        }
      >
        {children}
      </DashboardShell>
    </RoleGuard>
  );
}
