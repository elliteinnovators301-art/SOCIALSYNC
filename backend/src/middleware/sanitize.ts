import type { NextFunction, Request, Response } from "express";
import { ERROR_CODES } from "../constants/httpStatus";
import { ApiError } from "../utils/ApiError";

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const BRACKETED_OPERATOR_KEY_REGEX = /\[[^\]]*\$[^\]]*\]/;
const MAX_INSPECTION_DEPTH = 12;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively inspects object KEYS ONLY (never string values) for MongoDB
 * operator injection (`$` prefix or `.` dot notation) and prototype pollution keys.
 *
 * Returns the first offending dotted path, or null if clean.
 * Does NOT mutate req.query (compatible with Express 5 read-only getters).
 */
export function findProhibitedKey(
  value: unknown,
  pathPrefix = "",
  depth = 0
): string | null {
  if (depth > MAX_INSPECTION_DEPTH) {
    return pathPrefix || "payload";
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findProhibitedKey(
        value[i],
        `${pathPrefix}[${i}]`,
        depth + 1
      );
      if (hit) return hit;
    }
    return null;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  for (const key of Object.keys(value)) {
    const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (
      key.startsWith("$") ||
      key.includes(".") ||
      BRACKETED_OPERATOR_KEY_REGEX.test(key) ||
      BLOCKED_KEYS.has(key)
    ) {
      return fullPath;
    }
    const hit = findProhibitedKey(value[key], fullPath, depth + 1);
    if (hit) return hit;
  }

  return null;
}

/**
 * Rejects requests containing MongoDB operator keys (`$` / `.`) or prototype
 * pollution keys inside `body`, `query`, or `params`.
 * Legitimate string values (URLs, prices containing `$`, prose with `.`) are untouched.
 */
export function sanitizeRequest(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const checks: Array<[string, unknown]> = [
    ["body", req.body],
    ["query", req.query],
    ["params", req.params],
  ];

  for (const [segment, payload] of checks) {
    const offending = findProhibitedKey(payload, segment);
    if (offending) {
      next(
        ApiError.badRequest(
          "Prohibited operator or nested key detected in request",
          ERROR_CODES.INVALID_INPUT_KEY,
          [{ field: offending, message: "Key contains disallowed characters" }]
        )
      );
      return;
    }
  }

  next();
}
