"use client";

import React from "react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatShortDate } from "@/lib/format";
import type {
  NgoInvitableRole,
  NgoMembershipRole,
  TenantMemberDto,
} from "../types/ngo.types";
import { MemberRoleSelector } from "./MemberRoleSelector";

export interface MemberListProps {
  members: readonly TenantMemberDto[];
  actorUserId?: string;
  actorRole: NgoMembershipRole | null;
  loading: boolean;
  error: string | null;
  busyMemberId: string | null;
  onRetry: () => void;
  onChangeRole: (member: TenantMemberDto, nextRole: NgoInvitableRole) => void;
  onSuspend: (member: TenantMemberDto) => void;
  onRevoke: (member: TenantMemberDto) => void;
  onTransferOwnership: (member: TenantMemberDto) => void;
}

export function MemberList({
  members,
  actorUserId,
  actorRole,
  loading,
  error,
  busyMemberId,
  onRetry,
  onChangeRole,
  onSuspend,
  onRevoke,
  onTransferOwnership,
}: MemberListProps) {
  function canManageTarget(member: TenantMemberDto): boolean {
    if (member.status === "REVOKED") return false;
    if (member.userId === actorUserId) return false;
    if (member.role === "NGO_OWNER") return false;
    if (actorRole === "NGO_OWNER") return true;
    if (actorRole === "NGO_ADMIN") return member.role !== "NGO_ADMIN";
    return false;
  }

  const columns: DataTableColumn<TenantMemberDto>[] = [
    {
      key: "member",
      header: "Member",
      cellClassName: "min-w-[180px]",
      render: (m) => (
        <div className="space-y-0.5">
          <p className="font-semibold text-ink-900">
            {m.memberName ?? "Member unavailable"}
            {m.userId === actorUserId && (
              <span className="ml-1.5 text-[11px] font-medium text-tealbrand-700">
                (You)
              </span>
            )}
          </p>
          <p className="text-xs text-ink-500">{m.memberEmail ?? "—"}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      cellClassName: "min-w-[165px]",
      render: (m) => (
        <MemberRoleSelector
          ariaLabel={`Role for ${m.memberName ?? m.memberEmail ?? "member"}`}
          value={m.role as NgoMembershipRole}
          actorRole={actorRole}
          disabled={
            busyMemberId === m.id || !canManageTarget(m) || m.status !== "ACTIVE"
          }
          onChange={(nextRole) => onChangeRole(m, nextRole)}
        />
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (m) => <StatusBadge status={m.status} />,
    },
    {
      key: "joined",
      header: "Joined",
      render: (m) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(m.joinedAt)}
        </span>
      ),
    },
  ];

  return (
    <DataTable
      caption="NGO team members"
      columns={columns}
      data={members}
      keyExtractor={(m) => m.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      emptyTitle="No team members found"
      emptyDescription="Invite colleagues below to collaborate on campaigns, donations, volunteers, and reporting."
      minWidthClassName="min-w-[740px]"
      renderActions={(m) => {
        const manageable = canManageTarget(m);
        const canTransfer =
          actorRole === "NGO_OWNER" &&
          m.role === "NGO_ADMIN" &&
          m.status === "ACTIVE" &&
          m.userId !== actorUserId;
        const isBusy = busyMemberId === m.id;

        if (!manageable && !canTransfer) {
          return <span className="text-xs text-ink-400">—</span>;
        }

        return (
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            {canTransfer && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onTransferOwnership(m)}
                className="rounded-lg border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-1 text-xs font-semibold text-tealbrand-700 hover:bg-tealbrand-100 disabled:opacity-50"
              >
                Transfer Ownership
              </button>
            )}
            {manageable && m.status === "ACTIVE" && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onSuspend(m)}
                className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                Suspend
              </button>
            )}
            {manageable && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRevoke(m)}
                className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                Remove
              </button>
            )}
          </div>
        );
      }}
    />
  );
}
