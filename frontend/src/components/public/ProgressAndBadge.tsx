import { BadgeCheck, Clock, ShieldAlert } from "lucide-react";
import type { VerificationStatus } from "@/types/public.types";

export function ProgressBar({
  percent,
  label,
  tone = "forest",
}: {
  percent: number;
  label?: string;
  tone?: "forest" | "teal" | "coral";
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const fillClass =
    tone === "teal"
      ? "bg-tealbrand-600"
      : tone === "coral"
        ? "bg-coral-500"
        : "bg-forest-600";

  return (
    <div className="w-full space-y-1">
      <div
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Funding progress"}
        className="h-2 w-full overflow-hidden rounded-full bg-surface-line"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${fillClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function VerificationBadge({
  status,
}: {
  status: VerificationStatus;
}) {
  if (status === "VERIFIED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-xs font-semibold text-forest-700">
        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
        Verified NGO
      </span>
    );
  }
  if (status === "PENDING") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        Pending Review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
      {status}
    </span>
  );
}
