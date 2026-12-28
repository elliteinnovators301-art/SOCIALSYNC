"use client";

import { Loader2 } from "lucide-react";

export function AuthLoadingState({
  label = "Checking your session…",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[320px] w-full flex-col items-center justify-center gap-3 text-slate-600"
    >
      <Loader2 className="h-7 w-7 animate-spin text-brand-600" aria-hidden="true" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
