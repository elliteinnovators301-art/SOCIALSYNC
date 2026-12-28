import React from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Inbox } from "lucide-react";

export function CampaignGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading campaigns"
      className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-2xl border border-surface-line bg-white"
        >
          <div className="aspect-[16/10] w-full animate-pulse bg-surface-line/70" />
          <div className="space-y-3 p-5">
            <div className="h-3 w-24 animate-pulse rounded bg-surface-line" />
            <div className="h-5 w-4/5 animate-pulse rounded bg-surface-line" />
            <div className="h-4 w-full animate-pulse rounded bg-surface-line/70" />
            <div className="h-2 w-full animate-pulse rounded-full bg-surface-line/70 pt-2" />
            <div className="h-10 w-full animate-pulse rounded-xl bg-surface-soft" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-surface-line bg-surface-soft px-6 py-14 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-forest-700 border border-surface-line">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </span>
      <h3 className="text-lg font-bold text-ink-900">{title}</h3>
      <p className="mt-2 max-w-md text-sm text-ink-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  description,
  onRetry,
}: {
  title?: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/70 px-6 py-12 text-center"
    >
      <AlertCircle className="mb-3 h-7 w-7 text-status-error" aria-hidden="true" />
      <h3 className="text-base font-bold text-ink-900">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-red-800">{description}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 rounded-xl bg-forest-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-700"
        >
          Try again
        </button>
      )}
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-center gap-3 pt-8"
    >
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-45"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Previous
      </button>
      <span className="text-sm font-medium text-ink-500">
        Page <strong className="text-ink-900">{page}</strong> of{" "}
        <strong className="text-ink-900">{totalPages}</strong>
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        className="inline-flex items-center gap-1 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-sm font-semibold text-ink-900 transition hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-45"
      >
        Next
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
