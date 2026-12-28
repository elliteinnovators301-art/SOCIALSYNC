"use client";

import React, { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../hooks/useAuth";
import { sanitizeRedirectPath } from "../services/redirect";
import { AuthLoadingState } from "./AuthLoadingState";

export interface GuestOnlyGuardProps {
  children: React.ReactNode;
}

export function GuestOnlyGuard({ children }: GuestOnlyGuardProps) {
  const { isAuthenticated, isInitialized } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (isInitialized && isAuthenticated) {
      const target = sanitizeRedirectPath(searchParams.get("next"));
      router.replace(target);
    }
  }, [isInitialized, isAuthenticated, router, searchParams]);

  if (!isInitialized) {
    return <AuthLoadingState />;
  }

  if (isAuthenticated) {
    return <AuthLoadingState label="Redirecting to your account…" />;
  }

  return <>{children}</>;
}
