"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { ngoApi } from "../services/ngo.api";
import type { TenantNgoDto, WorkspaceMembershipDto } from "../types/ngo.types";

export interface NgoWorkspaceContextValue {
  memberships: WorkspaceMembershipDto[];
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
  const [memberships, setMemberships] = useState<WorkspaceMembershipDto[]>([]);
  const [activeNgoId, setActiveNgoId] = useState<string | null>(null);
  const [activeNgo, setActiveNgo] = useState<TenantNgoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const activeNgoIdRef = useRef<string | null>(null);
  const reqSeqRef = useRef(0);
  const membershipsRef = useRef<WorkspaceMembershipDto[]>([]);

  const loadWorkspace = useCallback(async () => {
    if (!isInitialized) return;
    if (!isAuthenticated) {
      reqSeqRef.current += 1;
      activeNgoIdRef.current = null;
      membershipsRef.current = [];
      setMemberships([]);
      setActiveNgoId(null);
      setActiveNgo(null);
      setError(null);
      setLoading(false);
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const memRes = await ngoApi.listMyMemberships();
      if (seq !== reqSeqRef.current) return;

      const activeList = (memRes.data?.memberships ?? []).filter(
        (m) => m.status === "ACTIVE"
      );
      membershipsRef.current = activeList;
      setMemberships(activeList);

      const currentId = activeNgoIdRef.current;
      const resolvedId =
        currentId && activeList.some((m) => m.ngoProfileId === currentId)
          ? currentId
          : activeList[0]?.ngoProfileId ?? null;

      activeNgoIdRef.current = resolvedId;
      setActiveNgoId(resolvedId);

      if (resolvedId) {
        try {
          const ngoRes = await ngoApi.getNgo(resolvedId);
          if (seq !== reqSeqRef.current) return;
          setActiveNgo(ngoRes.data?.ngo ?? null);
        } catch (err) {
          if (seq !== reqSeqRef.current) return;
          setActiveNgo(null);
          setError(mapErrorToUserMessage(err));
        }
      } else {
        setActiveNgo(null);
      }
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setActiveNgo(null);
      setError(mapErrorToUserMessage(err));
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isAuthenticated, isInitialized]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleSelectNgo = useCallback((ngoId: string) => {
    if (!membershipsRef.current.some((m) => m.ngoProfileId === ngoId)) {
      return;
    }
    if (ngoId === activeNgoIdRef.current) return;
    const seq = ++reqSeqRef.current;
    activeNgoIdRef.current = ngoId;
    setActiveNgoId(ngoId);
    setActiveNgo(null);
    setError(null);
    setLoading(true);
    void ngoApi
      .getNgo(ngoId)
      .then((res) => {
        if (seq !== reqSeqRef.current) return;
        setActiveNgo(res.data?.ngo ?? null);
      })
      .catch((err) => {
        if (seq !== reqSeqRef.current) return;
        setActiveNgo(null);
        setError(mapErrorToUserMessage(err));
      })
      .finally(() => {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      });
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
