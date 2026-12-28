"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, ShieldCheck, User, X } from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { humanizeLabel } from "@/lib/format";

export interface DashboardNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  badge?: number;
  /** Match only the exact pathname instead of prefix matching. */
  exact?: boolean;
  /** Marks a future/unavailable navigation entry as non-interactive. */
  disabled?: boolean;
  /** Optional short pill label shown when `disabled` (e.g., "Soon"). */
  statusLabel?: string;
}

export interface DashboardShellProps {
  title: string;
  description?: string;
  navItems: readonly DashboardNavItem[];
  secondaryNavItems?: readonly DashboardNavItem[];
  brandHref?: string;
  roleLabel?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

function isNavItemActive(pathname: string | null, item: DashboardNavItem): boolean {
  if (!pathname) return false;
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavList({
  items,
  pathname,
  onNavigate,
}: {
  items: readonly DashboardNavItem[];
  pathname: string | null;
  onNavigate?: () => void;
}) {
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const Icon = item.icon;
        const active = !item.disabled && isNavItemActive(pathname, item);
        if (item.disabled) {
          return (
            <li key={item.href}>
              <span
                aria-disabled="true"
                title={`${item.label} — coming in a future stage`}
                className="flex cursor-not-allowed items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-ink-400"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className="h-4 w-4 shrink-0 text-ink-400"
                    aria-hidden={true}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.statusLabel && (
                  <span className="inline-flex shrink-0 items-center rounded-full border border-surface-line bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-500">
                    {item.statusLabel}
                  </span>
                )}
              </span>
            </li>
          );
        }
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/40 ${
                active
                  ? "bg-forest-50 font-semibold text-forest-700"
                  : "font-medium text-ink-700 hover:bg-surface-soft hover:text-ink-900"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-forest-700" : "text-ink-500"
                  }`}
                  aria-hidden={true}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span
                  aria-label={`${item.badge} unread`}
                  className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-coral-500 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white"
                >
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Reusable responsive dashboard layout matching SOCIALSYNC Module 1 design tokens.
 * Supports Donor, Moderator, and authenticated shared views with desktop sidebar
 * and accessible mobile drawer navigation.
 */
export function DashboardShell({
  title,
  description,
  navItems,
  secondaryNavItems = [],
  brandHref = "/",
  roleLabel,
  headerActions,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const drawerId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement>(null);

  useDialogFocus(drawerRef, {
    open: mobileOpen,
    initialFocusRef: drawerCloseBtnRef,
  });

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  }

  const resolvedRoleLabel = roleLabel ?? (user ? humanizeLabel(user.role) : "Workspace");
  const displayName = user?.fullName ?? "Account";

  const sidebarContent = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-surface-line px-5">
        <Link
          href={brandHref}
          onClick={onNavigate}
          className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/40"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-600 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-base font-bold tracking-tight text-ink-900">
              SOCIALSYNC
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-tealbrand-700">
              {resolvedRoleLabel}
            </span>
          </span>
        </Link>
        {onNavigate && (
          <button
            ref={drawerCloseBtnRef}
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation sidebar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-surface-line text-ink-700 hover:bg-surface-soft lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav
        aria-label="Dashboard navigation"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-6"
      >
        <NavList items={navItems} pathname={pathname} onNavigate={onNavigate} />

        {secondaryNavItems.length > 0 && (
          <div className="border-t border-surface-line pt-4">
            <p className="mb-2 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
              Account
            </p>
            <NavList
              items={secondaryNavItems}
              pathname={pathname}
              onNavigate={onNavigate}
            />
          </div>
        )}
      </nav>

      {user && (
        <div className="shrink-0 border-t border-surface-line p-3 space-y-1.5">
          <Link
            href="/account"
            onClick={onNavigate}
            className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-ink-700 transition hover:bg-surface-soft hover:text-ink-900"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
              <User className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink-900">
                {displayName}
              </span>
              <span className="block truncate text-xs text-ink-500">
                {user.email}
              </span>
            </span>
          </Link>
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-ink-700 transition hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{signingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-surface-soft text-ink-900">
      {/* Desktop persistent sidebar */}
      <aside className="hidden print:hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col border-r border-surface-line bg-white">
        {sidebarContent()}
      </aside>

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div
          id={drawerId}
          ref={drawerRef}
          tabIndex={-1}
          className="fixed inset-0 z-50 flex lg:hidden focus:outline-none"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile dashboard navigation"
        >
          <div
            className="fixed inset-0 bg-ink-950/45 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-elevated">
            {sidebarContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64 print:pl-0">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-surface-line bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              aria-controls={drawerId}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-surface-line text-ink-900 transition hover:bg-surface-soft lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <Link
              href={brandHref}
              className="inline-flex items-center gap-2 text-base font-bold tracking-tight text-ink-900 lg:hidden"
            >
              <ShieldCheck className="h-5 w-5 text-forest-600" aria-hidden="true" />
              <span>SOCIALSYNC</span>
            </Link>
            <span className="hidden lg:inline-block truncate text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
              {resolvedRoleLabel}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {headerActions}
            <Link
              href="/campaigns"
              className="hidden sm:inline-flex items-center rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:border-forest-600 hover:text-forest-700"
            >
              Explore Campaigns
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 print:p-0">
          <div className="mx-auto w-full max-w-7xl space-y-6">
            <div className="space-y-1.5 print:hidden">
              <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
                {title}
              </h1>
              {description && (
                <p className="max-w-3xl text-sm leading-relaxed text-ink-500">
                  {description}
                </p>
              )}
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
