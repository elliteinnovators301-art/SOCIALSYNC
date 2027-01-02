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
  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (options.length === 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % options.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + options.length) % options.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = options.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    onChange(options[nextIndex].value);
    const parent = event.currentTarget.parentElement;
    const tabs = parent?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex items-center gap-1.5 overflow-x-auto pb-1 ${className}`}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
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
