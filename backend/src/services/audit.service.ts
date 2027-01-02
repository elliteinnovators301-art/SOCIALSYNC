import { Types, type ClientSession } from "mongoose";
import { AuditLog, type IAuditLog } from "../models/AuditLog";
import { User } from "../models/User";
import type { AuthenticatedUser } from "../types/auth.types";
import type { TenantScope } from "../types/authz.types";
import {
  buildPaginatedResult,
  type PaginatedResult,
  type ParsedPagination,
} from "../utils/pagination";
import { isValidObjectIdString } from "../utils/tenantQuery";

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "rawtoken",
  "tokenhash",
  "accesstoken",
  "refreshtoken",
  "resettoken",
  "secret",
  "jwt_secret",
  "jwt_access_secret",
  "csrf_secret",
  "authorization",
  "cookie",
  "set-cookie",
  "receipturl",
  "verificationdocuments",
  "email",
]);

function sanitizeMetadata(input: unknown, depth = 0): unknown {
  if (depth > 4) return "[MAX_DEPTH]";
  if (input === null || input === undefined) return input;
  if (typeof input === "string") return input.slice(0, 500);
  if (typeof input === "number" || typeof input === "boolean") return input;
  if (input instanceof Date) return input.toISOString();
  if (input instanceof Types.ObjectId) return input.toHexString();
  if (Array.isArray(input)) {
    return input.slice(0, 20).map((item) => sanitizeMetadata(item, depth + 1));
  }
  if (typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeMetadata(val, depth + 1);
      }
    }
    return out;
  }
  return String(input).slice(0, 200);
}

export interface SafeAuditLogDto {
  id: string;
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string;
  timestamp: Date;
  metadata: Record<string, unknown>;
  requestId?: string;
  ipAddress?: string;
}

function toSafeAuditDto(
  doc: IAuditLog & { _id: { toString(): string } },
  includeSensitivePlatformFields: boolean,
  actorNameMap?: Map<string, string>
): SafeAuditLogDto {
  const actorIdStr = doc.actorUserId ? doc.actorUserId.toString() : undefined;
  const rawMeta = { ...((doc.metadata ?? {}) as Record<string, unknown>) };
  // Redact free-text moderation/admin reasons from API wire payloads while preserving presence flag.
  if ("reason" in rawMeta && rawMeta.reason !== undefined && rawMeta.reason !== null) {
    rawMeta.hasReason = true;
    rawMeta.reason = "[REDACTED]";
  }
  return {
    id: doc._id.toString(),
    ...(actorIdStr ? { actorUserId: actorIdStr } : {}),
    ...(actorIdStr && actorNameMap
      ? { actorName: actorNameMap.get(actorIdStr) ?? "Deleted User" }
      : {}),
    ...(doc.actorRole ? { actorRole: doc.actorRole } : {}),
    action: doc.action,
    entityType: doc.entityType,
    ...(doc.entityId ? { entityId: doc.entityId.toString() } : {}),
    timestamp: doc.timestamp,
    metadata: rawMeta,
    ...(doc.requestId ? { requestId: doc.requestId } : {}),
    ...(includeSensitivePlatformFields && doc.ipAddress
      ? { ipAddress: doc.ipAddress }
      : {}),
  };
}

async function resolveActorNames(
  rows: Array<{ actorUserId?: Types.ObjectId }>
): Promise<Map<string, string>> {
  const ids = Array.from(
    new Set(
      rows
        .map((r) => (r.actorUserId ? r.actorUserId.toString() : null))
        .filter((v): v is string => Boolean(v))
    )
  );
  if (ids.length === 0) return new Map();
  const users = await User.find({ _id: { $in: ids }, isDeleted: false })
    .select("fullName")
    .lean();
  return new Map(users.map((u) => [u._id.toString(), u.fullName]));
}

export interface RecordAuditInput {
  actor?: Pick<AuthenticatedUser, "id" | "role">;
  actorRoleOverride?: string;
  ngoProfileId?: Types.ObjectId | string;
  action: string;
  entityType: string;
  entityId?: Types.ObjectId | string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  ipAddress?: string;
  session?: ClientSession;
}

/**
 * Append-only audit log writer respecting existing M-03 immutability hooks.
 * Stores `ngoProfileId` inside `metadata.ngoProfileId` so zero schema or index
 * migration is required on `socialsync_db.auditLogs`.
 */
export async function recordAuditLog(input: RecordAuditInput): Promise<void> {
  const actorUserId =
    input.actor?.id && isValidObjectIdString(input.actor.id)
      ? new Types.ObjectId(input.actor.id)
      : undefined;

  const entityId =
    input.entityId instanceof Types.ObjectId
      ? input.entityId
      : isValidObjectIdString(input.entityId)
        ? new Types.ObjectId(input.entityId)
        : undefined;

  const ngoIdStr =
    input.ngoProfileId instanceof Types.ObjectId
      ? input.ngoProfileId.toHexString()
      : isValidObjectIdString(input.ngoProfileId)
        ? input.ngoProfileId
        : undefined;

  const rawMeta: Record<string, unknown> = {
    ...(input.metadata ?? {}),
    ...(ngoIdStr ? { ngoProfileId: ngoIdStr } : {}),
  };
  const safeMeta = sanitizeMetadata(rawMeta) as Record<string, unknown>;

  const payload = {
    ...(actorUserId ? { actorUserId } : {}),
    ...(input.actorRoleOverride || input.actor?.role
      ? { actorRole: (input.actorRoleOverride ?? input.actor?.role)?.slice(0, 40) }
      : {}),
    action: input.action.slice(0, 100),
    entityType: input.entityType.slice(0, 80),
    ...(entityId ? { entityId } : {}),
    timestamp: new Date(),
    metadata: safeMeta,
    ...(input.requestId ? { requestId: input.requestId.slice(0, 120) } : {}),
    ...(input.ipAddress ? { ipAddress: input.ipAddress.slice(0, 64) } : {}),
  };

  if (input.session) {
    await AuditLog.create([payload], { session: input.session });
  } else {
    await AuditLog.create(payload);
  }
}

export async function listPlatformAuditLogs(
  pagination: ParsedPagination,
  filters: {
    action?: string;
    entityType?: string;
    ngoProfileId?: string;
    actorUserId?: string;
    entityId?: string;
    fromDate?: Date;
    toDate?: Date;
  } = {}
): Promise<PaginatedResult<SafeAuditLogDto>> {
  const query: Record<string, unknown> = {};
  if (filters.action) query.action = filters.action;
  if (filters.entityType) query.entityType = filters.entityType;
  if (filters.ngoProfileId && isValidObjectIdString(filters.ngoProfileId)) {
    query["metadata.ngoProfileId"] = filters.ngoProfileId;
  }
  if (filters.actorUserId && isValidObjectIdString(filters.actorUserId)) {
    query.actorUserId = new Types.ObjectId(filters.actorUserId);
  }
  if (filters.entityId && isValidObjectIdString(filters.entityId)) {
    query.entityId = new Types.ObjectId(filters.entityId);
  }
  if (filters.fromDate || filters.toDate) {
    query.timestamp = {
      ...(filters.fromDate ? { $gte: filters.fromDate } : {}),
      ...(filters.toDate ? { $lte: filters.toDate } : {}),
    };
  }

  const [rows, total] = await Promise.all([
    AuditLog.find(query)
      .sort(pagination.sort)
      .skip(pagination.skip)
      .limit(pagination.limit)
      .lean(),
    AuditLog.countDocuments(query),
  ]);
  const actorNameMap = await resolveActorNames(
    rows as Array<{ actorUserId?: Types.ObjectId }>
  );

  return buildPaginatedResult(
    rows.map((r) =>
      toSafeAuditDto(
        r as unknown as IAuditLog & { _id: Types.ObjectId },
        true,
        actorNameMap
      )
    ),
    total,
    pagination.page,
    pagination.limit
  );
}

/**
 * Sanitized tenant-scoped audit log query (D-05 Option A):
 * Strips platform IP addresses and restricts strictly to matching `metadata.ngoProfileId`.
 */
export async function listTenantAuditLogs(
  scope: TenantScope,
  pagination: ParsedPagination,
  filters: { action?: string; entityType?: string } = {}
): Promise<PaginatedResult<SafeAuditLogDto>> {
  const query: Record<string, unknown> = {
    "metadata.ngoProfileId": scope.ngoProfileId.toHexString(),
  };
  if (filters.action) query.action = filters.action;
  if (filters.entityType) query.entityType = filters.entityType;

  const [rows, total] = await Promise.all([
    AuditLog.find(query)
      .sort(pagination.sort)
      .skip(pagination.skip)
      .limit(pagination.limit)
      .lean(),
    AuditLog.countDocuments(query),
  ]);
  const actorNameMap = await resolveActorNames(
    rows as Array<{ actorUserId?: Types.ObjectId }>
  );

  return buildPaginatedResult(
    rows.map((r) =>
      toSafeAuditDto(
        r as unknown as IAuditLog & { _id: Types.ObjectId },
        false,
        actorNameMap
      )
    ),
    total,
    pagination.page,
    pagination.limit
  );
}
