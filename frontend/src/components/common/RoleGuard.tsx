"use client";

import React from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { AuthGuard } from "@/features/auth/components/AuthGuard";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { useAuth } from "@/features/auth/hooks/useAuth";
import type { UserRole } from "@/features/auth/types/auth.types";
import { humanizeLabel } from "@/lib/format";

export interface RoleGuardProps {
  allowedRoles: readonly UserRole[];
  children: React.ReactNode;
  fallbackHref?: string;
  fallbackLabel?: string;
  unauthorizedTitle?: string;
  unauthorizedMessage?: string;
}

function RoleCheck({
  allowedRoles,
  children,
  fallbackHref = "/account",
  fallbackLabel = "Go to My Account",
  unauthorizedTitle = "Access restricted",
  unauthorizedMessage,
}: RoleGuardProps) {
  const { user, isInitialized, isLoading } = useAuth();

  if (!isInitialized || isLoading) {
    return <AuthLoadingState label="Checking your permissions…" />;
  }

  if (!user || !allowedRoles.includes(user.role)) {
    const allowedText = allowedRoles.map(humanizeLabel).join(", ");
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4 py-12">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-card space-y-4"
        >
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-status-error">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-ink-900">
              {unauthorizedTitle}
            </h1>
            <p className="text-sm leading-relaxed text-ink-500">
              {unauthorizedMessage ??
                `This workspace requires one of the following account roles: ${allowedText}.`}
            </p>
          </div>
          <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:justify-center">
            <Link
              href={fallbackHref}
              className="inline-flex items-center justify-center rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700"
            >
              {fallbackLabel}
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-xl border border-surface-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * Client-side convenience role guard composing existing Module 1 `AuthGuard`.
 * NOTE: Backend JWT/RBAC authorization always remains authoritative.
 */
export function RoleGuard(props: RoleGuardProps) {
  return (
    <AuthGuard>
      <RoleCheck {...props} />
    </AuthGuard>
  );
}
