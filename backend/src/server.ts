import type { Server } from "node:http";
import dotenv from "dotenv";
import { createApp } from "./app";
import { connectDB, disconnectDB, registerModels } from "./config/database";
import { loadEnv } from "./config/env";
import { logger } from "./lib/logger";
import { isDevEmailOutboxActive } from "./services/devEmailOutbox";

export interface ShutdownControllerOptions {
  closeServer: () => Promise<void>;
  closeDatabase: () => Promise<void>;
  timeoutMs: number;
  onExit?: (code: number) => void;
}

/**
 * Idempotent graceful shutdown coordinator.
 * Stops accepting new requests, disconnects MongoDB, enforces a timeout guard,
 * and ensures duplicate SIGINT/SIGTERM signals never execute cleanup twice.
 */
export function createShutdownController(options: ShutdownControllerOptions) {
  let shuttingDown = false;

  return async (signal: string): Promise<void> => {
    if (shuttingDown) {
      logger.warn({ signal }, "Shutdown already in progress; ignoring signal");
      return;
    }
    shuttingDown = true;

    logger.info({ signal }, "Graceful shutdown initiated");
    let exitCode = 0;

    const timer = setTimeout(() => {
      logger.error(
        { timeoutMs: options.timeoutMs },
        "Graceful shutdown timed out; forcing exit"
      );
      options.onExit?.(1);
    }, options.timeoutMs);
    timer.unref?.();

    try {
      await options.closeServer();
      logger.info("HTTP server closed");
    } catch (err) {
      exitCode = 1;
      logger.error(
        { errName: err instanceof Error ? err.name : "ServerCloseError" },
        "Error closing HTTP server"
      );
    }

    try {
      await options.closeDatabase();
    } catch (err) {
      exitCode = 1;
      logger.error(
        { errName: err instanceof Error ? err.name : "DatabaseCloseError" },
        "Error disconnecting MongoDB"
      );
    } finally {
      clearTimeout(timer);
    }

    logger.info({ exitCode }, "Graceful shutdown complete");
    options.onExit?.(exitCode);
  };
}

export interface ServerDeps {
  connect: (uri: string) => Promise<unknown>;
  disconnect: () => Promise<void>;
  register: () => number;
  listen: (port: number) => Promise<Server>;
}

/**
 * Dependency-injectable startup sequence:
 * 1. Register models (without autoCreate/autoIndex)
 * 2. Connect to MongoDB (wait before binding HTTP port)
 * 3. Start HTTP server
 */
export async function startServer(): Promise<void> {
  dotenv.config();
  const env = loadEnv();

  const modelCount = registerModels();
  logger.info({ modelCount }, "Mongoose models registered");

  await connectDB(env.MONGODB_URI, {
    autoCreate: false,
    autoIndex: false,
  });

  const app = createApp({ env });

  const server: Server = await new Promise((resolve, reject) => {
    const instance = app.listen(env.PORT, () => resolve(instance));
    instance.once("error", reject);
  });

  logger.info(
    {
      port: env.PORT,
      environment: env.NODE_ENV,
      emailProvider: env.EMAIL_PROVIDER,
      devEmailOutboxEnabled: isDevEmailOutboxActive(env),
    },
    "SOCIALSYNC backend server listening"
  );

  if (env.NODE_ENV === "development" && env.EMAIL_PROVIDER === "disabled") {
    logger.warn(
      "EMAIL_PROVIDER is disabled; after running `npm run email:setup`, restart the backend to load DPAPI SMTP credentials"
    );
  }

  const shutdown = createShutdownController({
    closeServer: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
    closeDatabase: disconnectDB,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    onExit: (code) => process.exit(code),
  });

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    logger.fatal(
      {
        errName: err instanceof Error ? err.name : "StartupError",
        errMessage: err instanceof Error ? err.message : undefined,
      },
      "Failed to start SOCIALSYNC backend server"
    );
    process.exitCode = 1;
  });
}
