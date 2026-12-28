import type { AccountStatus, UserRole } from "../constants/enums";

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  tokenVersion: number;
  tokenId: string;
}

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
  lastLoginAt?: Date;
  createdAt?: Date;
}

export interface AccessTokenPayload {
  sub: string;
  jti: string;
  ver: number;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}
