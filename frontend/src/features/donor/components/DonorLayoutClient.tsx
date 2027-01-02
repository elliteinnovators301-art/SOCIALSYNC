"use client";

import React from "react";
import {
  Bell,
  Compass,
  HandHeart,
  History,
  LayoutDashboard,
  User,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { RoleGuard } from "@/components/common/RoleGuard";
import {
  DashboardShell,
  type DashboardNavItem,
} from "@/components/layout/DashboardShell";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { NotificationBellButton } from "@/features/notifications/components/NotificationBellButton";

interface PageMeta {
  title: string;
  description: string;
}

function resolveDonorHeader(pathname: string | null): PageMeta {
  if (!pathname || pathname === "/donor") {
    return {
      title: "Donor Dashboard",
      description:
        "Track your simulated sandbox contributions, discover urgent NGO needs, and review receipts.",
    };
  }
  if (pathname === "/donor/donations") {
    return {
      title: "Donation History",
      description:
        "Review and filter every sandbox donation you have submitted on SOCIALSYNC.",
    };
  }
  if (pathname.startsWith("/donor/donations/")) {
    return {
      title: "Donation Details & Receipt",
      description:
        "Inspect full transaction details and print a clearly watermarked sandbox receipt.",
    };
  }
  if (pathname.startsWith("/donor/needs")) {
    return {
      title: "Need-Based Contribution Discovery",
      description:
        "Explore verified NGO resource requirements and support linked active campaigns.",
    };
  }
  if (pathname.startsWith("/donor/donate/")) {
    return {
      title: "Sandbox Contribution",
      description:
        "Simulate a transparent sandbox donation with idempotency protection and anonymity controls.",
    };
  }
  return {
    title: "Donor Workspace",
    description: "Manage your SOCIALSYNC donor activity.",
  };
}

export function DonorLayoutClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  useAuth();
  const meta = resolveDonorHeader(pathname);

  const navItems: DashboardNavItem[] = [
    { label: "Dashboard", href: "/donor", icon: LayoutDashboard, exact: true },
    { label: "Donation History", href: "/donor/donations", icon: History },
    { label: "Discover Needs", href: "/donor/needs", icon: Compass },
    { label: "Browse Campaigns", href: "/campaigns", icon: HandHeart },
  ];

  const secondaryNavItems: DashboardNavItem[] = [
    { label: "Notifications", href: "/notifications", icon: Bell, exact: true },
    { label: "My Account", href: "/account", icon: User, exact: true },
  ];

  return (
    <RoleGuard
      allowedRoles={["DONOR"]}
      unauthorizedTitle="Donor workspace restricted"
      unauthorizedMessage="This workspace is reserved for Donor accounts. Visit your account page to manage your profile."
    >
      <DashboardShell
        title={meta.title}
        description={meta.description}
        roleLabel="Donor"
        brandHref="/donor"
        navItems={navItems}
        secondaryNavItems={secondaryNavItems}
        headerActions={<NotificationBellButton />}
      >
        {children}
      </DashboardShell>
    </RoleGuard>
  );
}
