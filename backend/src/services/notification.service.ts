import { Types } from "mongoose";
import { z } from "zod";
import { NOTIFICATION_TYPES, type NotificationType } from "../constants/enums";
import { ERROR_CODES } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { Notification, type INotification } from "../models/Notification";
import { ApiError } from "../utils/ApiError";
import { isValidObjectIdString } from "../utils/tenantQuery";

const createNotificationInputSchema = z
  .object({
    recipientUserId: z
      .string()
      .trim()
      .refine(isValidObjectIdString, "recipientUserId must be a valid ObjectId"),
    type: z.enum(NOTIFICATION_TYPES),
    title: z.string().trim().min(1, "title is required").max(120),
    message: z.string().trim().min(1, "message is required").max(500),
    relatedEntityType: z.string().trim().min(1).max(60).optional(),
    relatedEntityId: z
      .string()
      .trim()
      .refine(isValidObjectIdString, "relatedEntityId must be a valid ObjectId")
      .optional(),
    dedupeKey: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export type CreateNotificationInput = z.infer<
  typeof createNotificationInputSchema
>;

export interface SafeNotificationDto {
  id: string;
  recipientUserId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  isRead: boolean;
  readAt?: Date;
  createdAt?: Date;
}

export interface NotificationRepository {
  create(payload: {
    recipientUserId: Types.ObjectId;
    type: NotificationType;
    title: string;
    message: string;
    relatedEntityType?: string;
    relatedEntityId?: Types.ObjectId;
    dedupeKey?: string;
    isRead: false;
  }): Promise<INotification & { _id: { toString(): string } }>;
  insertMany(
    payloads: Array<{
      recipientUserId: Types.ObjectId;
      type: NotificationType;
      title: string;
      message: string;
      relatedEntityType?: string;
      relatedEntityId?: Types.ObjectId;
      dedupeKey?: string;
      isRead: false;
    }>
  ): Promise<Array<INotification & { _id: { toString(): string } }>>;
}

function createMongooseNotificationRepo(): NotificationRepository {
  return {
    async create(payload) {
      const created = await Notification.create(payload);
      return created.toObject() as unknown as INotification & {
        _id: { toString(): string };
      };
    },
    async insertMany(payloads) {
      const docs = await Notification.insertMany(payloads, { ordered: false });
      return docs.map((d) =>
        typeof d.toObject === "function" ? d.toObject() : d
      ) as unknown as Array<INotification & { _id: { toString(): string } }>;
    },
  };
}

/**
 * Builds a deterministic, bounded deduplication key for persistent DB-level
 * notification idempotency across retries and concurrent transitions.
 */
export function buildNotificationDedupeKey(
  ...parts: ReadonlyArray<string | number>
): string {
  const raw = parts
    .map((part) => String(part).trim().replace(/\s+/g, "_"))
    .filter((part) => part.length > 0)
    .join(":");
  return raw.slice(0, 200);
}

function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  return code === 11000;
}

interface BulkWriteErrorLike {
  code?: unknown;
  writeErrors?: Array<{ code?: unknown }>;
  insertedDocs?: unknown[];
  result?: { insertedCount?: unknown; nInserted?: unknown };
}

function analyzeBulkDuplicateError(err: unknown): {
  allDuplicates: boolean;
  insertedCount: number;
  nonDuplicateErrorCount: number;
} | null {
  if (!err || typeof err !== "object") return null;
  const bulk = err as BulkWriteErrorLike;
  const writeErrors = Array.isArray(bulk.writeErrors) ? bulk.writeErrors : null;

  const insertedCount = Array.isArray(bulk.insertedDocs)
    ? bulk.insertedDocs.length
    : typeof bulk.result?.insertedCount === "number"
      ? bulk.result.insertedCount
      : typeof bulk.result?.nInserted === "number"
        ? bulk.result.nInserted
        : 0;

  if (writeErrors && writeErrors.length > 0) {
    const nonDuplicateErrorCount = writeErrors.filter(
      (we) => we?.code !== 11000
    ).length;
    return {
      allDuplicates: nonDuplicateErrorCount === 0,
      insertedCount,
      nonDuplicateErrorCount,
    };
  }

  if (bulk.code === 11000) {
    return { allDuplicates: true, insertedCount, nonDuplicateErrorCount: 0 };
  }

  return null;
}

export function toSafeNotificationDto(
  doc: INotification & { _id: { toString(): string } }
): SafeNotificationDto {
  return {
    id: doc._id.toString(),
    recipientUserId: doc.recipientUserId.toString(),
    type: doc.type,
    title: doc.title,
    message: doc.message,
    ...(doc.relatedEntityType ? { relatedEntityType: doc.relatedEntityType } : {}),
    ...(doc.relatedEntityId
      ? { relatedEntityId: doc.relatedEntityId.toString() }
      : {}),
    isRead: doc.isRead,
    ...(doc.readAt ? { readAt: doc.readAt } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
  };
}

function toPersistencePayload(parsed: CreateNotificationInput) {
  return {
    recipientUserId: new Types.ObjectId(parsed.recipientUserId),
    type: parsed.type,
    title: parsed.title,
    message: parsed.message,
    ...(parsed.relatedEntityType
      ? { relatedEntityType: parsed.relatedEntityType }
      : {}),
    ...(parsed.relatedEntityId
      ? { relatedEntityId: new Types.ObjectId(parsed.relatedEntityId) }
      : {}),
    ...(parsed.dedupeKey ? { dedupeKey: parsed.dedupeKey } : {}),
    isRead: false as const,
  };
}

export interface NotificationServiceDeps {
  repo?: NotificationRepository;
}

/**
 * Reusable notification foundation backed by the existing `Notification` model.
 *
 * Transaction safety rule:
 * Always call `emitNotificationSafe()` / `emitBulkNotificationsSafe()` ONLY
 * after a MongoDB transaction has committed. They swallow and log failures so
 * notification issues can never roll back or fail a completed business action.
 */
export function createNotificationService(deps: NotificationServiceDeps = {}) {
  const repo = deps.repo ?? createMongooseNotificationRepo();

  return {
    /**
     * Validates and creates a single user notification.
     * Throws `ApiError.badRequest` on invalid input.
     */
    async createNotification(
      input: CreateNotificationInput
    ): Promise<SafeNotificationDto> {
      const parsed = createNotificationInputSchema.safeParse(input);
      if (!parsed.success) {
        throw ApiError.badRequest(
          "Invalid notification payload",
          ERROR_CODES.VALIDATION_ERROR,
          parsed.error.issues.map((issue) => ({
            field: issue.path.map(String).join("."),
            message: issue.message,
          }))
        );
      }

      const created = await repo.create(toPersistencePayload(parsed.data));
      return toSafeNotificationDto(created);
    },

    /**
     * Non-throwing post-commit emitter for business services.
     * Returns the created notification DTO on success, or `null` if skipped/failed.
     */
    async emitNotificationSafe(
      input: CreateNotificationInput
    ): Promise<SafeNotificationDto | null> {
      try {
        const parsed = createNotificationInputSchema.safeParse(input);
        if (!parsed.success) {
          logger.warn(
            {
              type: input?.type,
              issueCount: parsed.error.issues.length,
            },
            "Skipped invalid notification payload"
          );
          return null;
        }
        const created = await repo.create(toPersistencePayload(parsed.data));
        return toSafeNotificationDto(created);
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          logger.debug(
            { type: input?.type },
            "Deduplicated duplicate post-commit notification"
          );
          return null;
        }
        logger.warn(
          {
            type: input?.type,
            errName: err instanceof Error ? err.name : "NotificationError",
          },
          "Post-commit notification creation failed"
        );
        return null;
      }
    },

    /**
     * Non-throwing post-commit bulk emitter. Deduplicates recipients in-batch
     * and relies on sparse unique `dedupeKey` for cross-request DB idempotency.
     * Ignores individual invalid entries and duplicate-key collisions safely so
     * valid non-duplicate recipients still receive notifications.
     */
    async emitBulkNotificationsSafe(
      inputs: readonly CreateNotificationInput[]
    ): Promise<number> {
      if (inputs.length === 0) return 0;

      const seenRecipients = new Set<string>();
      const validPayloads: ReturnType<typeof toPersistencePayload>[] = [];

      for (const item of inputs) {
        const parsed = createNotificationInputSchema.safeParse(item);
        if (!parsed.success) continue;
        const dedupeKey =
          parsed.data.dedupeKey ??
          `${parsed.data.recipientUserId}:${parsed.data.type}:${parsed.data.relatedEntityId ?? ""}`;
        if (seenRecipients.has(dedupeKey)) continue;
        seenRecipients.add(dedupeKey);
        validPayloads.push(toPersistencePayload(parsed.data));
      }

      if (validPayloads.length === 0) return 0;

      try {
        const inserted = await repo.insertMany(validPayloads);
        return inserted.length;
      } catch (err) {
        const bulkDup = analyzeBulkDuplicateError(err);
        if (bulkDup) {
          if (bulkDup.allDuplicates) {
            logger.debug(
              {
                attempted: validPayloads.length,
                insertedCount: bulkDup.insertedCount,
              },
              "Deduplicated post-commit bulk notifications"
            );
            return bulkDup.insertedCount;
          }
          logger.warn(
            {
              attempted: validPayloads.length,
              insertedCount: bulkDup.insertedCount,
              nonDuplicateErrorCount: bulkDup.nonDuplicateErrorCount,
            },
            "Post-commit bulk notification emission partially failed"
          );
          return bulkDup.insertedCount;
        }
        logger.warn(
          {
            attempted: validPayloads.length,
            errName: err instanceof Error ? err.name : "BulkNotificationError",
          },
          "Post-commit bulk notification emission failed"
        );
        return 0;
      }
    },
  };
}

export const defaultNotificationService = createNotificationService();
export type NotificationService = ReturnType<typeof createNotificationService>;
