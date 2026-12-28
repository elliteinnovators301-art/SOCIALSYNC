import React from "react";
import {
  AlertCircle,
  BadgeCheck,
  Clock,
  Info,
  ShieldAlert,
} from "lucide-react";
import { humanizeLabel } from "@/lib/format";

export type StatusTone = "success" | "warning" | "error" | "info" | "neutral";

const STATUS_TONE_MAP: Readonly<Record<string, StatusTone>> = {
  // Positive / Verified / Completed
  VERIFIED: "success",
  APPROVED: "success",
  SUCCEEDED: "success",
  ACTIVE: "success",
  COMPLETED: "success",
  FULFILLED: "success",
  CONFIRMED: "success",
  GRANTED: "success",
  AVAILABLE: "success",
  OPEN: "info",

  // Pending / In-progress / Attention
  PENDING: "warning",
  PENDING_APPROVAL: "warning",
  PENDING_VERIFICATION: "warning",
  PARTIALLY_FULFILLED: "warning",
  PARTIALLY_ALLOCATED: "warning",
  IN_TRANSIT: "info",
  SCHEDULED: "info",
  PLEDGED: "info",
  DISPUTED: "warning",
  MEDIUM: "warning",
  HIGH: "warning",
  LATE: "warning",

  // Error / Negative / Terminal
  REJECTED: "error",
  FAILED: "error",
  SUSPENDED: "error",
  REVERSED: "error",
  VOIDED: "error",
  CANCELLED: "error",
  DEACTIVATED: "error",
  EXPIRED: "error",
  CRITICAL: "error",

  // Neutral
  DRAFT: "neutral",
  WITHDRAWN: "neutral",
  CLOSED: "neutral",
  LOW: "neutral",
};

const TONE_CLASSES: Readonly<Record<StatusTone, string>> = {
  success: "border-forest-200 bg-forest-50 text-forest-700",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  error: "border-red-200 bg-red-50 text-red-700",
  info: "border-tealbrand-100 bg-tealbrand-50 text-tealbrand-700",
  neutral: "border-surface-line bg-surface-soft text-ink-700",
};

function renderToneIcon(tone: StatusTone) {
  switch (tone) {
    case "success":
      return <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "warning":
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "error":
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "info":
      return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export interface StatusBadgeProps {
  status: string;
  label?: string;
  tone?: StatusTone;
  showIcon?: boolean;
  className?: string;
}

/**
 * Reusable accessible status badge mapped to SOCIALSYNC UPPER_SNAKE_CASE enums
 * and Module 1 visual tokens.
 */
export function StatusBadge({
  status,
  label,
  tone,
  showIcon = true,
  className = "",
}: StatusBadgeProps) {
  const normalized = status.trim().toUpperCase();
  const resolvedTone: StatusTone = tone ?? STATUS_TONE_MAP[normalized] ?? "neutral";
  const displayLabel = label ?? humanizeLabel(normalized);

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${TONE_CLASSES[resolvedTone]} ${className}`}
    >
      {showIcon && renderToneIcon(resolvedTone)}
      <span>{displayLabel}</span>
    </span>
  );
}
