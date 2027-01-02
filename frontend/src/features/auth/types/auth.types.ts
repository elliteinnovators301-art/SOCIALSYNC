export type UserRole =
  | "PLATFORM_ADMIN"
  | "MODERATOR"
  | "NGO_ADMIN"
  | "DONOR"
  | "VOLUNTEER";

export type AccountStatus =
  | "ACTIVE"
  | "PENDING_VERIFICATION"
  | "SUSPENDED"
  | "DEACTIVATED";

export interface SafeUserDto {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  phone?: string;
  avatarUrl?: string;
  location?: {
    city?: string;
    state?: string;
    country?: string;
  };
  lastLoginAt?: string;
  createdAt?: string;
}

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: string;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
  acceptTerms: boolean;
}

export interface RegisterResponseData {
  user: SafeUserDto;
  emailDelivery: EmailDeliveryResult;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface AuthSessionData {
  user: SafeUserDto;
  accessToken: string;
  expiresIn: string;
  csrfToken: string;
}

export interface ResetPasswordPayload {
  token: string;
  newPassword: string;
}

export interface UpdateProfilePayload {
  fullName?: string;
  phone?: string | null;
  avatarUrl?: string | null;
  location?: {
    city?: string;
    state?: string;
    country?: string;
  };
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface LogoutResult {
  serverRevoked: boolean;
  errorMessage?: string;
}

export interface AuthContextValue {
  user: SafeUserDto | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isInitialized: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (payload: LoginPayload) => Promise<SafeUserDto>;
  register: (payload: RegisterPayload) => Promise<RegisterResponseData>;
  logout: () => Promise<LogoutResult>;
  logoutAll: () => Promise<LogoutResult>;
  refreshSession: () => Promise<boolean>;
  requestPasswordReset: (email: string) => Promise<string>;
  resetPassword: (payload: ResetPasswordPayload) => Promise<string>;
  verifyEmail: (token: string) => Promise<string>;
  resendVerification: (email: string) => Promise<string>;
  updateProfile?: (payload: UpdateProfilePayload) => Promise<SafeUserDto>;
  changePassword?: (payload: ChangePasswordPayload) => Promise<string>;
}
