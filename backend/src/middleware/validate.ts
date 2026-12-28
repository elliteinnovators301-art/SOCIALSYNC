import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { ERROR_CODES } from "../constants/httpStatus";
import { ApiError, type ErrorDetailItem } from "../utils/ApiError";

export interface RequestValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Reusable Zod validation middleware for body, query, and params.
 * Does NOT overwrite Express 5's read-only req.query / req.params getters;
 * validates them strictly and forwards structured field errors via ApiError.
 */
export function validateRequest(schemas: RequestValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const errors: ErrorDetailItem[] = [];

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errors.push({
            field: ["body", ...issue.path.map(String)].join("."),
            message: issue.message,
          });
        }
      } else {
        req.body = parsed.data;
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errors.push({
            field: ["query", ...issue.path.map(String)].join("."),
            message: issue.message,
          });
        }
      }
    }

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errors.push({
            field: ["params", ...issue.path.map(String)].join("."),
            message: issue.message,
          });
        }
      }
    }

    if (errors.length > 0) {
      next(
        ApiError.badRequest(
          "Validation failed",
          ERROR_CODES.VALIDATION_ERROR,
          errors
        )
      );
      return;
    }

    next();
  };
}
