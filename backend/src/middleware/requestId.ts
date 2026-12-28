import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const REQUEST_ID_HEADER = "x-request-id";
const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Assigns a correlation ID per request.
 * Accepts an incoming X-Request-Id only if it matches a strict safe format
 * (8–64 chars, alphanumeric plus . _ -); otherwise generates a fresh UUID v4.
 */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const incoming = req.headers[REQUEST_ID_HEADER];
  const candidate =
    typeof incoming === "string" ? incoming.trim() : undefined;

  const requestId =
    candidate && SAFE_REQUEST_ID_REGEX.test(candidate)
      ? candidate
      : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
}
