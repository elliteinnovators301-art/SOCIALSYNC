import mongoose from "mongoose";
import { logger } from "../lib/logger";
import { ALL_MODELS } from "../models";

export interface DatabaseTopologyInfo {
  dbName: string;
  host: string;
  setName: string | null;
  isWritablePrimary: boolean;
  supportsTransactions: boolean;
  serverVersion: string | null;
}

export type DatabaseHealthState =
  | "CONNECTED"
  | "CONNECTING"
  | "DISCONNECTING"
  | "DISCONNECTED";

let listenersAttached = false;

/** Registers connection lifecycle event handlers once (prevents duplicate logs). */
function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB connection lost (disconnected)");
  });
  mongoose.connection.on("reconnected", () => {
    logger.info("MongoDB connection re-established (reconnected)");
  });
  mongoose.connection.on("error", (err: unknown) => {
    logger.error(
      { errName: err instanceof Error ? err.name : "UnknownError" },
      "MongoDB connection error event"
    );
  });
}

/**
 * Ensures all 23 approved Mongoose models are registered once on the default
 * connection without calling createIndexes(), syncIndexes(), or creating collections.
 */
export function registerModels(): number {
  return ALL_MODELS.length;
}

/** Returns safe, non-sensitive health state derived from Mongoose readyState. */
export function getDatabaseHealthState(): DatabaseHealthState {
  switch (mongoose.connection.readyState) {
    case 1:
      return "CONNECTED";
    case 2:
      return "CONNECTING";
    case 3:
      return "DISCONNECTING";
    default:
      return "DISCONNECTED";
  }
}

/**
 * Connects to MongoDB using process.env.MONGODB_URI with autoCreate and autoIndex
 * explicitly disabled so normal server startup never mutates collections or indexes.
 * Reuses the single default Mongoose connection.
 */
export const connectDB = async (
  uri: string = process.env.MONGODB_URI ?? "",
  options: mongoose.ConnectOptions = {}
): Promise<typeof mongoose> => {
  if (!uri || (!uri.startsWith("mongodb://") && !uri.startsWith("mongodb+srv://"))) {
    throw new Error(
      "MONGODB_URI is missing or invalid. Expected mongodb:// or mongodb+srv:// URI."
    );
  }

  attachConnectionListeners();
  registerModels();

  try {
    const connection = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      autoCreate: false,
      autoIndex: false,
      ...options,
    });

    logger.info(
      {
        host: connection.connection.host,
        database: connection.connection.name,
      },
      "MongoDB connected"
    );
    return connection;
  } catch (error) {
    logger.error(
      { errName: error instanceof Error ? error.name : "ConnectionError" },
      "MongoDB connection failed"
    );
    throw error;
  }
};

export const disconnectDB = async (): Promise<void> => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("MongoDB disconnected");
  }
};

/**
 * Inspects live MongoDB topology via `hello` command to detect standalone vs replica set.
 * Never claims transaction support unless confirmed against a live replica set or mongos.
 */
export const getDatabaseTopology = async (): Promise<DatabaseTopologyInfo> => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("Database connection is not established.");
  }

  const hello = await db.command({ hello: 1 });
  const buildInfo = await db.command({ buildInfo: 1 }).catch(() => null);
  const setName = typeof hello.setName === "string" ? hello.setName : null;
  const isMongos = hello.msg === "isdbgrid";

  return {
    dbName: mongoose.connection.name,
    host: mongoose.connection.host,
    setName,
    isWritablePrimary: Boolean(hello.isWritablePrimary),
    supportsTransactions: Boolean(setName || isMongos),
    serverVersion:
      buildInfo && typeof buildInfo.version === "string"
        ? buildInfo.version
        : null,
  };
};

export default connectDB;