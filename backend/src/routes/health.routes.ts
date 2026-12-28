import { Router, type Request, type Response } from "express";
import {
  getDatabaseHealthState,
  type DatabaseHealthState,
} from "../config/database";
import { HTTP_STATUS } from "../constants/httpStatus";

export interface HealthRouterOptions {
  environment: string;
  getDbState?: () => DatabaseHealthState;
}

/**
 * Creates GET /api/v1/health router.
 * Returns HTTP 200 strictly when database is CONNECTED, HTTP 503 otherwise.
 * Exposes zero URIs, credentials, internal paths, or sensitive configuration.
 */
export function createHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();
  const resolveDbState = options.getDbState ?? getDatabaseHealthState;

  router.get("/health", (_req: Request, res: Response) => {
    const database = resolveDbState();
    const isHealthy = database === "CONNECTED";

    res
      .status(isHealthy ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE)
      .json({
        success: isHealthy,
        message: isHealthy
          ? "SOCIALSYNC API is healthy"
          : "SOCIALSYNC API is degraded: database unavailable",
        data: {
          status: isHealthy ? "UP" : "DEGRADED",
          database,
          environment: options.environment,
        },
      });
  });

  return router;
}
