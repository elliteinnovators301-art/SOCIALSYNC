"use client";

import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AuthContextValue,
  ChangePasswordPayload,
  LoginPayload,
  LogoutResult,
  RegisterPayload,
  RegisterResponseData,
  ResetPasswordPayload,
  SafeUserDto,
  UpdateProfilePayload,
} from "@/features/auth/types/auth.types";
import {
  configureApiClientAuth,
  mapErrorToUserMessage,
  runSingleFlightRefresh,
} from "@/lib/api/api-client";
import { authApi } from "@/lib/api/auth.api";
import { clearPendingInvitationToken } from "@/features/ngo/services/invitation-continuation";
import {
  clearAuthTokens,
  readCsrfCookie,
  setAccessToken,
  setCsrfToken,
} from "@/lib/api/token-store";

export const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<SafeUserDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isInitialized, setIsInitialized] = useState<boolean>(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearLocalSession = useCallback(() => {
    clearAuthTokens();
    if (mountedRef.current) {
      setUser(null);
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    try {
      const res = await authApi.refresh();
      const data = res.data;
      if (!data?.accessToken || !data?.user) {
        clearLocalSession();
        return false;
      }
      setAccessToken(data.accessToken);
      setCsrfToken(data.csrfToken);
      if (mountedRef.current) {
        setUser(data.user);
      }
      return true;
    } catch {
      clearLocalSession();
      return false;
    }
  }, [clearLocalSession]);

  const handleSessionExpired = useCallback(() => {
    clearLocalSession();
    if (mountedRef.current) {
      setSessionNotice("Your session expired. Please sign in again.");
    }
  }, [clearLocalSession]);

  useEffect(() => {
    configureApiClientAuth({
      refreshSession,
      onSessionExpired: handleSessionExpired,
    });
  }, [refreshSession, handleSessionExpired]);

  // Attempt seamless session restoration on initial browser reload using the
  // HttpOnly refresh cookie + readable CSRF cookie (never reads localStorage).
  useEffect(() => {
    let cancelled = false;

    async function bootstrapSession() {
      const hasCsrfCookie = Boolean(readCsrfCookie());
      if (!hasCsrfCookie) {
        if (!cancelled && mountedRef.current) {
          setIsLoading(false);
          setIsInitialized(true);
        }
        return;
      }

      await runSingleFlightRefresh(refreshSession);
      if (!cancelled && mountedRef.current) {
        setIsLoading(false);
        setIsInitialized(true);
      }
    }

    void bootstrapSession();
    return () => {
      cancelled = true;
    };
  }, [refreshSession]);

  const login = useCallback(async (payload: LoginPayload): Promise<SafeUserDto> => {
    setIsLoading(true);
    setSessionNotice(null);
    try {
      const res = await authApi.login(payload);
      const data = res.data;
      if (!data?.accessToken || !data?.user) {
        throw new Error("Invalid authentication response from server");
      }
      setAccessToken(data.accessToken);
      setCsrfToken(data.csrfToken);

      // Confirm authoritative user profile via existing GET /auth/me endpoint.
      const meRes = await authApi.getMe();
      const authoritativeUser = meRes.data?.user ?? data.user;
      if (mountedRef.current) {
        setUser(authoritativeUser);
      }
      return authoritativeUser;
    } catch (err) {
      clearLocalSession();
      throw err;
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
        setIsInitialized(true);
      }
    }
  }, [clearLocalSession]);

  const register = useCallback(
    async (payload: RegisterPayload): Promise<RegisterResponseData> => {
      setIsLoading(true);
      try {
        const res = await authApi.register(payload);
        if (!res.data?.user) {
          throw new Error("Invalid registration response from server");
        }
        return res.data;
      } finally {
        if (mountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  const logout = useCallback(async (): Promise<LogoutResult> => {
    setIsLoading(true);
    clearPendingInvitationToken();
    let serverRevoked = false;
    let errorMessage: string | undefined;

    try {
      await authApi.logout();
      serverRevoked = true;
    } catch (err) {
      serverRevoked = false;
      errorMessage = mapErrorToUserMessage(err);
    } finally {
      clearLocalSession();
      if (mountedRef.current) {
        setSessionNotice(
          serverRevoked
            ? null
            : "Signed out locally, but we could not confirm server session revocation."
        );
        setIsLoading(false);
      }
    }

    return { serverRevoked, ...(errorMessage ? { errorMessage } : {}) };
  }, [clearLocalSession]);

  const logoutAll = useCallback(async (): Promise<LogoutResult> => {
    setIsLoading(true);
    clearPendingInvitationToken();
    let serverRevoked = false;
    let errorMessage: string | undefined;

    try {
      await authApi.logoutAll();
      serverRevoked = true;
    } catch (err) {
      serverRevoked = false;
      errorMessage = mapErrorToUserMessage(err);
    } finally {
      clearLocalSession();
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }

    return { serverRevoked, ...(errorMessage ? { errorMessage } : {}) };
  }, [clearLocalSession]);

  const requestPasswordReset = useCallback(async (email: string): Promise<string> => {
    const res = await authApi.forgotPassword(email);
    return (
      res.message ||
      "If an account exists for that email, password reset instructions have been queued."
    );
  }, []);

  const resetPassword = useCallback(
    async (payload: ResetPasswordPayload): Promise<string> => {
      const res = await authApi.resetPassword(payload);
      clearLocalSession();
      return res.message || "Password reset successful. Please log in again.";
    },
    [clearLocalSession]
  );

  const verifyEmail = useCallback(async (token: string): Promise<string> => {
    const res = await authApi.verifyEmail(token);
    return res.message || "Email verified successfully.";
  }, []);

  const resendVerification = useCallback(async (email: string): Promise<string> => {
    const res = await authApi.resendVerification(email);
    return (
      res.message ||
      "If an eligible unverified account exists, a verification message has been queued."
    );
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const updateProfile = useCallback(
    async (payload: UpdateProfilePayload): Promise<SafeUserDto> => {
      const res = await authApi.updateMe(payload);
      if (!res.data?.user) {
        throw new Error("Invalid profile update response from server");
      }
      if (mountedRef.current) {
        setUser(res.data.user);
      }
      return res.data.user;
    },
    []
  );

  const changePassword = useCallback(
    async (payload: ChangePasswordPayload): Promise<string> => {
      const res = await authApi.changePassword(payload);
      clearLocalSession();
      if (mountedRef.current) {
        setSessionNotice(
          res.message ||
            "Password changed successfully. Please sign in with your new password."
        );
      }
      return (
        res.message ||
        "Password changed successfully. Please sign in again."
      );
    },
    [clearLocalSession]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      isInitialized,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      logout,
      logoutAll,
      refreshSession,
      requestPasswordReset,
      resetPassword,
      verifyEmail,
      resendVerification,
      updateProfile,
      changePassword,
    }),
    [
      user,
      isLoading,
      isInitialized,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      logout,
      logoutAll,
      refreshSession,
      requestPasswordReset,
      resetPassword,
      verifyEmail,
      resendVerification,
      updateProfile,
      changePassword,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
