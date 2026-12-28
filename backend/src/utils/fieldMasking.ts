import type { AuthorizationContext } from "../types/authz.types";
import { PERMISSIONS } from "../constants/permissions";
import { checkPermission } from "../services/authorization.service";

export interface AnonymousMaskTarget {
  isAnonymous: boolean;
  donorUserId?: { toString(): string } | string;
  donorName?: string;
  donorEmail?: string;
}

export interface ContributionMaskTarget {
  isAnonymous: boolean;
  contributorUserId?: { toString(): string } | string;
  contributorName?: string;
  contributorEmail?: string;
}

function canUnmaskIdentity(
  ownerId: { toString(): string } | string | undefined,
  viewerContext: AuthorizationContext
): boolean {
  const viewerId = viewerContext.actor?.id;
  if (viewerId && ownerId && viewerId === ownerId.toString()) {
    return true;
  }
  return checkPermission(
    viewerContext,
    PERMISSIONS.DONATION_READ_ANONYMOUS_IDENTITY,
    "PLATFORM"
  ).allowed;
}

/**
 * Masks anonymous donor identity unless viewer is the donor themselves or holds
 * audited platform permission `donation:read_anonymous_identity`.
 */
export function maskAnonymousDonation<T extends AnonymousMaskTarget>(
  record: T,
  viewerContext: AuthorizationContext
): Omit<T, "donorUserId" | "donorName" | "donorEmail"> & {
  donorUserId?: T["donorUserId"];
  donorName?: string;
  donorEmail?: string;
  isIdentityMasked: boolean;
} {
  if (!record.isAnonymous || canUnmaskIdentity(record.donorUserId, viewerContext)) {
    return { ...record, isIdentityMasked: false };
  }
  const { donorUserId: _id, donorName: _name, donorEmail: _email, ...rest } = record;
  return {
    ...rest,
    donorName: "Anonymous Donor",
    isIdentityMasked: true,
  };
}

/** Masks anonymous contributor identity under the same least-privilege rules. */
export function maskAnonymousContribution<T extends ContributionMaskTarget>(
  record: T,
  viewerContext: AuthorizationContext
): Omit<T, "contributorUserId" | "contributorName" | "contributorEmail"> & {
  contributorUserId?: T["contributorUserId"];
  contributorName?: string;
  contributorEmail?: string;
  isIdentityMasked: boolean;
} {
  if (
    !record.isAnonymous ||
    canUnmaskIdentity(record.contributorUserId, viewerContext)
  ) {
    return { ...record, isIdentityMasked: false };
  }
  const {
    contributorUserId: _id,
    contributorName: _name,
    contributorEmail: _email,
    ...rest
  } = record;
  return {
    ...rest,
    contributorName: "Anonymous Contributor",
    isIdentityMasked: true,
  };
}
