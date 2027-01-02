"use client";

import React from "react";
import {
  Bell,
  CalendarCheck2,
  Compass,
  LayoutDashboard,
  User,
  UserCog,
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

function resolveVolunteerHeader(pathname: string | null): PageMeta {
  if (!pathname || pathname === "/volunteer") {
    return {
      title: "Volunteer Dashboard",
      description:
        "Track your verified service hours, manage upcoming shift registrations, and discover matching opportunities.",
    };
  }
  if (pathname === "/volunteer/opportunities") {
    return {
      title: "Volunteer Opportunities",
      description:
        "Browse open field and remote opportunities across verified NGOs using skill and city filters.",
    };
  }
  if (pathname.startsWith("/volunteer/opportunities/")) {
    return {
      title: "Opportunity Details & Shift Selection",
      description:
        "Review role requirements, check live shift capacity, and register for an available shift.",
    };
  }
  if (pathname.startsWith("/volunteer/profile")) {
    return {
      title: "Skills & Availability Profile",
      description:
        "Keep your skills, weekly availability windows, and location preferences up to date for better matching.",
    };
  }
  if (pathname.startsWith("/volunteer/registrations")) {
    return {
      title: "My Registrations & Attendance",
      description:
        "Manage active shift registrations, withdraw if your schedule changes, and inspect verified attendance hours.",
    };
  }
  return {
    title: "Volunteer Workspace",
    description: "Coordinate your SOCIALSYNC volunteering activity.",
  };
}

export function VolunteerLayoutClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  useAuth();
  const meta = resolveVolunteerHeader(pathname);

  const navItems: DashboardNavItem[] = [
    { label: "Dashboard", href: "/volunteer", icon: LayoutDashboard, exact: true },
    { label: "Opportunities", href: "/volunteer/opportunities", icon: Compass },
    { label: "My Registrations", href: "/volunteer/registrations", icon: CalendarCheck2 },
    { label: "Skills & Availability", href: "/volunteer/profile", icon: UserCog },
  ];

  const secondaryNavItems: DashboardNavItem[] = [
    { label: "Notifications", href: "/notifications", icon: Bell, exact: true },
    { label: "My Account", href: "/account", icon: User, exact: true },
  ];

  return (
    <RoleGuard
      allowedRoles={["VOLUNTEER"]}
      unauthorizedTitle="Volunteer workspace restricted"
      unauthorizedMessage="This workspace is reserved for Volunteer accounts. Visit your account page to manage your profile."
    >
      <DashboardShell
        title={meta.title}
        description={meta.description}
        roleLabel="Volunteer"
        brandHref="/volunteer"
        navItems={navItems}
        secondaryNavItems={secondaryNavItems}
        headerActions={<NotificationBellButton />}
      >
        {children}
      </DashboardShell>
    </RoleGuard>
  );
}
