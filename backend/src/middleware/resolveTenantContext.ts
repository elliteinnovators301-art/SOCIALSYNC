import type { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";
import type {
  MembershipStatus,
  NgoMembershipRole,
  VerificationStatus,
} from "../constants/enums";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import type { Permission } from "../constants/permissions";
import { NGOMembership } from "../models/NGOMembership";
import { NGOProfile } from "../models/NGOProfile";
import {
  isNgoMembershipRole,
  resolveNgoRolePermissions,
} from "../services/authorization.service";
import type { TenantContext } from "../types/authz.types";
import { ApiError } from "../utils/ApiError";
import { isValidObjectIdString } from "../utils/tenantQuery";

export interface ResolvedNgoRecord {
  _id: { toString(): string };
  verificationStatus: VerificationStatus;
  isDeleted: boolean;
}

export interface ResolvedMembershipRecord {
  _id: { toString(): string };
  userId: { toString(): string };
  ngoProfileId: { toString(): string };
  role: NgoMembershipRole;
  status: MembershipStatus;
  membershipVersion: number;
}

export interface TenantLookupRepository {
  findActiveNgoById(ngoId: string): Promise<ResolvedNgoRecord | null>;
  findActiveMembership(
    userId: string,
    ngoId: string
  ): Promise<ResolvedMembershipRecord | null>;
}

export interface ResolveTenantContextDeps {
  /** Express route parameter carrying the NGO ObjectId (default: `"ngoId"`). */
  paramName?: string;
  /** Injectable repository for isolated unit tests (defaults to live Mongoose models). */
  repo?: TenantLookupRepository;
}

/**
 * Default production repository backed strictly by live MongoDB `NGOProfile`
 * and `NGOMembership` collections (Mongoose 9).
 */
export function createMongooseTenantLookupRepo(): TenantLookupRepository {
  return {
    async findActiveNgoById(ngoId: string): Promise<ResolvedNgoRecord | null> {
      if (!isValidObjectIdString(ngoId)) return null;
      return (await NGOProfile.findOne({
        _id: new Types.ObjectId(ngoId),
        isDeleted: false,
      })
        .select("_id verificationStatus isDeleted")
        .lean()) as unknown as ResolvedNgoRecord | null;
    },
    async findActiveMembership(
      userId: string,
      ngoId: string
    ): Promise<ResolvedMembershipRecord | null> {
      if (!isValidObjectIdString(userId) || !isValidObjectIdString(ngoId)) {
        return null;
      }
      return (await NGOMembership.findOne({
        userId: new Types.ObjectId(userId),
        ngoProfileId: new Types.ObjectId(ngoId),
        status: "ACTIVE",
      })
        .select("_id userId ngoProfileId role status membershipVersion")
        .lean()) as unknown as ResolvedMembershipRecord | null;
    },
  };
}

/**
 * Creates a genuinely immutable `ReadonlySet<Permission>` whose mutating
 * operations (`add`, `delete`, `clear`) throw a `TypeError` even if cast to
 * `Set<Permission>` at runtime.
 */
export function createImmutablePermissionSet(
  permissions: Iterable<Permission>
): ReadonlySet<Permission> {
  const backing = new Set<Permission>(permissions);
  const immutable: ReadonlySet<Permission> & {
    add: never;
    delete: never;
    clear: never;
  } = {
    get size(): number {
      return backing.size;
    },
    has(value: Permission): boolean {
      return backing.has(value);
    },
    forEach(
      callbackfn: (
        value: Permission,
        value2: Permission,
        set: ReadonlySet<Permission>
      ) => void,
      thisArg?: unknown
    ): void {
      backing.forEach((value) => {
        callbackfn.call(thisArg, value, value, immutable);
      });
    },
    entries(): SetIterator<[Permission, Permission]> {
      return backing.entries();
    },
    keys(): SetIterator<Permission> {
      return backing.keys();
    },
    values(): SetIterator<Permission> {
      return backing.values();
    },
    [Symbol.iterator](): SetIterator<Permission> {
      return backing[Symbol.iterator]();
    },
    get add(): never {
      throw new TypeError("TenantContext.permissions is immutable");
    },
    get delete(): never {
      throw new TypeError("TenantContext.permissions is immutable");
    },
    get clear(): never {
      throw new TypeError("TenantContext.permissions is immutable");
    },
  };

  return Object.freeze(immutable);
}

/**
 * Resolves a trusted, immutable `req.tenantContext` strictly from:
 * 1. Authenticated `req.user.id` (requires preceding Phase 4.3 `authenticate()`).
 * 2. Explicit validated route parameter (`req.params[paramName]`).
 * 3. Live MongoDB `NGOProfile` (`isDeleted: false`).
 * 4. Live MongoDB `NGOMembership` (`status: "ACTIVE"`).
 *
 * Security invariants (C-01 Option B, C-02 Option A, C-03 Option A):
 * - NEVER reads tenant identity, roles, or permissions from body, query, headers,
 *   cookies, or JWT claims.
 * - NEVER derives NGO membership permissions from global `User.role`.
 * - `PLATFORM_ADMIN` and `MODERATOR` do NOT bypass membership checks here.
 * - Returns uniform `404 NOT_FOUND` for missing NGO, deleted NGO, non-member,
 *   suspended membership, or revoked membership (anti-enumeration).
 * - Does NOT reassign Express 5 read-only `req.params`.
 */
export function createResolveTenantContext(deps: ResolveTenantContextDeps = {}) {
  const paramName = deps.paramName ?? "ngoId";
  const repo = deps.repo ?? createMongooseTenantLookupRepo();

  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        next(
          new ApiError(
            HTTP_STATUS.UNAUTHORIZED,
            "Authentication required",
            ERROR_CODES.UNAUTHENTICATED
          )
        );
        return;
      }

      const rawNgoId = req.params?.[paramName];
      if (!isValidObjectIdString(rawNgoId)) {
        next(
          ApiError.badRequest(
            `Invalid ${paramName}`,
            ERROR_CODES.INVALID_ID
          )
        );
        return;
      }

      const ngo = await repo.findActiveNgoById(rawNgoId);
      if (!ngo || ngo.isDeleted || ngo._id.toString() !== rawNgoId) {
        next(ApiError.notFound("NGO tenant not found"));
        return;
      }

      const membership = await repo.findActiveMembership(req.user.id, rawNgoId);
      if (
        !membership ||
        membership.status !== "ACTIVE" ||
        membership.userId.toString() !== req.user.id ||
        membership.ngoProfileId.toString() !== rawNgoId ||
        !isNgoMembershipRole(membership.role)
      ) {
        next(ApiError.notFound("NGO tenant not found"));
        return;
      }

      const permissions = createImmutablePermissionSet(
        resolveNgoRolePermissions(membership.role)
      );

      const tenantContext: TenantContext = Object.freeze({
        ngoProfileId: rawNgoId,
        verificationStatus: ngo.verificationStatus,
        membershipId: membership._id.toString(),
        tenantRole: membership.role,
        membershipVersion: membership.membershipVersion,
        permissions,
      });

      req.tenantContext = tenantContext;
      next();
    } catch (err) {
      next(err);
    }
  };
}
