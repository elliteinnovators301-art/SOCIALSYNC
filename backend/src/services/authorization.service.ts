import {
  NGO_MEMBERSHIP_ROLES,
  PLATFORM_ROLES,
  USER_ROLES,
  type NgoMembershipRole,
  type PlatformRole,
  type UserRole,
} from "../constants/enums";
import {
  ALL_PERMISSIONS,
  GLOBAL_ROLE_DIRECT_PERMISSIONS,
  NGO_ROLE_DIRECT_PERMISSIONS,
  NGO_ROLE_INHERITANCE,
  NGO_ROLE_RANKS,
  PERMISSION_ALLOWED_SCOPES,
  PLATFORM_ROLE_DIRECT_PERMISSIONS,
  PLATFORM_ROLE_INHERITANCE,
  PLATFORM_ROLE_RANKS,
  PUBLIC_PERMISSIONS,
  type Permission,
} from "../constants/permissions";
import type {
  AuthorizationContext,
  AuthorizationScope,
  PermissionCheckResult,
  RoleEscalationCheckResult,
  SeparationOfDutiesResult,
} from "../types/authz.types";

const PLATFORM_ROLE_SET = new Set<string>(PLATFORM_ROLES);
const USER_ROLE_SET = new Set<string>(USER_ROLES);
const NGO_ROLE_SET = new Set<string>(NGO_MEMBERSHIP_ROLES);
const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export function isPlatformRole(role: unknown): role is PlatformRole {
  return typeof role === "string" && PLATFORM_ROLE_SET.has(role);
}

export function isGlobalUserRole(role: unknown): role is UserRole {
  return typeof role === "string" && USER_ROLE_SET.has(role);
}

export function isNgoMembershipRole(role: unknown): role is NgoMembershipRole {
  return typeof role === "string" && NGO_ROLE_SET.has(role);
}

export function isKnownPermission(permission: unknown): permission is Permission {
  return typeof permission === "string" && PERMISSION_SET.has(permission);
}

/**
 * Validates that a role inheritance graph is strictly acyclic (no self-loops
 * or multi-hop cycles) and references only defined nodes.
 */
export function validateAcyclicHierarchy<R extends string>(
  graph: Readonly<Record<R, readonly R[]>>
): void {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const state = new Map<string, number>();

  const nodes = Object.keys(graph) as R[];
  const visit = (node: string, stack: string[]): void => {
    const current = state.get(node) ?? WHITE;
    if (current === GRAY) {
      throw new Error(
        `Circular role inheritance detected: ${[...stack, node].join(" -> ")}`
      );
    }
    if (current === BLACK) return;

    state.set(node, GRAY);
    const parents = (graph as Record<string, readonly string[] | undefined>)[node];
    if (!parents) {
      throw new Error(`Unknown role node in hierarchy graph: "${node}"`);
    }
    for (const parent of parents) {
      if (!(parent in graph)) {
        throw new Error(
          `Role "${node}" inherits from undefined role "${parent}"`
        );
      }
      visit(parent, [...stack, node]);
    }
    state.set(node, BLACK);
  };

  for (const node of nodes) {
    if ((state.get(node) ?? WHITE) === WHITE) {
      visit(node, []);
    }
  }
}

// Fail fast at module load if static inheritance graphs ever introduce a cycle.
validateAcyclicHierarchy(PLATFORM_ROLE_INHERITANCE);
validateAcyclicHierarchy(NGO_ROLE_INHERITANCE);

function expandRolePermissions<R extends string>(
  role: R,
  inheritance: Readonly<Record<R, readonly R[]>>,
  directPermissions: Readonly<Record<R, readonly Permission[]>>,
  allowedScope: AuthorizationScope
): ReadonlySet<Permission> {
  const resolved = new Set<Permission>();
  const visited = new Set<R>();
  const stack: R[] = [role];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);

    for (const perm of directPermissions[current] ?? []) {
      if (PERMISSION_ALLOWED_SCOPES[perm].includes(allowedScope)) {
        resolved.add(perm);
      }
    }
    for (const inheritedRole of inheritance[current] ?? []) {
      if (!visited.has(inheritedRole)) {
        stack.push(inheritedRole);
      }
    }
  }

  return resolved;
}

const PUBLIC_PERMISSION_SET: ReadonlySet<Permission> = new Set(PUBLIC_PERMISSIONS);

/** Resolves strictly PLATFORM-scoped permissions for a platform role. */
export function resolvePlatformRolePermissions(
  role: unknown
): ReadonlySet<Permission> {
  if (!isPlatformRole(role)) {
    return new Set<Permission>();
  }
  return expandRolePermissions(
    role,
    PLATFORM_ROLE_INHERITANCE,
    PLATFORM_ROLE_DIRECT_PERMISSIONS,
    "PLATFORM"
  );
}

/**
 * Resolves strictly NGO-scoped permissions for an NGO membership role.
 * Unknown roles or platform roles return an empty set (no cross-scope bleed).
 */
export function resolveNgoRolePermissions(
  role: unknown
): ReadonlySet<Permission> {
  if (!isNgoMembershipRole(role)) {
    return new Set<Permission>();
  }
  return expandRolePermissions(
    role,
    NGO_ROLE_INHERITANCE,
    NGO_ROLE_DIRECT_PERMISSIONS,
    "NGO"
  );
}

/**
 * Resolves SELF-scoped permissions for a global account role (`users.role`).
 * Global `NGO_ADMIN` intentionally yields zero NGO-tenant permissions here;
 * NGO permissions require a server-verified `TenantContext` (Subphase 4.4B/4.4C).
 */
export function resolveSelfPermissions(role: unknown): ReadonlySet<Permission> {
  if (!isGlobalUserRole(role)) {
    return new Set<Permission>();
  }
  const resolved = new Set<Permission>();
  for (const perm of GLOBAL_ROLE_DIRECT_PERMISSIONS[role]) {
    if (PERMISSION_ALLOWED_SCOPES[perm].includes("SELF")) {
      resolved.add(perm);
    }
  }
  return resolved;
}

/**
 * Unified pure permission resolver (deny-by-default).
 * - Unknown permissions or roles are ALWAYS denied.
 * - Cross-scope checks (e.g., PLATFORM permission in NGO scope) are ALWAYS denied.
 * - NGO scope requires a server-attached `tenantContext` (never trusts client input).
 * - Never embeds or reads mutable permissions from JWT payloads.
 */
export function checkPermission(
  context: AuthorizationContext,
  permission: string,
  scope: AuthorizationScope
): PermissionCheckResult {
  if (!isKnownPermission(permission)) {
    return {
      allowed: false,
      scope,
      permission,
      reason: "unknown_permission",
      statusCode: 403,
      errorCode: "INSUFFICIENT_PERMISSION",
    };
  }

  const allowedScopes = PERMISSION_ALLOWED_SCOPES[permission];
  if (!allowedScopes.includes(scope)) {
    return {
      allowed: false,
      scope,
      permission,
      reason: "scope_mismatch",
      statusCode: 403,
      errorCode: "INSUFFICIENT_PERMISSION",
    };
  }

  if (scope === "PUBLIC") {
    const allowed = PUBLIC_PERMISSION_SET.has(permission);
    return {
      allowed,
      scope,
      permission,
      reason: allowed ? "public_allowed" : "public_denied",
      statusCode: allowed ? 200 : 403,
      ...(allowed ? {} : { errorCode: "INSUFFICIENT_PERMISSION" as const }),
    };
  }

  const actor = context.actor;
  if (!actor) {
    return {
      allowed: false,
      scope,
      permission,
      reason: "unauthenticated",
      statusCode: 401,
      errorCode: "UNAUTHENTICATED",
    };
  }

  if (!isGlobalUserRole(actor.role)) {
    return {
      allowed: false,
      scope,
      permission,
      reason: "unknown_global_role",
      statusCode: 403,
      errorCode: "INSUFFICIENT_PERMISSION",
    };
  }

  if (scope === "SELF") {
    const selfPerms = resolveSelfPermissions(actor.role);
    const allowed =
      selfPerms.has(permission) || PUBLIC_PERMISSION_SET.has(permission);
    return {
      allowed,
      scope,
      permission,
      reason: allowed ? "self_permission_granted" : "self_permission_denied",
      statusCode: allowed ? 200 : 403,
      ...(allowed ? {} : { errorCode: "INSUFFICIENT_PERMISSION" as const }),
    };
  }

  if (scope === "PLATFORM") {
    const platformPerms = resolvePlatformRolePermissions(actor.role);
    const allowed =
      platformPerms.has(permission) || PUBLIC_PERMISSION_SET.has(permission);
    return {
      allowed,
      scope,
      permission,
      reason: allowed
        ? "platform_permission_granted"
        : "platform_permission_denied",
      statusCode: allowed ? 200 : 403,
      ...(allowed ? {} : { errorCode: "INSUFFICIENT_PERMISSION" as const }),
    };
  }

  // scope === "NGO"
  const tenantContext = context.tenantContext;
  if (!tenantContext) {
    return {
      allowed: false,
      scope,
      permission,
      reason: "missing_tenant_context",
      statusCode: 403,
      errorCode: "TENANT_CONTEXT_REQUIRED",
    };
  }

  if (!isNgoMembershipRole(tenantContext.tenantRole)) {
    return {
      allowed: false,
      scope,
      permission,
      reason: "unknown_ngo_role",
      statusCode: 403,
      errorCode: "INSUFFICIENT_PERMISSION",
    };
  }

  // Always re-resolve against canonical code-defined role permissions rather
  // than blindly trusting any mutated Set.
  const rolePermissions = resolveNgoRolePermissions(tenantContext.tenantRole);
  const allowed =
    (rolePermissions.has(permission) &&
      tenantContext.permissions.has(permission)) ||
    PUBLIC_PERMISSION_SET.has(permission);

  return {
    allowed,
    scope,
    permission,
    reason: allowed ? "ngo_permission_granted" : "ngo_permission_denied",
    statusCode: allowed ? 200 : 403,
    ...(allowed ? {} : { errorCode: "INSUFFICIENT_PERMISSION" as const }),
  };
}

/** Prevents unauthorized platform role assignment & self-promotion. */
export function canAssignPlatformRole(input: {
  actorRole: unknown;
  actorUserId: string;
  targetUserId: string;
  targetCurrentRole: unknown;
  targetNewRole: unknown;
}): RoleEscalationCheckResult {
  if (input.actorRole !== "PLATFORM_ADMIN") {
    return { allowed: false, reason: "requires_platform_admin" };
  }
  if (input.actorUserId === input.targetUserId) {
    return { allowed: false, reason: "self_role_modification_forbidden" };
  }
  if (
    !isGlobalUserRole(input.targetCurrentRole) ||
    !isGlobalUserRole(input.targetNewRole)
  ) {
    return { allowed: false, reason: "unknown_role" };
  }
  return { allowed: true, reason: "allowed" };
}

/** Prevents MODERATOR from suspending/deactivating PLATFORM_ADMIN or self. */
export function canManagePlatformUserStatus(input: {
  actorRole: unknown;
  actorUserId: string;
  targetUserId: string;
  targetCurrentRole: unknown;
}): RoleEscalationCheckResult {
  if (!isPlatformRole(input.actorRole)) {
    return { allowed: false, reason: "requires_platform_role" };
  }
  if (input.actorUserId === input.targetUserId) {
    return { allowed: false, reason: "self_status_modification_forbidden" };
  }
  if (!isGlobalUserRole(input.targetCurrentRole)) {
    return { allowed: false, reason: "unknown_target_role" };
  }
  if (isPlatformRole(input.targetCurrentRole)) {
    const actorRank = PLATFORM_ROLE_RANKS[input.actorRole];
    const targetRank = PLATFORM_ROLE_RANKS[input.targetCurrentRole];
    if (actorRank <= targetRank) {
      return { allowed: false, reason: "insufficient_platform_rank" };
    }
  }
  return { allowed: true, reason: "allowed" };
}

/**
 * Enforces strict NGO tenant rank ceiling, self-modification prohibition, and
 * non-invitable NGO_OWNER invariant.
 */
export function canManageNgoMembership(input: {
  actorTenantRole: unknown;
  actorUserId: string;
  targetUserId?: string;
  targetCurrentRole?: unknown;
  targetNewRole?: unknown;
  action: "INVITE" | "UPDATE_ROLE" | "REMOVE" | "TRANSFER_OWNERSHIP";
}): RoleEscalationCheckResult {
  if (!isNgoMembershipRole(input.actorTenantRole)) {
    return { allowed: false, reason: "unknown_actor_tenant_role" };
  }
  const actorRank = NGO_ROLE_RANKS[input.actorTenantRole];

  if (input.targetUserId && input.actorUserId === input.targetUserId) {
    return { allowed: false, reason: "self_membership_modification_forbidden" };
  }

  if (input.action === "TRANSFER_OWNERSHIP") {
    if (input.actorTenantRole !== "NGO_OWNER") {
      return { allowed: false, reason: "requires_ngo_owner" };
    }
    if (!input.targetUserId) {
      return { allowed: false, reason: "target_user_required" };
    }
    if (input.targetCurrentRole !== "NGO_ADMIN") {
      return {
        allowed: false,
        reason: "ownership_transfer_requires_active_ngo_admin",
      };
    }
    return { allowed: true, reason: "allowed" };
  }

  if (input.action === "INVITE") {
    if (!isNgoMembershipRole(input.targetNewRole)) {
      return { allowed: false, reason: "unknown_target_role" };
    }
    if (input.targetNewRole === "NGO_OWNER") {
      return { allowed: false, reason: "ngo_owner_cannot_be_invited" };
    }
    if (actorRank <= NGO_ROLE_RANKS[input.targetNewRole]) {
      return { allowed: false, reason: "insufficient_tenant_rank" };
    }
    return { allowed: true, reason: "allowed" };
  }

  if (input.action === "REMOVE") {
    if (!isNgoMembershipRole(input.targetCurrentRole)) {
      return { allowed: false, reason: "unknown_target_current_role" };
    }
    if (actorRank <= NGO_ROLE_RANKS[input.targetCurrentRole]) {
      return { allowed: false, reason: "insufficient_tenant_rank" };
    }
    return { allowed: true, reason: "allowed" };
  }

  // UPDATE_ROLE
  if (
    !isNgoMembershipRole(input.targetCurrentRole) ||
    !isNgoMembershipRole(input.targetNewRole)
  ) {
    return { allowed: false, reason: "unknown_role" };
  }
  if (input.targetNewRole === "NGO_OWNER") {
    return { allowed: false, reason: "use_ownership_transfer_for_ngo_owner" };
  }
  if (
    actorRank <= NGO_ROLE_RANKS[input.targetCurrentRole] ||
    actorRank <= NGO_ROLE_RANKS[input.targetNewRole]
  ) {
    return { allowed: false, reason: "insufficient_tenant_rank" };
  }
  return { allowed: true, reason: "allowed" };
}

/**
 * Separation-of-duties guard preventing actors from approving, verifying,
 * or moderating records they themselves created or submitted.
 */
export function evaluateSeparationOfDuties(input: {
  actorUserId: string;
  resourceOwnerOrSubmitterId: string;
  action:
    | "VERIFY_NGO"
    | "MODERATE_CAMPAIGN"
    | "VERIFY_EXPENSE"
    | "VERIFY_IMPACT_REPORT"
    | "VERIFY_FULFILLMENT";
}): SeparationOfDutiesResult {
  if (!input.actorUserId || !input.resourceOwnerOrSubmitterId) {
    return { allowed: false, reason: "missing_actor_or_submitter_id" };
  }
  if (input.actorUserId === input.resourceOwnerOrSubmitterId) {
    return { allowed: false, reason: `self_action_forbidden:${input.action}` };
  }
  return { allowed: true, reason: "allowed" };
}
