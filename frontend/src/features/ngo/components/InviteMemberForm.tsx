"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, UserPlus } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import { ngoApi } from "../services/ngo.api";
import type {
  CreateInvitationResponse,
  NgoInvitableRole,
  NgoMembershipRole,
} from "../types/ngo.types";
import { getAllowedRoleOptions } from "./MemberRoleSelector";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface InviteMemberFormProps {
  ngoId: string;
  actorRole: NgoMembershipRole | null;
  onInvited: (result: CreateInvitationResponse) => Promise<void> | void;
}

export function InviteMemberForm({
  ngoId,
  actorRole,
  onInvited,
}: InviteMemberFormProps) {
  const allowedRoles = getAllowedRoleOptions(actorRole);
  const defaultRole: NgoInvitableRole = allowedRoles.includes("COORDINATOR")
    ? "COORDINATOR"
    : (allowedRoles[0] ?? "COORDINATOR");

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<NgoInvitableRole>(defaultRole);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "warning";
    message: string;
  } | null>(null);
  const lockRef = useRef(false);

  if (allowedRoles.length === 0) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (lockRef.current || submitting) return;

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      setNotice(null);
      return;
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await ngoApi.createInvitation(ngoId, {
        email: trimmedEmail,
        role,
      });
      if (!res.data) {
        setError("Unexpected response from server while creating invitation.");
        return;
      }

      const { emailDelivery, invitation } = res.data;
      if (emailDelivery.delivered && invitation.emailDeliveryStatus === "SENT") {
        setNotice({
          tone: "success",
          message: `Invitation created and email accepted by delivery provider for ${invitation.email}.`,
        });
      } else if (
        emailDelivery.provider === "dev_outbox" ||
        invitation.emailDeliveryProvider === "dev_outbox"
      ) {
        setNotice({
          tone: "warning",
          message: `Invitation created for ${invitation.email}. Outbound email is disabled, so the message was captured in the local development outbox (not emailed).`,
        });
      } else if (
        invitation.emailDeliveryStatus === "DISABLED" ||
        emailDelivery.provider === "disabled"
      ) {
        setNotice({
          tone: "warning",
          message: `Invitation record created for ${invitation.email}, but email delivery is currently disabled (${emailDelivery.provider}). No email was sent.`,
        });
      } else {
        setNotice({
          tone: "warning",
          message: `Invitation record created for ${invitation.email}, but email delivery failed (${emailDelivery.provider}). You can retry using Reissue below.`,
        });
      }

      setEmail("");
      await onInvited(res.data);
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
    >
      <div className="flex items-center gap-2">
        <UserPlus className="h-5 w-5 text-forest-700" aria-hidden="true" />
        <h3 className="text-lg font-bold text-ink-900">Invite Team Member</h3>
      </div>

      <p className="text-xs leading-relaxed text-ink-500">
        Invitations grant tenant-scoped roles upon acceptance with a verified
        matching email address. Ownership (<code>NGO_OWNER</code>) cannot be
        assigned through invitations.
      </p>

      {notice && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${
            notice.tone === "success"
              ? "border-forest-200 bg-forest-50 text-forest-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          {notice.tone === "success" ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-forest-600"
              aria-hidden="true"
            />
          ) : (
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
              aria-hidden="true"
            />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-12">
        <div className="space-y-1 sm:col-span-6">
          <label
            htmlFor="invite-email"
            className="text-xs font-medium text-ink-700"
          >
            Email address
          </label>
          <input
            id="invite-email"
            type="email"
            required
            disabled={submitting}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="colleague@organization.org"
            className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none disabled:opacity-60"
          />
        </div>

        <div className="space-y-1 sm:col-span-3">
          <label
            htmlFor="invite-role"
            className="text-xs font-medium text-ink-700"
          >
            Role
          </label>
          <select
            id="invite-role"
            disabled={submitting}
            value={role}
            onChange={(e) => setRole(e.target.value as NgoInvitableRole)}
            className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none disabled:opacity-60"
          >
            {allowedRoles.map((option) => (
              <option key={option} value={option}>
                {humanizeLabel(option)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end sm:col-span-3">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            <span>{submitting ? "Inviting…" : "Send Invitation"}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
