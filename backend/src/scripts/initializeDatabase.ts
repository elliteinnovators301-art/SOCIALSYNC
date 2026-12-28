/**
 * Idempotent Database Initialization Script for SOCIALSYNC
 * ---------------------------------------------------------
 * IMPORTANT:
 * - Do NOT execute this script until MongoDB service is confirmed Running
 *   and Phase 5 / live DB initialization is explicitly approved.
 * - Creates ONLY missing collections (never drops collections or overwrites docs).
 * - Creates/syncs indexes declared on the 21 Mongoose models via createIndexes().
 * - Safe to run repeatedly.
 */

import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, disconnectDB, getDatabaseTopology } from "../config/database";
import { getMongoUri } from "../config/env";
import { ALL_MODELS } from "../models";

dotenv.config();

interface InitEntryReport {
  modelName: string;
  collectionName: string;
  status: "CREATED" | "EXISTING";
  indexCount: number;
}

export async function initializeDatabase(): Promise<InitEntryReport[]> {
  const mongoUri = getMongoUri();
  await connectDB(mongoUri, { autoCreate: false, autoIndex: false });

  try {
    const topology = await getDatabaseTopology();
    console.log("=== SOCIALSYNC DATABASE INITIALIZATION REPORT ===");
    console.log(`Database Name      : ${topology.dbName}`);
    console.log(`Host               : ${topology.host}`);
    console.log(`Server Version     : ${topology.serverVersion ?? "unknown"}`);
    console.log(
      `Topology           : ${topology.setName ? `Replica Set (${topology.setName})` : "Standalone"}`
    );
    console.log(`Writable Primary   : ${topology.isWritablePrimary}`);
    console.log(`Transactions Ready : ${topology.supportsTransactions}`);

    if (!topology.supportsTransactions) {
      console.warn(
        "WARNING: Standalone MongoDB detected. Multi-document transactions are NOT supported until replica set rs0 is configured."
      );
    }

    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("MongoDB native db handle unavailable after connect.");
    }

    const existingList = await db.listCollections({}, { nameOnly: true }).toArray();
    const existingNames = new Set(existingList.map((c) => c.name));
    const report: InitEntryReport[] = [];

    for (const ModelRef of ALL_MODELS) {
      const collectionName = ModelRef.collection.collectionName;
      let status: "CREATED" | "EXISTING" = "EXISTING";

      if (!existingNames.has(collectionName)) {
        await db.createCollection(collectionName);
        existingNames.add(collectionName);
        status = "CREATED";
      }

      // Idempotently creates missing indexes defined in schema WITHOUT dropping data/existing indexes
      await ModelRef.createIndexes();
      const indexes = await ModelRef.collection.indexes();

      report.push({
        modelName: ModelRef.modelName,
        collectionName,
        status,
        indexCount: indexes.length,
      });
    }

    const createdCount = report.filter((r) => r.status === "CREATED").length;
    const existingCount = report.filter((r) => r.status === "EXISTING").length;

    console.log("-------------------------------------------------");
    for (const row of report) {
      console.log(
        `[${row.status.padEnd(8)}] ${row.collectionName.padEnd(26)} (${row.modelName}, indexes: ${row.indexCount})`
      );
    }
    console.log("-------------------------------------------------");
    console.log(
      `Summary: ${report.length} models processed | ${createdCount} created | ${existingCount} already existed.`
    );
    console.log("Safe to rerun: zero collections dropped, zero documents overwritten.");

    return report;
  } finally {
    await disconnectDB();
  }
}

if (require.main === module) {
  initializeDatabase().catch((err) => {
    console.error("Database initialization failed:", err);
    process.exitCode = 1;
  });
}
