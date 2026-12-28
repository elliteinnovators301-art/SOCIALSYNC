import React from "react";
import { EmptyState, ErrorState } from "@/components/public/UiStates";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render: (item: T) => React.ReactNode;
  headerClassName?: string;
  cellClassName?: string;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  data: readonly T[];
  keyExtractor: (item: T, index: number) => string;
  caption?: string;
  loading?: boolean;
  loadingRows?: number;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  renderActions?: (item: T) => React.ReactNode;
  actionsHeader?: string;
  minWidthClassName?: string;
}

/**
 * Reusable responsive data table foundation reusing Module 1 EmptyState/ErrorState.
 */
export function DataTable<T>({
  columns,
  data,
  keyExtractor,
  caption,
  loading = false,
  loadingRows = 5,
  error = null,
  onRetry,
  emptyTitle = "No records found",
  emptyDescription = "There are no matching items to display right now.",
  emptyAction,
  renderActions,
  actionsHeader = "Actions",
  minWidthClassName = "min-w-[640px]",
}: DataTableProps<T>) {
  if (error) {
    return <ErrorState description={error} onRetry={onRetry} />;
  }

  if (!loading && data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  const colCount = columns.length + (renderActions ? 1 : 0);

  return (
    <div className="overflow-hidden rounded-2xl border border-surface-line bg-white">
      <div className="overflow-x-auto">
        <table
          aria-busy={loading || undefined}
          className={`w-full text-left text-sm ${minWidthClassName}`}
        >
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="border-b border-surface-line bg-surface-soft text-xs font-semibold uppercase tracking-wider text-ink-500">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`px-4 py-3.5 whitespace-nowrap ${col.headerClassName ?? ""}`}
                >
                  {col.header}
                </th>
              ))}
              {renderActions && (
                <th
                  scope="col"
                  className="px-4 py-3.5 text-right whitespace-nowrap"
                >
                  {actionsHeader}
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-surface-line">
            {loading
              ? Array.from({ length: loadingRows }).map((_, rowIdx) => (
                  <tr key={`skeleton-${rowIdx}`} aria-hidden="true">
                    {Array.from({ length: colCount }).map((__, cellIdx) => (
                      <td key={`cell-${rowIdx}-${cellIdx}`} className="px-4 py-4">
                        <div className="h-4 w-4/5 animate-pulse rounded bg-surface-line/80" />
                      </td>
                    ))}
                  </tr>
                ))
              : data.map((item, idx) => (
                  <tr
                    key={keyExtractor(item, idx)}
                    className="transition hover:bg-surface-soft/70"
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3.5 align-middle text-ink-700 ${col.cellClassName ?? ""}`}
                      >
                        {col.render(item)}
                      </td>
                    ))}
                    {renderActions && (
                      <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                        {renderActions(item)}
                      </td>
                    )}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
