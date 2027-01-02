import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { logger, sanitizeLogUrl } from "../lib/logger";
import { ApiError, type ErrorDetailItem } from "../utils/ApiError";

interface ErrorResponseBody {
  success: false;
  message: string;
  requestId: string;
  code: string;
  errors: ErrorDetailItem[];
  stack?: string;
}

function isMalformedJsonError(err: unknown): boolean {
  return (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400 &&
    "body" in err
  );
}

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const typed = err as { type?: string; status?: number };
  return typed.type === "entity.too.large" || typed.status === 413;
}

function isMongoDuplicateKeyError(
  err: unknown
): err is { code: number; keyPattern?: Record<string, unknown> } {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

/**
 * Centralized Express error handler.
 * Maps known operational, Zod, JSON-parse, size-limit, Mongoose, and MongoDB
 * errors to safe, consistent HTTP JSON envelopes with requestId correlation.
 * Never exposes stack traces or internal database details in production.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const isProd = process.env.NODE_ENV === "production";
  const requestId = req.requestId ?? "unknown";

  let statusCode: number = HTTP_STATUS.INTERNAL_SERVER_ERROR;
  let code: string = ERROR_CODES.INTERNAL_SERVER_ERROR;
  let message = "Internal server error";
  let errors: ErrorDetailItem[] = [];
  let shouldLogError = true;

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    errors = err.errors;
    shouldLogError = err.statusCode >= 500 || !err.isOperational;
  } else if (err instanceof ZodError) {
    statusCode = HTTP_STATUS.BAD_REQUEST;
    code = ERROR_CODES.VALIDATION_ERROR;
    message = "Validation failed";
    errors = err.issues.map((issue) => ({
      field: issue.path.map(String).join("."),
      message: issue.message,
    }));
    shouldLogError = false;
  } else if (isMalformedJsonError(err)) {
    statusCode = HTTP_STATUS.BAD_REQUEST;
    code = ERROR_CODES.INVALID_JSON;
    message = "Malformed JSON request body";
    shouldLogError = false;
  } else if (isPayloadTooLargeError(err)) {
    statusCode = HTTP_STATUS.PAYLOAD_TOO_LARGE;
    code = ERROR_CODES.PAYLOAD_TOO_LARGE;
    message = "Request payload exceeds allowed size limit";
    shouldLogError = false;
  } else if (err instanceof mongoose.Error.ValidationError) {
    statusCode = HTTP_STATUS.BAD_REQUEST;
    code = ERROR_CODES.VALIDATION_ERROR;
    message = "Validation failed";
    errors = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    shouldLogError = false;
  } else if (err instanceof mongoose.Error.CastError) {
    statusCode = HTTP_STATUS.BAD_REQUEST;
    code = ERROR_CODES.INVALID_ID;
    message = `Invalid value for field "${err.path}"`;
    errors = [{ field: err.path, message: "Invalid identifier or value type" }];
    shouldLogError = false;
  } else if (isMongoDuplicateKeyError(err)) {
    statusCode = HTTP_STATUS.CONFLICT;
    code = ERROR_CODES.DUPLICATE_KEY;
    const fields = Object.keys(err.keyPattern ?? {});
    message =
      fields.length > 0
        ? `Duplicate value for unique field(s): ${fields.join(", ")}`
        : "Duplicate resource conflict";
    errors = fields.map((field) => ({
      field,
      message: "Value already exists",
    }));
    shouldLogError = false;
  }

  if (shouldLogError) {
    logger.error(
      {
        requestId,
        method: req.method,
        path: sanitizeLogUrl(req.originalUrl),
        statusCode,
        code,
        errName: err instanceof Error ? err.name : "UnknownError",
        errMessage: err instanceof Error ? err.message : undefined,
      },
      "Unhandled server error"
    );
  }

  const body: ErrorResponseBody = {
    success: false,
    message,
    requestId,
    code,
    errors,
  };

  if (!isProd && err instanceof Error && statusCode >= 500) {
    body.stack = err.stack;
  }

  res.status(statusCode).json(body);
}
