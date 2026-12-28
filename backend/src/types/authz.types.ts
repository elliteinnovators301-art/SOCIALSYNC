import type { Types } from "mongoose";
import type {
  NgoMembershipRole,
  PlatformRole,
  UserRole,
  VerificationStatus,
} from "../constants/enums";
import type { Permission } from "../constants/permissions";
import type { AuthenticatedUser } from "./auth.types";

/**
 * Authorization scopes are strictly separated to prevent cross-scope
 * privilege escalation (e.g., global NGO_ADMIN never implies membership in any
 * NGO tenant; PLATFORM_ADMIN never silently inherits NGO authoring rights).
 */
export const AUTHORIZATION_SCOPES = [
  "PLATFORM",
  "NGO",
  "SELF",
  "PUBLIC",
] as const;
export type AuthorizationScope = (typeof AUTHORIZATION_SCOPES)[number];

/** Canonical compile-time tenant boundary passed into repository queries. */
export interface TenantScope {
  readonly ngoProfileId: Types.ObjectId;
}

/** Explicit, auditable cross-tenant scope reserved for platform roles. */
export interface PlatformAuditScope {
  readonly mode: "PLATFORM_CROSS_TENANT";
  readonly actorUserId: string;
  readonly actorRole: PlatformRole;
  readonly reason: string;
}

/**
 * Immutable server-resolved NGO membership context.
 * Will be populated exclusively by trusted server-side membership resolution
 * in Subphase 4.4B/4.4C — NEVER from client headers, body, or query params.
 */
export interface TenantContext {
  readonly ngoProfileId: string;
  readonly verificationStatus: VerificationStatus;
  readonly membershipId: string;
  readonly tenantRole: NgoMembershipRole;
  readonly membershipVersion: number;
  readonly permissions: ReadonlySet<Permission>;
}

/** Inputs consumed by the pure RBAC permission resolver. */
export interface AuthorizationContext {
  readonly actor?: AuthenticatedUser;
  readonly tenantContext?: TenantContext;
}

export interface PermissionCheckResult {
  readonly allowed: boolean;
  readonly scope: AuthorizationScope;
  readonly permission: string;
  readonly reason: string;
  readonly statusCode: 200 | 401 | 403;
  readonly errorCode?:
    | "UNAUTHENTICATED"
    | "INSUFFICIENT_PERMISSION"
    | "TENANT_CONTEXT_REQUIRED";
}

export interface RoleEscalationCheckResult {
  readonly allowed: boolean;
  readonly reason: string;
}

export interface SeparationOfDutiesResult {
  readonly allowed: boolean;
  readonly reason: string;
}

export interface RoleMetadata {
  readonly platformRole?: PlatformRole;
  readonly globalRole?: UserRole;
  readonly ngoRole?: NgoMembershipRole;
}
