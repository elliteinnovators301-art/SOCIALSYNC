import React from "react";

export interface FilterTabOption<T extends string = string> {
  value: T;
  label: string;
  count?: number;
}

export interface FilterTabsProps<T extends string = string> {
  options: readonly FilterTabOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Reusable accessible status/category filter tabs matching Module 1 design tokens.
 */
export function FilterTabs<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel = "Filter options",
  className = "",
}: FilterTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex items-center gap-1.5 overflow-x-auto pb-1 ${className}`}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(opt.value)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/40 sm:text-sm ${
              selected
                ? "border-forest-200 bg-forest-50 text-forest-700"
                : "border-surface-line bg-white text-ink-700 hover:bg-surface-soft hover:text-ink-900"
            }`}
          >
            <span>{opt.label}</span>
            {typeof opt.count === "number" && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                  selected
                    ? "bg-forest-600 text-white"
                    : "bg-surface-soft text-ink-500"
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
