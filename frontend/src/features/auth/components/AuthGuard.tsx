"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../hooks/useAuth";
import { buildLoginRedirectUrl } from "../services/redirect";
import { AuthLoadingState } from "./AuthLoadingState";

export interface AuthGuardProps {
  children: React.ReactNode;
}

/**
 * Client-side convenience route guard.
 * NOTE: Frontend guards NEVER substitute for backend JWT/RBAC authorization.
 */
export function AuthGuard({ children }: AuthGuardProps) {
  const { isAuthenticated, isInitialized } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (isInitialized && !isAuthenticated) {
      router.replace(buildLoginRedirectUrl(pathname || "/account"));
    }
  }, [isInitialized, isAuthenticated, pathname, router]);

  if (!isInitialized) {
    return <AuthLoadingState label="Verifying your session…" />;
  }

  if (!isAuthenticated) {
    return <AuthLoadingState label="Redirecting to sign in…" />;
  }

  return <>{children}</>;
}
