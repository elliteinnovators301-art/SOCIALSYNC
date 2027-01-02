"use client";

import React from "react";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatShortDate, humanizeLabel } from "@/lib/format";
import type { SafeInvitationDto } from "../types/ngo.types";

const DELIVERY_LABELS: Record<string, string> = {
  SENT: "Email Sent",
  DISABLED: "Email Disabled",
  FAILED: "Delivery Failed",
  PENDING: "Pending Delivery",
};

function deliveryTone(status: string): "success" | "warning" | "error" | "neutral" {
  if (status === "SENT") return "success";
  if (status === "FAILED") return "error";
  if (status === "DISABLED") return "warning";
  return "neutral";
}

export interface InvitationListProps {
  invitations: readonly SafeInvitationDto[];
  loading: boolean;
  error: string | null;
  busyInvitationId: string | null;
  onRetry: () => void;
  onReissue: (invitation: SafeInvitationDto) => void;
  onRevoke: (invitation: SafeInvitationDto) => void;
}

export function InvitationList({
  invitations,
  loading,
  error,
  busyInvitationId,
  onRetry,
  onReissue,
  onRevoke,
}: InvitationListProps) {
  const columns: DataTableColumn<SafeInvitationDto>[] = [
    {
      key: "email",
      header: "Invitee",
      cellClassName: "min-w-[180px]",
      render: (inv) => (
        <div className="space-y-0.5">
          <p className="font-semibold text-ink-900">{inv.email}</p>
          <p className="text-xs text-ink-500">{humanizeLabel(inv.role)}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (inv) => <StatusBadge status={inv.status} />,
    },
    {
      key: "delivery",
      header: "Email Delivery",
      render: (inv) => {
        const isDevOutbox =
          inv.emailDeliveryStatus === "DISABLED" &&
          inv.emailDeliveryProvider === "dev_outbox";
        return (
          <div className="space-y-0.5">
            <StatusBadge
              status={inv.emailDeliveryStatus}
              label={
                isDevOutbox
                  ? "Dev Outbox"
                  : (DELIVERY_LABELS[inv.emailDeliveryStatus] ??
                    inv.emailDeliveryStatus)
              }
              tone={deliveryTone(inv.emailDeliveryStatus)}
            />
            <p className="text-[11px] text-ink-500">
              {inv.emailDeliveryAttempts}{" "}
              {inv.emailDeliveryAttempts === 1 ? "attempt" : "attempts"}
              {inv.emailDeliveryProvider
                ? ` · ${inv.emailDeliveryProvider}`
                : ""}
            </p>
          </div>
        );
      },
    },
    {
      key: "expires",
      header: "Expires",
      render: (inv) => (
        <span className="whitespace-nowrap text-xs text-ink-600">
          {formatShortDate(inv.expiresAt)}
        </span>
      ),
    },
  ];

  return (
    <DataTable
      caption="NGO pending and historical invitations"
      columns={columns}
      data={invitations}
      keyExtractor={(inv) => inv.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      emptyTitle="No invitations yet"
      emptyDescription="Pending and past team invitations for this NGO will appear here."
      minWidthClassName="min-w-[740px]"
      renderActions={(inv) => {
        if (inv.status !== "PENDING") {
          return <span className="text-xs text-ink-400">—</span>;
        }
        const isBusy = busyInvitationId === inv.id;
        return (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onReissue(inv)}
              className="rounded-lg border border-tealbrand-100 bg-tealbrand-50 px-2.5 py-1 text-xs font-semibold text-tealbrand-700 hover:bg-tealbrand-100 disabled:opacity-50"
            >
              Reissue
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRevoke(inv)}
              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              Revoke
            </button>
          </div>
        );
      }}
    />
  );
}
