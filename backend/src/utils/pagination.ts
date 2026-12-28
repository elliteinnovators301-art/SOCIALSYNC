import { z } from "zod";

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGE),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  sortBy: z.string().trim().max(64).optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export interface ParsedPagination {
  page: number;
  limit: number;
  skip: number;
  sort: Record<string, 1 | -1>;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

/**
 * Parses bounded pagination & allow-listed sorting strictly from query input.
 * Rejects/ignores any sort field not in `allowedSortFields`.
 */
export function parsePagination(
  query: Record<string, unknown>,
  allowedSortFields: readonly string[],
  defaultSortField = "createdAt",
  defaultSortOrder: "asc" | "desc" = "desc"
): ParsedPagination {
  const rawPage = Number(query.page ?? DEFAULT_PAGE);
  const rawLimit = Number(query.limit ?? DEFAULT_LIMIT);
  const page =
    Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : DEFAULT_PAGE;
  const limit =
    Number.isSafeInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_LIMIT)
      : DEFAULT_LIMIT;

  const requestedSort =
    typeof query.sortBy === "string" ? query.sortBy.trim() : "";
  const sortField = allowedSortFields.includes(requestedSort)
    ? requestedSort
    : defaultSortField;

  const sortOrder =
    query.sortOrder === "asc" || query.sortOrder === "desc"
      ? query.sortOrder
      : defaultSortOrder;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    sort: { [sortField]: sortOrder === "asc" ? 1 : -1, _id: -1 },
  };
}

export function buildPaginatedResult<T>(
  items: T[],
  total: number,
  page: number,
  limit: number
): PaginatedResult<T> {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1 && totalPages > 0,
    },
  };
}
