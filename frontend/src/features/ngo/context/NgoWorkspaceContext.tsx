"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { ngoApi } from "../services/ngo.api";
import type { SafeMembershipDto, TenantNgoDto } from "../types/ngo.types";

export interface NgoWorkspaceContextValue {
  memberships: SafeMembershipDto[];
  activeNgoId: string | null;
  activeNgo: TenantNgoDto | null;
  loading: boolean;
  error: string | null;
  setActiveNgoId: (ngoId: string) => void;
  refreshWorkspace: () => Promise<void>;
}

export const NgoWorkspaceContext =
  createContext<NgoWorkspaceContextValue | null>(null);

export function NgoWorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, isInitialized } = useAuth();
  const [memberships, setMemberships] = useState<SafeMembershipDto[]>([]);
  const [activeNgoId, setActiveNgoId] = useState<string | null>(null);
  const [activeNgo, setActiveNgo] = useState<TenantNgoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!isInitialized) return;
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const memRes = await ngoApi.listMyMemberships();
      const activeList = (memRes.data?.memberships ?? []).filter(
        (m) => m.status === "ACTIVE"
      );
      setMemberships(activeList);

      const resolvedId =
        activeNgoId && activeList.some((m) => m.ngoProfileId === activeNgoId)
          ? activeNgoId
          : activeList[0]?.ngoProfileId ?? null;

      setActiveNgoId(resolvedId);

      if (resolvedId) {
        const ngoRes = await ngoApi.getNgo(resolvedId);
        setActiveNgo(ngoRes.data?.ngo ?? null);
      } else {
        setActiveNgo(null);
      }
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isInitialized, activeNgoId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleSelectNgo = useCallback((ngoId: string) => {
    setActiveNgoId(ngoId);
  }, []);

  const value = useMemo<NgoWorkspaceContextValue>(
    () => ({
      memberships,
      activeNgoId,
      activeNgo,
      loading,
      error,
      setActiveNgoId: handleSelectNgo,
      refreshWorkspace: loadWorkspace,
    }),
    [memberships, activeNgoId, activeNgo, loading, error, handleSelectNgo, loadWorkspace]
  );

  return (
    <NgoWorkspaceContext.Provider value={value}>
      {children}
    </NgoWorkspaceContext.Provider>
  );
}

export function useNgoWorkspace() {
  const ctx = useContext(NgoWorkspaceContext);
  if (!ctx) {
    throw new Error("useNgoWorkspace must be used inside NgoWorkspaceProvider");
  }
  return ctx;
}
