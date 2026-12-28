"use client";

import React from "react";
import { Check, X } from "lucide-react";
import { evaluatePasswordStrength } from "../services/password-strength";

const BAR_COLORS: Record<number, string> = {
  0: "bg-slate-200",
  1: "bg-red-500",
  2: "bg-amber-500",
  3: "bg-teal-500",
  4: "bg-brand-600",
};

export function PasswordStrengthIndicator({ password }: { password: string }) {
  if (!password) return null;

  const result = evaluatePasswordStrength(password);

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-600">Password strength</span>
        <span
          className={`font-semibold ${
            result.exceedsByteLimit || result.score <= 1
              ? "text-red-600"
              : result.score === 2
                ? "text-amber-700"
                : "text-brand-700"
          }`}
        >
          {result.exceedsByteLimit ? "Too long (max 72 bytes)" : result.label}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <div
            key={segment}
            className={`h-1.5 rounded-full transition-colors ${
              segment <= result.score
                ? BAR_COLORS[result.score]
                : "bg-slate-200"
            }`}
          />
        ))}
      </div>

      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
        <li className="flex items-center gap-1.5">
          {result.checks.minLength ? (
            <Check className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          ) : (
            <X className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          )}
          <span>8+ characters</span>
        </li>
        <li className="flex items-center gap-1.5">
          {result.checks.withinByteLimit ? (
            <Check className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          ) : (
            <X className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
          )}
          <span>≤ 72 UTF-8 bytes</span>
        </li>
        <li className="flex items-center gap-1.5">
          {result.checks.uppercase && result.checks.lowercase ? (
            <Check className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          ) : (
            <X className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          )}
          <span>Upper &amp; lowercase</span>
        </li>
        <li className="flex items-center gap-1.5">
          {result.checks.number || result.checks.symbol ? (
            <Check className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          ) : (
            <X className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          )}
          <span>Number or symbol</span>
        </li>
      </ul>
    </div>
  );
}
