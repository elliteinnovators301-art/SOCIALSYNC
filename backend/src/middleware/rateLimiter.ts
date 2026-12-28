import { rateLimit } from "express-rate-limit";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
}

/**
 * Global IP-based rate limiter with standardized JSON error envelope.
 * Excludes `/api/v1/health` so uptime/readiness probes are not throttled.
 */
export function createGlobalRateLimiter(options: RateLimiterOptions) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.maxRequests,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req) =>
      req.path === "/api/v1/health" || req.path === "/health",
    handler: (req, res) => {
      res.status(HTTP_STATUS.TOO_MANY_REQUESTS).json({
        success: false,
        message: "Too many requests, please try again later",
        requestId: req.requestId,
        code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
        errors: [],
      });
    },
  });
}
