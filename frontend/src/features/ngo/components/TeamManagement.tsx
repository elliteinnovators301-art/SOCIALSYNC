"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { Pagination } from "@/components/public/UiStates";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  NgoInvitableRole,
  SafeInvitationDto,
  TenantMemberDto,
} from "../types/ngo.types";
import { InvitationList } from "./InvitationList";
import { InviteMemberForm } from "./InviteMemberForm";
import { MemberList } from "./MemberList";

type ConfirmTarget =
  | { kind: "suspend"; member: TenantMemberDto }
  | { kind: "revokeMember"; member: TenantMemberDto }
  | { kind: "transferOwnership"; member: TenantMemberDto }
  | { kind: "revokeInvite"; invitation: SafeInvitationDto };

export function TeamManagement() {
  const { user } = useAuth();
  const { memberships, activeNgoId, refreshWorkspace } = useNgoWorkspace();

  const activeMembership = memberships.find(
    (m) => m.ngoProfileId === activeNgoId
  );
  const actorRole = activeMembership?.role ?? null;
  const canAccessTeam = actorRole === "NGO_OWNER" || actorRole === "NGO_ADMIN";

  const [members, setMembers] = useState<TenantMemberDto[]>([]);
  const [membersPage, setMembersPage] = useState(1);
  const [membersTotalPages, setMembersTotalPages] = useState(1);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState<string | null>(null);

  const [invitations, setInvitations] = useState<SafeInvitationDto[]>([]);
  const [invPage, setInvPage] = useState(1);
  const [invTotalPages, setInvTotalPages] = useState(1);
  const [invLoading, setInvLoading] = useState(true);
  const [invError, setInvError] = useState<string | null>(null);

  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [busyInvitationId, setBusyInvitationId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning";
    message: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    if (!activeNgoId || !canAccessTeam) {
      setMembers([]);
      setMembersLoading(false);
      return;
    }
    setMembersLoading(true);
    setMembersError(null);
    try {
      const res = await ngoApi.listMembers(activeNgoId, {
        page: membersPage,
        limit: 10,
      });
      if (res.data) {
        setMembers(res.data.items);
        setMembersTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setMembersError(mapErrorToUserMessage(err));
      setMembers([]);
    } finally {
      setMembersLoading(false);
    }
  }, [activeNgoId, canAccessTeam, membersPage]);

  const loadInvitations = useCallback(async () => {
    if (!activeNgoId || !canAccessTeam) {
      setInvitations([]);
      setInvLoading(false);
      return;
    }
    setInvLoading(true);
    setInvError(null);
    try {
      const res = await ngoApi.listInvitations(activeNgoId, {
        page: invPage,
        limit: 10,
      });
      if (res.data) {
        setInvitations(res.data.items);
        setInvTotalPages(Math.max(1, res.data.pagination.totalPages));
      }
    } catch (err) {
      setInvError(mapErrorToUserMessage(err));
      setInvitations([]);
    } finally {
      setInvLoading(false);
    }
  }, [activeNgoId, canAccessTeam, invPage]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations]);

  if (!canAccessTeam) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-3xl border border-amber-200 bg-amber-50 p-8 text-center"
      >
        <ShieldAlert className="h-9 w-9 text-amber-700" aria-hidden="true" />
        <h2 className="text-lg font-bold text-ink-900">
          Team management restricted
        </h2>
        <p className="max-w-md text-sm text-amber-900">
          Only active NGO Owners and NGO Admins can view or manage team members
          and invitations for this workspace.
        </p>
      </div>
    );
  }

  async function handleChangeRole(
    member: TenantMemberDto,
    nextRole: NgoInvitableRole
  ) {
    if (!activeNgoId || nextRole === member.role || busyMemberId) return;
    setBusyMemberId(member.id);
    setActionError(null);
    setFeedback(null);
    try {
      await ngoApi.updateMemberRole(activeNgoId, member.id, {
        newRole: nextRole,
        expectedVersion: member.membershipVersion,
      });
      setFeedback({
        tone: "success",
        message: `Updated ${member.memberName ?? "member"} to ${humanizeLabel(nextRole)}.`,
      });
      await loadMembers();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
      await loadMembers();
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleReissueInvitation(invitation: SafeInvitationDto) {
    if (!activeNgoId || busyInvitationId) return;
    setBusyInvitationId(invitation.id);
    setActionError(null);
    setFeedback(null);
    try {
      const res = await ngoApi.reissueInvitation(activeNgoId, invitation.id);
      const delivered = res.data?.emailDelivery?.delivered;
      const provider = res.data?.emailDelivery?.provider ?? "unknown";
      setFeedback(
        delivered
          ? {
              tone: "success",
              message: `Invitation reissued and email accepted by delivery provider for ${invitation.email}.`,
            }
          : provider === "dev_outbox"
            ? {
                tone: "warning",
                message: `Invitation token rotated for ${invitation.email}. Previous link is now invalid. Outbound email is disabled, so the new message was captured in the local development outbox (not emailed).`,
              }
            : provider === "disabled"
              ? {
                  tone: "warning",
                  message: `Invitation token rotated for ${invitation.email}, but email delivery is disabled (${provider}). Previous link is now invalid.`,
                }
              : {
                  tone: "warning",
                  message: `Invitation token rotated for ${invitation.email}, but email delivery failed (${provider}). Previous link is now invalid.`,
                }
      );
      await loadInvitations();
    } catch (err) {
      setActionError(mapErrorToUserMessage(err));
    } finally {
      setBusyInvitationId(null);
    }
  }

  async function handleConfirmDestructive(notes: string) {
    if (!activeNgoId || !confirmTarget || confirming) return;
    setConfirming(true);
    setConfirmError(null);
    setActionError(null);
    setFeedback(null);
    const reason = notes.trim() || undefined;

    try {
      if (confirmTarget.kind === "suspend") {
        await ngoApi.suspendMember(activeNgoId, confirmTarget.member.id, {
          expectedVersion: confirmTarget.member.membershipVersion,
          ...(reason ? { reason } : {}),
        });
        setFeedback({
          tone: "success",
          message: `Suspended ${confirmTarget.member.memberName ?? "member"}.`,
        });
        await loadMembers();
      } else if (confirmTarget.kind === "revokeMember") {
        await ngoApi.revokeMember(activeNgoId, confirmTarget.member.id, {
          expectedVersion: confirmTarget.member.membershipVersion,
          ...(reason ? { reason } : {}),
        });
        setFeedback({
          tone: "success",
          message: `Removed ${confirmTarget.member.memberName ?? "member"} from this NGO.`,
        });
        await loadMembers();
      } else if (confirmTarget.kind === "transferOwnership") {
        await ngoApi.transferOwnership(
          activeNgoId,
          confirmTarget.member.userId
        );
        setFeedback({
          tone: "success",
          message: `Transferred NGO ownership to ${confirmTarget.member.memberName ?? "selected admin"}. Your role is now NGO Admin.`,
        });
        await refreshWorkspace();
        await loadMembers();
      } else if (confirmTarget.kind === "revokeInvite") {
        await ngoApi.revokeInvitation(
          activeNgoId,
          confirmTarget.invitation.id,
          reason
        );
        setFeedback({
          tone: "success",
          message: `Revoked invitation for ${confirmTarget.invitation.email}.`,
        });
        await loadInvitations();
      }
      setConfirmTarget(null);
    } catch (err) {
      setConfirmError(mapErrorToUserMessage(err));
    } finally {
      setConfirming(false);
    }
  }

  const modalProps = (() => {
    if (!confirmTarget) return null;
    if (confirmTarget.kind === "suspend") {
      return {
        title: "Suspend Team Member",
        description: `Suspend ${confirmTarget.member.memberName ?? "this member"}? Their NGO workspace access will be blocked immediately.`,
        actionLabel: "Suspend Member",
        tone: "warning" as const,
        showNotes: true,
        requireNotes: false,
      };
    }
    if (confirmTarget.kind === "revokeMember") {
      return {
        title: "Remove Team Member",
        description: `Permanently revoke ${confirmTarget.member.memberName ?? "this member"}'s membership? They would need a fresh invitation to rejoin.`,
        actionLabel: "Remove Member",
        tone: "danger" as const,
        showNotes: true,
        requireNotes: false,
      };
    }
    if (confirmTarget.kind === "transferOwnership") {
      return {
        title: "Transfer NGO Ownership",
        description: `Transfer ownership to ${confirmTarget.member.memberName ?? "this NGO Admin"}? Your membership will be demoted to NGO Admin.`,
        actionLabel: "Confirm Transfer",
        tone: "warning" as const,
        showNotes: false,
        requireNotes: false,
      };
    }
    return {
      title: "Revoke Invitation",
      description: `Revoke the pending invitation sent to ${confirmTarget.invitation.email}? The link will immediately stop working.`,
      actionLabel: "Revoke Invitation",
      tone: "danger" as const,
      showNotes: true,
      requireNotes: false,
    };
  })();

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
            feedback.tone === "success"
              ? "border-forest-200 bg-forest-50 text-forest-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <CheckCircle2
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              feedback.tone === "success" ? "text-forest-600" : "text-amber-600"
            }`}
            aria-hidden="true"
          />
          <span>{feedback.message}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <span>{actionError}</span>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink-900">Active &amp; Past Members</h2>
        <MemberList
          members={members}
          actorUserId={user?.id}
          actorRole={actorRole}
          loading={membersLoading}
          error={membersError}
          busyMemberId={busyMemberId}
          onRetry={() => void loadMembers()}
          onChangeRole={(m, next) => void handleChangeRole(m, next)}
          onSuspend={(m) => {
            setConfirmError(null);
            setConfirmTarget({ kind: "suspend", member: m });
          }}
          onRevoke={(m) => {
            setConfirmError(null);
            setConfirmTarget({ kind: "revokeMember", member: m });
          }}
          onTransferOwnership={(m) => {
            setConfirmError(null);
            setConfirmTarget({ kind: "transferOwnership", member: m });
          }}
        />
        {membersTotalPages > 1 && (
          <Pagination
            page={membersPage}
            totalPages={membersTotalPages}
            onPageChange={setMembersPage}
          />
        )}
      </section>

      {activeNgoId && (
        <InviteMemberForm
          ngoId={activeNgoId}
          actorRole={actorRole}
          onInvited={async () => {
            setInvPage(1);
            await loadInvitations();
          }}
        />
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink-900">Invitations</h2>
        <InvitationList
          invitations={invitations}
          loading={invLoading}
          error={invError}
          busyInvitationId={busyInvitationId}
          onRetry={() => void loadInvitations()}
          onReissue={(inv) => void handleReissueInvitation(inv)}
          onRevoke={(inv) => {
            setConfirmError(null);
            setConfirmTarget({ kind: "revokeInvite", invitation: inv });
          }}
        />
        {invTotalPages > 1 && (
          <Pagination
            page={invPage}
            totalPages={invTotalPages}
            onPageChange={setInvPage}
          />
        )}
      </section>

      {modalProps && (
        <ConfirmDecisionModal
          open={true}
          title={modalProps.title}
          description={modalProps.description}
          actionLabel={modalProps.actionLabel}
          tone={modalProps.tone}
          showNotes={modalProps.showNotes}
          requireNotes={modalProps.requireNotes}
          maxNotesLength={500}
          notesLabel="Reason (optional)"
          notesPlaceholder="Optional context for audit history…"
          isSubmitting={confirming}
          error={confirmError}
          onConfirm={(notes) => void handleConfirmDestructive(notes)}
          onClose={() => {
            if (!confirming) {
              setConfirmTarget(null);
              setConfirmError(null);
            }
          }}
        />
      )}
    </div>
  );
}
