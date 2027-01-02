import type {
  AuthSessionData,
  ChangePasswordPayload,
  LoginPayload,
  RegisterPayload,
  RegisterResponseData,
  ResetPasswordPayload,
  SafeUserDto,
  UpdateProfilePayload,
} from "@/features/auth/types/auth.types";
import { apiRequest, type ApiSuccessEnvelope } from "./api-client";

/**
 * Exact wrappers around existing backend `/api/v1/auth/*` endpoints.
 * Never invents endpoints, never stores refresh tokens, never logs secrets.
 */
export const authApi = {
  register(
    payload: RegisterPayload
  ): Promise<ApiSuccessEnvelope<RegisterResponseData>> {
    return apiRequest<RegisterResponseData>("/auth/register", {
      method: "POST",
      body: payload,
      retryOnUnauthorized: false,
    });
  },

  login(payload: LoginPayload): Promise<ApiSuccessEnvelope<AuthSessionData>> {
    return apiRequest<AuthSessionData>("/auth/login", {
      method: "POST",
      body: payload,
      retryOnUnauthorized: false,
    });
  },

  refresh(): Promise<ApiSuccessEnvelope<AuthSessionData>> {
    return apiRequest<AuthSessionData>("/auth/refresh", {
      method: "POST",
      includeCsrf: true,
      retryOnUnauthorized: false,
    });
  },

  logout(): Promise<ApiSuccessEnvelope<{ loggedOut: boolean }>> {
    return apiRequest<{ loggedOut: boolean }>("/auth/logout", {
      method: "POST",
      includeCsrf: true,
      retryOnUnauthorized: false,
    });
  },

  logoutAll(): Promise<ApiSuccessEnvelope<{ revokedAll: boolean }>> {
    return apiRequest<{ revokedAll: boolean }>("/auth/logout-all", {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
    });
  },

  forgotPassword(email: string): Promise<ApiSuccessEnvelope<undefined>> {
    return apiRequest<undefined>("/auth/forgot-password", {
      method: "POST",
      body: { email },
      retryOnUnauthorized: false,
    });
  },

  resetPassword(
    payload: ResetPasswordPayload
  ): Promise<ApiSuccessEnvelope<undefined>> {
    return apiRequest<undefined>("/auth/reset-password", {
      method: "POST",
      body: payload,
      retryOnUnauthorized: false,
    });
  },

  verifyEmail(token: string): Promise<ApiSuccessEnvelope<undefined>> {
    return apiRequest<undefined>("/auth/verify-email", {
      method: "POST",
      body: { token },
      retryOnUnauthorized: false,
    });
  },

  resendVerification(email: string): Promise<ApiSuccessEnvelope<undefined>> {
    return apiRequest<undefined>("/auth/resend-verification", {
      method: "POST",
      body: { email },
      retryOnUnauthorized: false,
    });
  },

  getMe(): Promise<ApiSuccessEnvelope<{ user: SafeUserDto }>> {
    return apiRequest<{ user: SafeUserDto }>("/auth/me", {
      method: "GET",
      withAuth: true,
    });
  },

  updateMe(
    payload: UpdateProfilePayload
  ): Promise<ApiSuccessEnvelope<{ user: SafeUserDto }>> {
    return apiRequest<{ user: SafeUserDto }>("/auth/me", {
      method: "PATCH",
      body: payload,
      withAuth: true,
      retryOnUnauthorized: false,
    });
  },

  changePassword(
    payload: ChangePasswordPayload
  ): Promise<ApiSuccessEnvelope<undefined>> {
    return apiRequest<undefined>("/auth/change-password", {
      method: "POST",
      body: payload,
      withAuth: true,
      retryOnUnauthorized: false,
    });
  },
};
