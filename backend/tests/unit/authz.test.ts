import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  NGO_MEMBERSHIP_ROLES,
  PLATFORM_ROLES,
  USER_ROLES,
  type NgoMembershipRole,
  type UserRole,
} from "../../src/constants/enums";
import {
  ALL_PERMISSIONS,
  NGO_ROLE_INHERITANCE,
  PERMISSION_ALLOWED_SCOPES,
  PERMISSIONS,
  PLATFORM_ROLE_INHERITANCE,
} from "../../src/constants/permissions";
import {
  canAssignPlatformRole,
  canManageNgoMembership,
  canManagePlatformUserStatus,
  checkPermission,
  evaluateSeparationOfDuties,
  resolveNgoRolePermissions,
  resolvePlatformRolePermissions,
  resolveSelfPermissions,
  validateAcyclicHierarchy,
} from "../../src/services/authorization.service";
import type { AuthenticatedUser } from "../../src/types/auth.types";
import type { TenantContext } from "../../src/types/authz.types";
import {
  maskAnonymousContribution,
  maskAnonymousDonation,
} from "../../src/utils/fieldMasking";
import {
  isValidObjectIdString,
  withDualTenantFilter,
  withTenantFilter,
} from "../../src/utils/tenantQuery";

function makeActor(role: UserRole, id = "user-1"): AuthenticatedUser {
  return {
    id,
    email: `${id}@example.org`,
    fullName: "Test User",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 0,
    tokenId: "jti-test",
  };
}

function makeTenantContext(
  tenantRole: NgoMembershipRole,
  ngoProfileId = "64b7f8c2e1b0a12345678901"
): TenantContext {
  return {
    ngoProfileId,
    verificationStatus: "VERIFIED",
    membershipId: "64b7f8c2e1b0a12345678999",
    tenantRole,
    membershipVersion: 1,
    permissions: resolveNgoRolePermissions(tenantRole),
  };
}

describe("Subphase 4.4A — Catalog & Role Hierarchy Integrity", () => {
  it("uses strict resource:action format with no wildcards and valid allowed scopes", () => {
    expect(ALL_PERMISSIONS.length).toBeGreaterThan(30);
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);

    for (const perm of ALL_PERMISSIONS) {
      expect(perm).toMatch(/^[a-z_]+:[a-z_]+$/);
      expect(perm).not.toContain("*");
      expect(PERMISSION_ALLOWED_SCOPES[perm].length).toBeGreaterThan(0);
    }

    // Platform and NGO role constants stay cleanly separated.
    expect(USER_ROLES).toContain("PLATFORM_ADMIN");
    expect(USER_ROLES).toContain("MODERATOR");
    expect(USER_ROLES).toContain("NGO_ADMIN");
    expect(USER_ROLES).toContain("DONOR");
    expect(USER_ROLES).toContain("VOLUNTEER");
    expect(USER_ROLES).not.toContain("NGO_OWNER");
    expect(NGO_MEMBERSHIP_ROLES).toContain("NGO_OWNER");
    expect(NGO_MEMBERSHIP_ROLES).toContain("CAMPAIGN_MANAGER");
    expect(NGO_MEMBERSHIP_ROLES).toContain("FINANCE_MANAGER");
    expect(NGO_MEMBERSHIP_ROLES).toContain("COORDINATOR");
    expect(PLATFORM_ROLES).not.toContain("DONOR");
  });

  it("validates built-in role hierarchies are acyclic and detects cycles/self-loops/missing targets", () => {
    expect(() => validateAcyclicHierarchy(PLATFORM_ROLE_INHERITANCE)).not.toThrow();
    expect(() => validateAcyclicHierarchy(NGO_ROLE_INHERITANCE)).not.toThrow();

    expect(() =>
      validateAcyclicHierarchy({ A: ["A"] } as Record<string, readonly string[]>)
    ).toThrow(/Circular role inheritance/);

    expect(() =>
      validateAcyclicHierarchy({
        A: ["B"],
        B: ["C"],
        C: ["A"],
      } as Record<string, readonly string[]>)
    ).toThrow(/Circular role inheritance/);

    expect(() =>
      validateAcyclicHierarchy({ A: ["MISSING"] } as Record<
        string,
        readonly string[]
      >)
    ).toThrow(/undefined role/);
  });

  it("resolves intra-scope inheritance properly and keeps sibling NGO roles isolated", () => {
    const modPerms = resolvePlatformRolePermissions("MODERATOR");
    const adminPerms = resolvePlatformRolePermissions("PLATFORM_ADMIN");

    for (const p of modPerms) {
      expect(adminPerms.has(p)).toBe(true);
    }
    expect(adminPerms.has(PERMISSIONS.USER_ASSIGN_PLATFORM_ROLE)).toBe(true);
    expect(adminPerms.has(PERMISSIONS.DONATION_READ_ANONYMOUS_IDENTITY)).toBe(true);
    expect(modPerms.has(PERMISSIONS.USER_ASSIGN_PLATFORM_ROLE)).toBe(false);
    expect(modPerms.has(PERMISSIONS.DONATION_READ_ANONYMOUS_IDENTITY)).toBe(false);

    // PLATFORM_ADMIN and MODERATOR must NOT inherit NGO authoring mutations
    expect(adminPerms.has(PERMISSIONS.CAMPAIGN_CREATE)).toBe(false);
    expect(adminPerms.has(PERMISSIONS.EXPENSE_CREATE)).toBe(false);
    expect(adminPerms.has(PERMISSIONS.INVITATION_CREATE)).toBe(false);

    const campMgr = resolveNgoRolePermissions("CAMPAIGN_MANAGER");
    const finMgr = resolveNgoRolePermissions("FINANCE_MANAGER");
    const coord = resolveNgoRolePermissions("COORDINATOR");
    const ngoAdmin = resolveNgoRolePermissions("NGO_ADMIN");
    const ngoOwner = resolveNgoRolePermissions("NGO_OWNER");

    // Sibling isolation
    expect(campMgr.has(PERMISSIONS.CAMPAIGN_CREATE)).toBe(true);
    expect(campMgr.has(PERMISSIONS.EXPENSE_CREATE)).toBe(false);
    expect(campMgr.has(PERMISSIONS.ATTENDANCE_RECORD_TENANT)).toBe(false);

    expect(finMgr.has(PERMISSIONS.EXPENSE_CREATE)).toBe(true);
    expect(finMgr.has(PERMISSIONS.DONATION_READ_TENANT)).toBe(true);
    expect(finMgr.has(PERMISSIONS.CAMPAIGN_CREATE)).toBe(false);
    expect(finMgr.has(PERMISSIONS.ATTENDANCE_RECORD_TENANT)).toBe(false);

    expect(coord.has(PERMISSIONS.OPPORTUNITY_MANAGE_TENANT)).toBe(true);
    expect(coord.has(PERMISSIONS.RESOURCE_REQUEST_CREATE)).toBe(true);
    expect(coord.has(PERMISSIONS.EXPENSE_VOID)).toBe(false);
    expect(coord.has(PERMISSIONS.CAMPAIGN_CREATE)).toBe(false);

    // NGO_ADMIN inherits all three specialist roles + member/invite mgmt
    for (const p of [...campMgr, ...finMgr, ...coord]) {
      expect(ngoAdmin.has(p)).toBe(true);
    }
    expect(ngoAdmin.has(PERMISSIONS.INVITATION_CREATE)).toBe(true);
    expect(ngoAdmin.has(PERMISSIONS.NGO_ARCHIVE)).toBe(false);
    expect(ngoAdmin.has(PERMISSIONS.MEMBER_TRANSFER_OWNERSHIP)).toBe(false);

    // NGO_OWNER inherits NGO_ADMIN + archive & ownership transfer
    for (const p of ngoAdmin) {
      expect(ngoOwner.has(p)).toBe(true);
    }
    expect(ngoOwner.has(PERMISSIONS.NGO_ARCHIVE)).toBe(true);
    expect(ngoOwner.has(PERMISSIONS.MEMBER_TRANSFER_OWNERSHIP)).toBe(true);
  });
});

describe("Subphase 4.4A — Pure Permission Resolver (Deny-by-Default & Scope Separation)", () => {
  it("grants PUBLIC catalog read without auth and denies protected scopes with 401", () => {
    expect(
      checkPermission({}, PERMISSIONS.CAMPAIGN_READ_PUBLIC, "PUBLIC")
    ).toMatchObject({ allowed: true, statusCode: 200 });

    expect(
      checkPermission({}, PERMISSIONS.AUDIT_READ_PLATFORM, "PUBLIC")
    ).toMatchObject({ allowed: false, statusCode: 403 });

    expect(
      checkPermission({}, PERMISSIONS.DONATION_CREATE, "SELF")
    ).toMatchObject({
      allowed: false,
      statusCode: 401,
      errorCode: "UNAUTHENTICATED",
    });

    expect(
      checkPermission({}, PERMISSIONS.AUDIT_READ_PLATFORM, "PLATFORM")
    ).toMatchObject({
      allowed: false,
      statusCode: 401,
      errorCode: "UNAUTHENTICATED",
    });

    expect(
      checkPermission({}, PERMISSIONS.CAMPAIGN_CREATE, "NGO")
    ).toMatchObject({
      allowed: false,
      statusCode: 401,
      errorCode: "UNAUTHENTICATED",
    });
  });

  it("denies unknown roles and unknown permissions by default", () => {
    expect(resolvePlatformRolePermissions("SUPERUSER").size).toBe(0);
    expect(resolveNgoRolePermissions("MEMBER").size).toBe(0);
    expect(resolveNgoRolePermissions("PLATFORM_ADMIN").size).toBe(0);
    expect(resolveSelfPermissions("UNKNOWN").size).toBe(0);

    expect(
      checkPermission(
        { actor: makeActor("PLATFORM_ADMIN") },
        "system:nuke_everything",
        "PLATFORM"
      )
    ).toMatchObject({
      allowed: false,
      reason: "unknown_permission",
      statusCode: 403,
    });

    expect(
      checkPermission(
        {
          actor: {
            ...makeActor("DONOR"),
            role: "FABRICATED_ROLE" as UserRole,
          },
        },
        PERMISSIONS.USER_READ_SELF,
        "SELF"
      )
    ).toMatchObject({
      allowed: false,
      reason: "unknown_global_role",
      statusCode: 403,
    });
  });

  it("prevents cross-scope permission grants (global NGO_ADMIN != tenant membership)", () => {
    // Global users.role === "NGO_ADMIN" WITHOUT tenantContext must be denied.
    expect(
      checkPermission(
        { actor: makeActor("NGO_ADMIN") },
        PERMISSIONS.CAMPAIGN_CREATE,
        "NGO"
      )
    ).toMatchObject({
      allowed: false,
      reason: "missing_tenant_context",
      statusCode: 403,
      errorCode: "TENANT_CONTEXT_REQUIRED",
    });

    // Evaluating platform-only permission in NGO scope denied.
    expect(
      checkPermission(
        {
          actor: makeActor("PLATFORM_ADMIN"),
          tenantContext: makeTenantContext("NGO_OWNER"),
        },
        PERMISSIONS.USER_ASSIGN_PLATFORM_ROLE,
        "NGO"
      )
    ).toMatchObject({
      allowed: false,
      reason: "scope_mismatch",
      statusCode: 403,
    });

    // Evaluating NGO-only permission in PLATFORM scope denied.
    expect(
      checkPermission(
        { actor: makeActor("PLATFORM_ADMIN") },
        PERMISSIONS.CAMPAIGN_CREATE,
        "PLATFORM"
      )
    ).toMatchObject({
      allowed: false,
      reason: "scope_mismatch",
      statusCode: 403,
    });

    // Valid server-verified tenant context grants expected NGO permission.
    expect(
      checkPermission(
        {
          actor: makeActor("DONOR"),
          tenantContext: makeTenantContext("CAMPAIGN_MANAGER"),
        },
        PERMISSIONS.CAMPAIGN_CREATE,
        "NGO"
      )
    ).toMatchObject({ allowed: true, statusCode: 200 });

    // Tampered tenantContext.permissions Set containing extra permission is STILL denied.
    const tamperedCtx: TenantContext = {
      ...makeTenantContext("COORDINATOR"),
      permissions: new Set<typeof PERMISSIONS[keyof typeof PERMISSIONS]>([
        ...resolveNgoRolePermissions("COORDINATOR"),
        PERMISSIONS.EXPENSE_VOID,
      ]),
    };
    expect(
      checkPermission(
        { actor: makeActor("DONOR"), tenantContext: tamperedCtx },
        PERMISSIONS.EXPENSE_VOID,
        "NGO"
      )
    ).toMatchObject({ allowed: false, statusCode: 403 });
  });

  it("enforces role-specific SELF permissions for DONOR and VOLUNTEER", () => {
    const donor = makeActor("DONOR");
    const volunteer = makeActor("VOLUNTEER");

    expect(
      checkPermission({ actor: donor }, PERMISSIONS.DONATION_CREATE, "SELF")
        .allowed
    ).toBe(true);
    expect(
      checkPermission(
        { actor: donor },
        PERMISSIONS.VOLUNTEER_PROFILE_MANAGE_SELF,
        "SELF"
      ).allowed
    ).toBe(false);

    expect(
      checkPermission(
        { actor: volunteer },
        PERMISSIONS.REGISTRATION_CREATE_SELF,
        "SELF"
      ).allowed
    ).toBe(true);
    expect(
      checkPermission({ actor: volunteer }, PERMISSIONS.DONATION_CREATE, "SELF")
        .allowed
    ).toBe(false);
  });
});

describe("Subphase 4.4A — Privilege Escalation & Separation of Duties", () => {
  it("blocks unauthorized platform role assignment, self-promotion, and rank violations", () => {
    expect(
      canAssignPlatformRole({
        actorRole: "MODERATOR",
        actorUserId: "mod-1",
        targetUserId: "u-2",
        targetCurrentRole: "DONOR",
        targetNewRole: "PLATFORM_ADMIN",
      }).allowed
    ).toBe(false);

    expect(
      canAssignPlatformRole({
        actorRole: "PLATFORM_ADMIN",
        actorUserId: "admin-1",
        targetUserId: "admin-1",
        targetCurrentRole: "PLATFORM_ADMIN",
        targetNewRole: "DONOR",
      }).allowed
    ).toBe(false);

    expect(
      canAssignPlatformRole({
        actorRole: "PLATFORM_ADMIN",
        actorUserId: "admin-1",
        targetUserId: "u-2",
        targetCurrentRole: "DONOR",
        targetNewRole: "MODERATOR",
      }).allowed
    ).toBe(true);

    // MODERATOR cannot suspend PLATFORM_ADMIN or another MODERATOR
    expect(
      canManagePlatformUserStatus({
        actorRole: "MODERATOR",
        actorUserId: "mod-1",
        targetUserId: "admin-1",
        targetCurrentRole: "PLATFORM_ADMIN",
      }).allowed
    ).toBe(false);
    expect(
      canManagePlatformUserStatus({
        actorRole: "MODERATOR",
        actorUserId: "mod-1",
        targetUserId: "mod-2",
        targetCurrentRole: "MODERATOR",
      }).allowed
    ).toBe(false);
    expect(
      canManagePlatformUserStatus({
        actorRole: "MODERATOR",
        actorUserId: "mod-1",
        targetUserId: "u-2",
        targetCurrentRole: "DONOR",
      }).allowed
    ).toBe(true);
    expect(
      canManagePlatformUserStatus({
        actorRole: "PLATFORM_ADMIN",
        actorUserId: "admin-1",
        targetUserId: "mod-1",
        targetCurrentRole: "MODERATOR",
      }).allowed
    ).toBe(true);
  });

  it("enforces NGO membership rank ceilings, forbids inviting NGO_OWNER, and restricts ownership transfer", () => {
    // NGO_ADMIN can invite specialists, NOT another NGO_ADMIN or NGO_OWNER
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_ADMIN",
        actorUserId: "a-1",
        targetNewRole: "CAMPAIGN_MANAGER",
        action: "INVITE",
      }).allowed
    ).toBe(true);
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_ADMIN",
        actorUserId: "a-1",
        targetNewRole: "NGO_ADMIN",
        action: "INVITE",
      }).allowed
    ).toBe(false);
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_OWNER",
        actorUserId: "o-1",
        targetNewRole: "NGO_OWNER",
        action: "INVITE",
      }).allowed
    ).toBe(false);

    // Self-demotion/removal forbidden
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_OWNER",
        actorUserId: "o-1",
        targetUserId: "o-1",
        targetCurrentRole: "NGO_OWNER",
        targetNewRole: "COORDINATOR",
        action: "UPDATE_ROLE",
      }).allowed
    ).toBe(false);

    // Ownership transfer allowed only from NGO_OWNER -> active NGO_ADMIN
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_ADMIN",
        actorUserId: "a-1",
        targetUserId: "a-2",
        targetCurrentRole: "NGO_ADMIN",
        action: "TRANSFER_OWNERSHIP",
      }).allowed
    ).toBe(false);
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_OWNER",
        actorUserId: "o-1",
        targetUserId: "c-1",
        targetCurrentRole: "COORDINATOR",
        action: "TRANSFER_OWNERSHIP",
      }).allowed
    ).toBe(false);
    expect(
      canManageNgoMembership({
        actorTenantRole: "NGO_OWNER",
        actorUserId: "o-1",
        targetUserId: "a-1",
        targetCurrentRole: "NGO_ADMIN",
        action: "TRANSFER_OWNERSHIP",
      }).allowed
    ).toBe(true);
  });

  it("enforces separation of duties on approvals and verifications", () => {
    expect(
      evaluateSeparationOfDuties({
        actorUserId: "u-1",
        resourceOwnerOrSubmitterId: "u-1",
        action: "VERIFY_NGO",
      })
    ).toEqual({ allowed: false, reason: "self_action_forbidden:VERIFY_NGO" });

    expect(
      evaluateSeparationOfDuties({
        actorUserId: "mod-1",
        resourceOwnerOrSubmitterId: "u-1",
        action: "MODERATE_CAMPAIGN",
      })
    ).toEqual({ allowed: true, reason: "allowed" });
  });
});

describe("Subphase 4.4A — Tenant Query & Field Masking Helpers", () => {
  it("prevents caller filter objects from overriding ngoProfileId", () => {
    const myNgo = new Types.ObjectId("64b7f8c2e1b0a12345678901");
    const evilNgo = new Types.ObjectId("64b7f8c2e1b0a123456789ff");

    const scoped = withTenantFilter(
      { ngoProfileId: myNgo },
      { status: "ACTIVE", ngoProfileId: evilNgo }
    );
    expect(scoped.ngoProfileId.equals(myNgo)).toBe(true);
    expect(scoped.status).toBe("ACTIVE");

    const dual = withDualTenantFilter(
      { ngoProfileId: myNgo },
      "sourceNgoProfileId",
      "receivingNgoProfileId",
      { status: "DELIVERED" }
    );
    expect(dual.$and[0]).toEqual({
      $or: [
        { sourceNgoProfileId: myNgo },
        { receivingNgoProfileId: myNgo },
      ],
    });
    expect(dual.$and[1]).toEqual({ status: "DELIVERED" });

    expect(isValidObjectIdString(myNgo.toHexString())).toBe(true);
    expect(isValidObjectIdString("not-an-objectid")).toBe(false);
    expect(isValidObjectIdString({ $ne: null })).toBe(false);
  });

  it("masks anonymous donor and contributor identities except for self or PLATFORM_ADMIN", () => {
    const donation = {
      _id: "d-1",
      amountMinor: 50000,
      isAnonymous: true,
      donorUserId: "donor-1",
      donorName: "Asha",
      donorEmail: "asha@example.org",
    };

    const tenantView = maskAnonymousDonation(donation, {
      actor: makeActor("NGO_ADMIN", "ngo-user-1"),
      tenantContext: makeTenantContext("FINANCE_MANAGER"),
    });
    expect(tenantView.isIdentityMasked).toBe(true);
    expect(tenantView.donorName).toBe("Anonymous Donor");
    expect(tenantView.donorUserId).toBeUndefined();
    expect(tenantView.donorEmail).toBeUndefined();

    const selfView = maskAnonymousDonation(donation, {
      actor: makeActor("DONOR", "donor-1"),
    });
    expect(selfView.isIdentityMasked).toBe(false);
    expect(selfView.donorName).toBe("Asha");

    const modView = maskAnonymousDonation(donation, {
      actor: makeActor("MODERATOR", "mod-1"),
    });
    expect(modView.isIdentityMasked).toBe(true);

    const adminView = maskAnonymousDonation(donation, {
      actor: makeActor("PLATFORM_ADMIN", "pa-1"),
    });
    expect(adminView.isIdentityMasked).toBe(false);

    const contribution = maskAnonymousContribution(
      {
        _id: "c-1",
        isAnonymous: true,
        contributorUserId: "donor-1",
        contributorName: "Asha",
        contributorEmail: "asha@example.org",
      },
      { actor: makeActor("DONOR", "other-user") }
    );
    expect(contribution.isIdentityMasked).toBe(true);
    expect(contribution.contributorName).toBe("Anonymous Contributor");
    expect(contribution.contributorUserId).toBeUndefined();
  });
});
