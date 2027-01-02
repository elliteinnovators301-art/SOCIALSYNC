import mongoose, { Schema, Types, model, type Model } from "mongoose";
import { COLLECTION_NAMES } from "../constants/enums";

/**
 * Append-only security, moderation, and financial activity log.
 * Read-only access restricted strictly to MODERATOR role.
 * NEVER store plaintext passwords, JWTs, cookies, or secrets inside metadata.
 */
export interface IAuditLog {
  actorUserId?: Types.ObjectId;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: Types.ObjectId;
  timestamp: Date;
  metadata: Record<string, unknown>;
  requestId?: string;
  ipAddress?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    actorRole: {
      type: String,
      trim: true,
      maxlength: 40,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    entityId: {
      type: Schema.Types.ObjectId,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    requestId: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    ipAddress: {
      type: String,
      trim: true,
      maxlength: 64,
    },
  },
  {
    collection: COLLECTION_NAMES.AUDIT_LOGS,
    timestamps: true,
  }
);

auditLogSchema.index(
  { actorUserId: 1, timestamp: -1 },
  { name: "idx_auditLogs_actor_timestamp" }
);
auditLogSchema.index(
  { entityType: 1, entityId: 1, timestamp: -1 },
  { name: "idx_auditLogs_entity_timestamp" }
);
auditLogSchema.index(
  { action: 1, timestamp: -1 },
  { name: "idx_auditLogs_action_timestamp" }
);
auditLogSchema.index(
  { timestamp: -1 },
  { name: "idx_auditLogs_timestamp_desc" }
);
auditLogSchema.index(
  { "metadata.ngoProfileId": 1, timestamp: -1 },
  { name: "idx_auditLogs_ngo_timestamp" }
);

/**
 * M-03 Immutability safeguard: audit logs are append-only historical records.
 * Creating new records (save/create/insertMany) remains permitted.
 */
const BLOCKED_AUDIT_MUTATIONS = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
] as const;

for (const op of BLOCKED_AUDIT_MUTATIONS) {
  auditLogSchema.pre(op, function () {
    throw new Error(`AuditLog records are immutable (${op} is prohibited).`);
  });
}

auditLogSchema.pre("save", function () {
  if (!this.isNew) {
    throw new Error("AuditLog records are immutable and cannot be modified.");
  }
});

export const AuditLog: Model<IAuditLog> =
  (mongoose.models.AuditLog as Model<IAuditLog> | undefined) ??
  model<IAuditLog>("AuditLog", auditLogSchema);

export default AuditLog;
