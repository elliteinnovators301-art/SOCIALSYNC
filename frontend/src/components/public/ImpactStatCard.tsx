import React from "react";

export function ImpactStatCard({
  label,
  value,
  hint,
  icon,
  tone = "forest",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
  tone?: "forest" | "teal" | "coral";
}) {
  const iconTone =
    tone === "teal"
      ? "bg-tealbrand-50 text-tealbrand-700"
      : tone === "coral"
        ? "bg-coral-50 text-coral-600"
        : "bg-forest-50 text-forest-700";

  return (
    <div className="rounded-2xl border border-surface-line bg-white p-6 transition hover:border-forest-200">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            {label}
          </p>
          <p className="text-3xl font-bold tracking-tight text-ink-900">
            {value}
          </p>
        </div>
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconTone}`}
        >
          {icon}
        </span>
      </div>
      {hint && <p className="mt-3 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}
