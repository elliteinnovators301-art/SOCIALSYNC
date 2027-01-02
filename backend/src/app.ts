import express, { type Express } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import type { DatabaseHealthState } from "./config/database";
import type { EnvConfig } from "./config/env";
import { ERROR_CODES } from "./constants/httpStatus";
import { createHttpLogger, createLogger } from "./lib/logger";
import { createAuthenticateMiddleware } from "./middleware/authenticate";
import { errorHandler } from "./middleware/errorHandler";
import { notFoundHandler } from "./middleware/notFound";
import { createGlobalRateLimiter } from "./middleware/rateLimiter";
import { requestIdMiddleware } from "./middleware/requestId";
import { sanitizeRequest } from "./middleware/sanitize";
import { createAuthRouter, type CreateAuthRouterOptions } from "./routes/auth.routes";
import { createCampaignRouter } from "./routes/campaign.routes";
import { createDevOutboxRouter } from "./routes/devOutbox.routes";
import { createDonationRouter } from "./routes/donation.routes";
import { createFinanceRouter } from "./routes/finance.routes";
import { createHealthRouter } from "./routes/health.routes";
import { createMembershipRouter } from "./routes/membership.routes";
import { createNgoRouter } from "./routes/ngo.routes";
import { createPlatformRouter } from "./routes/platform.routes";
import { createResourceRouter } from "./routes/resource.routes";
import { createVolunteerRouter } from "./routes/volunteer.routes";
import { createAuthService } from "./services/auth.service";
import {
  createDevEmailOutbox,
  isDevEmailOutboxActive,
} from "./services/devEmailOutbox";
import { ApiError } from "./utils/ApiError";

export interface CreateAppOptions {
  env: Pick<
    EnvConfig,
    | "NODE_ENV"
    | "corsAllowedOrigins"
    | "LOG_LEVEL"
    | "RATE_LIMIT_WINDOW_MS"
    | "RATE_LIMIT_MAX_REQUESTS"
  > &
    Partial<CreateAuthRouterOptions["env"]> &
    Partial<
      Pick<EnvConfig, "ENABLE_DEV_EMAIL_OUTBOX" | "EMAIL_PROVIDER" | "CLIENT_URL">
    >;
  /** Optional dependency injection for isolated auth tests (never touches socialsync_db). */
  authDeps?: Omit<CreateAuthRouterOptions, "env">;
  /** Optional dependency injection for isolated health tests. */
  getDbState?: () => DatabaseHealthState;
  /** Optional hook allowing isolated automated tests to mount test-only routes. */
  mountTestRoutes?: (app: Express) => void;
}

const BODY_SIZE_LIMIT = "1mb";

/**
 * Builds the configured Express application without starting the HTTP listener.
 *
 * Middleware order:
 * 1. requestIdMiddleware
 * 2. Pino HTTP structured logger (redacted headers, no request body)
 * 3. Helmet secure headers
 * 4. Strict CORS allow-list (credentials enabled, wildcard forbidden)
 * 5. JSON & URL-encoded body parsers (1mb limit)
 * 6. Cookie parser (foundation for future auth phase)
 * 7. NoSQL operator & prototype-pollution key sanitizer (Express 5-safe)
 * 8. Global rate limiter (skips /api/v1/health)
 * 9. Versioned routes (/api/v1/health)
 * 10. 404 Not Found handler
 * 11. Centralized Error Handler
 */
export function createApp(options: CreateAppOptions): Express {
  const { env } = options;
  const app = express();
  const appLogger = createLogger({
    level: env.LOG_LEVEL,
    nodeEnv: env.NODE_ENV,
  });
  const allowedOriginSet = new Set(env.corsAllowedOrigins);

  app.disable("x-powered-by");

  app.use(requestIdMiddleware);
  app.use(createHttpLogger(appLogger));
  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        // Non-browser requests (no Origin header) pass through; browser origins are strictly allow-listed.
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOriginSet.has(origin)) {
          callback(null, true);
          return;
        }
        callback(
          ApiError.forbidden(
            "Origin is not allowed by CORS policy",
            ERROR_CODES.CORS_ORIGIN_DENIED
          )
        );
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-Request-Id",
        "X-CSRF-Token",
        "Idempotency-Key",
      ],
      exposedHeaders: ["X-Request-Id"],
    })
  );

  app.use(express.json({ limit: BODY_SIZE_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: BODY_SIZE_LIMIT }));
  app.use(cookieParser());
  app.use(sanitizeRequest);

  app.use(
    createGlobalRateLimiter({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      maxRequests: env.RATE_LIMIT_MAX_REQUESTS,
    })
  );

  app.use(
    "/api/v1",
    createHealthRouter({
      environment: env.NODE_ENV,
      getDbState: options.getDbState,
    })
  );

  // Mount /api/v1/auth when full auth environment config is provided (always in server.ts).
  if (
    env.JWT_ACCESS_SECRET &&
    env.JWT_ACCESS_EXPIRES_IN &&
    env.JWT_ISSUER &&
    env.JWT_AUDIENCE &&
    env.refreshTokenTtlMs !== undefined &&
    env.BCRYPT_ROUNDS !== undefined &&
    env.COOKIE_NAME &&
    env.CSRF_COOKIE_NAME &&
    env.COOKIE_SECURE !== undefined &&
    env.COOKIE_SAME_SITE &&
    env.REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN !== undefined &&
    env.passwordResetTtlMs !== undefined &&
    env.emailVerificationTtlMs !== undefined &&
    env.AUTH_RATE_LIMIT_WINDOW_MS !== undefined &&
    env.AUTH_RATE_LIMIT_MAX_REQUESTS !== undefined
  ) {
    const authEnv = env as CreateAuthRouterOptions["env"];
    const devOutbox =
      isDevEmailOutboxActive(env)
        ? (options.authDeps?.devOutbox ??
          createDevEmailOutbox({
            clientUrl: env.CLIENT_URL ?? env.corsAllowedOrigins[0] ?? "http://localhost:3000",
          }))
        : undefined;

    const effectiveAuthDeps = {
      ...(options.authDeps ?? {}),
      ...(devOutbox ? { devOutbox } : {}),
    };

    const authService = createAuthService({
      env: authEnv,
      ...effectiveAuthDeps,
    });
    const authenticate = createAuthenticateMiddleware(authEnv, authService.repo);

    app.use(
      "/api/v1/auth",
      createAuthRouter({
        env: authEnv,
        ...effectiveAuthDeps,
      })
    );

    if (devOutbox && env.NODE_ENV === "development") {
      app.use("/api/v1/dev", createDevOutboxRouter({ outbox: devOutbox }));
    }

    // Core platform & multi-NGO tenant routers
    app.use("/api/v1/ngos", createNgoRouter({ authenticate }));
    app.use(
      "/api/v1",
      createMembershipRouter({
        authenticate,
        ...(devOutbox ? { devOutbox } : {}),
      })
    );
    app.use("/api/v1", createPlatformRouter({ authenticate }));
    app.use("/api/v1", createCampaignRouter({ authenticate }));
    app.use("/api/v1", createDonationRouter({ authenticate }));
    app.use("/api/v1", createVolunteerRouter({ authenticate }));
    app.use("/api/v1", createResourceRouter({ authenticate }));
    app.use("/api/v1", createFinanceRouter({ authenticate }));
  }

  if (options.mountTestRoutes) {
    options.mountTestRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
