"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, ShieldCheck, X } from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { NotificationBellButton } from "@/features/notifications/components/NotificationBellButton";

const NAV_LINKS = [
  { label: "Home", href: "/" },
  { label: "Explore Campaigns", href: "/campaigns" },
  { label: "NGOs", href: "/#ngos" },
  { label: "How It Works", href: "/#how-it-works" },
  { label: "Impact", href: "/transparency" },
] as const;

export function PublicNavbar() {
  const pathname = usePathname();
  const { isAuthenticated, user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-surface-line bg-white/95 backdrop-blur-sm">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 rounded-lg focus-visible:ring-2 focus-visible:ring-forest-600"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-600 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-lg font-bold tracking-tight text-ink-900">
            SOCIALSYNC
          </span>
        </Link>

        {/* Desktop links */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-1">
          {NAV_LINKS.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : !link.href.includes("#") && pathname?.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-forest-50 text-forest-700"
                    : "text-ink-700 hover:bg-surface-soft hover:text-ink-900"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Desktop actions */}
        <div className="hidden lg:flex items-center gap-2.5">
          {isAuthenticated && user ? (
            <>
              <NotificationBellButton />
              <Link
                href="/account"
                className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-700"
              >
                <span>{user.fullName.split(" ")[0]}</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-xl px-4 py-2 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft"
              >
                Login
              </Link>
              <Link
                href="/register"
                className="rounded-xl bg-forest-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-700"
              >
                Create Account
              </Link>
            </>
          )}
        </div>

        {/* Mobile controls */}
        <div className="flex shrink-0 items-center gap-2 lg:hidden">
          {isAuthenticated && user && <NotificationBellButton />}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-surface-line text-ink-900 hover:bg-surface-soft"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile collapsible menu */}
      {mobileOpen && (
        <div className="border-t border-surface-line bg-white lg:hidden">
          <nav aria-label="Mobile navigation" className="container-page flex flex-col gap-1 py-4">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3.5 py-2.5 text-sm font-medium text-ink-900 hover:bg-surface-soft"
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-3 flex flex-col gap-2 border-t border-surface-line pt-3">
              {isAuthenticated ? (
                <>
                  <Link
                    href="/notifications"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-surface-soft px-4 py-2.5 text-sm font-semibold text-ink-900 hover:bg-white"
                  >
                    Notifications
                  </Link>
                  <Link
                    href="/account"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white"
                  >
                    My Account
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl border border-surface-line px-4 py-2.5 text-sm font-semibold text-ink-900"
                  >
                    Login
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white"
                  >
                    Create Account
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
