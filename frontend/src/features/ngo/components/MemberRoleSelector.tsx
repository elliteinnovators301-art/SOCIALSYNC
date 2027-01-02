"use client";

import React from "react";
import { humanizeLabel } from "@/lib/format";
import type { NgoInvitableRole, NgoMembershipRole } from "../types/ngo.types";

const OWNER_MANAGEABLE_ROLES: readonly NgoInvitableRole[] = [
  "NGO_ADMIN",
  "CAMPAIGN_MANAGER",
  "FINANCE_MANAGER",
  "COORDINATOR",
];

const ADMIN_MANAGEABLE_ROLES: readonly NgoInvitableRole[] = [
  "CAMPAIGN_MANAGER",
  "FINANCE_MANAGER",
  "COORDINATOR",
];

export interface MemberRoleSelectorProps {
  id?: string;
  ariaLabel: string;
  value: NgoMembershipRole;
  actorRole: NgoMembershipRole | null;
  disabled?: boolean;
  onChange: (nextRole: NgoInvitableRole) => void;
}

export function getAllowedRoleOptions(
  actorRole: NgoMembershipRole | null
): readonly NgoInvitableRole[] {
  if (actorRole === "NGO_OWNER") return OWNER_MANAGEABLE_ROLES;
  if (actorRole === "NGO_ADMIN") return ADMIN_MANAGEABLE_ROLES;
  return [];
}

/**
 * Role selector scoped to the actor's tenant authority.
 * Server-side authorization always remains authoritative.
 */
export function MemberRoleSelector({
  id,
  ariaLabel,
  value,
  actorRole,
  disabled = false,
  onChange,
}: MemberRoleSelectorProps) {
  const options = getAllowedRoleOptions(actorRole);
  const canEdit =
    !disabled &&
    value !== "NGO_OWNER" &&
    options.length > 0 &&
    (actorRole === "NGO_OWNER" ||
      (actorRole === "NGO_ADMIN" && value !== "NGO_ADMIN"));

  if (!canEdit) {
    return (
      <span className="inline-flex items-center rounded-lg border border-surface-line bg-surface-soft px-2.5 py-1 text-xs font-semibold text-ink-700 whitespace-nowrap">
        {humanizeLabel(value)}
      </span>
    );
  }

  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as NgoInvitableRole)}
      className="rounded-lg border border-surface-line bg-surface-soft px-2.5 py-1.5 text-xs font-semibold text-ink-800 focus:border-forest-600 focus:bg-white focus:outline-none disabled:opacity-60"
    >
      {options.map((role) => (
        <option key={role} value={role}>
          {humanizeLabel(role)}
        </option>
      ))}
    </select>
  );
}
