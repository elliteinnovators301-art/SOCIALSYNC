import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { Notification } from "../../src/models/Notification";
import {
  buildNotificationDedupeKey,
  createNotificationService,
  toSafeNotificationDto,
  type NotificationRepository,
} from "../../src/services/notification.service";
import {
  emptyNotificationActionBodySchema,
  listNotificationsQuerySchema,
} from "../../src/validators/finance.validators";
import { registerSchema } from "../../src/validators/auth.validators";
import { createAuthService } from "../../src/services/auth.service";

describe("Module 6 Stage 1 — Notification Hardening & Deduplication Unit Tests", () => {
  it("declares recipient_read_created, recipient_created, and sparse unique dedupeKey indexes", () => {
    const indexes = Notification.schema.indexes();
    const byName = new Map(
      indexes.map(([spec, opts]) => [opts.name, { spec, opts }])
    );

    expect(byName.get("idx_notifications_recipient_read_created")?.spec).toEqual({
      recipientUserId: 1,
      isRead: 1,
      createdAt: -1,
    });
    expect(byName.get("idx_notifications_recipient_created")?.spec).toEqual({
      recipientUserId: 1,
      createdAt: -1,
    });
    const dedupeIdx = byName.get("uniq_notifications_dedupeKey");
    expect(dedupeIdx?.spec).toEqual({ dedupeKey: 1 });
    expect(dedupeIdx?.opts.unique).toBe(true);
    expect(dedupeIdx?.opts.sparse).toBe(true);
  });

  it("builds deterministic, whitespace-normalized, bounded dedupe keys", () => {
    const k1 = buildNotificationDedupeKey(
      "resource_request",
      "507f1f77bcf86cd799439011",
      "decided",
      "APPROVED",
      "507f1f77bcf86cd799439012"
    );
    const k2 = buildNotificationDedupeKey(
      "resource_request",
      "507f1f77bcf86cd799439011",
      "decided",
      "APPROVED",
      "507f1f77bcf86cd799439012"
    );
    expect(k1).toBe(k2);
    expect(k1).toBe(
      "resource_request:507f1f77bcf86cd799439011:decided:APPROVED:507f1f77bcf86cd799439012"
    );

    const longKey = buildNotificationDedupeKey("prefix", "x".repeat(250));
    expect(longKey.length).toBeLessThanOrEqual(200);
  });

  it("maps raw Mongoose documents to SafeNotificationDto without internal fields", () => {
    const id = new Types.ObjectId();
    const recipient = new Types.ObjectId();
    const rel = new Types.ObjectId();
    const createdAt = new Date("2027-01-01T10:00:00.000Z");
    const updatedAt = new Date("2027-01-01T10:05:00.000Z");
    const readAt = new Date("2027-01-01T10:05:00.000Z");

    const dto = toSafeNotificationDto({
      _id: id,
      __v: 0,
      recipientUserId: recipient,
      type: "RESOURCE_REQUEST",
      title: "New request",
      message: "Partner NGO requested supplies.",
      relatedEntityType: "ResourceRequest",
      relatedEntityId: rel,
      isRead: true,
      readAt,
      dedupeKey: "resource_request:abc:created:def",
      createdAt,
      updatedAt,
    } as Parameters<typeof toSafeNotificationDto>[0]);

    expect(dto).toEqual({
      id: id.toString(),
      recipientUserId: recipient.toString(),
      type: "RESOURCE_REQUEST",
      title: "New request",
      message: "Partner NGO requested supplies.",
      relatedEntityType: "ResourceRequest",
      relatedEntityId: rel.toString(),
      isRead: true,
      readAt,
      createdAt,
    });
    expect("_id" in dto).toBe(false);
    expect("__v" in dto).toBe(false);
    expect("updatedAt" in dto).toBe(false);
    expect("dedupeKey" in dto).toBe(false);
  });

  it("handles Mongo duplicate-key (11000) safely in emitNotificationSafe", async () => {
    const dupErr = Object.assign(new Error("E11000 duplicate key"), {
      code: 11000,
    });
    const repo: NotificationRepository = {
      create: vi.fn().mockRejectedValue(dupErr),
      insertMany: vi.fn().mockResolvedValue([]),
    };
    const svc = createNotificationService({ repo });
    const res = await svc.emitNotificationSafe({
      recipientUserId: new Types.ObjectId().toString(),
      type: "RESOURCE_REQUEST",
      title: "Dup test",
      message: "Should safely suppress 11000.",
      dedupeKey: "resource_request:1:created:u1",
    });
    expect(res).toBeNull();
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it("deduplicates by dedupeKey in-batch and handles partial MongoBulkWriteError safely", async () => {
    const recipient1 = new Types.ObjectId().toString();
    const recipient2 = new Types.ObjectId().toString();
    const partialErr = Object.assign(new Error("Bulk write duplicate"), {
      code: 11000,
      writeErrors: [{ code: 11000 }],
      insertedDocs: [{ _id: new Types.ObjectId() }],
    });
    const repo: NotificationRepository = {
      create: vi.fn(),
      insertMany: vi.fn().mockRejectedValue(partialErr),
    };
    const svc = createNotificationService({ repo });

    const count = await svc.emitBulkNotificationsSafe([
      {
        recipientUserId: recipient1,
        type: "RESOURCE_TRANSFER",
        title: "Transfer sent",
        message: "In transit.",
        dedupeKey: `resource_transfer:t1:status:IN_TRANSIT:${recipient1}`,
      },
      {
        recipientUserId: recipient1,
        type: "RESOURCE_TRANSFER",
        title: "Transfer sent duplicate",
        message: "Duplicate dedupe key in same batch.",
        dedupeKey: `resource_transfer:t1:status:IN_TRANSIT:${recipient1}`,
      },
      {
        recipientUserId: recipient2,
        type: "RESOURCE_TRANSFER",
        title: "Transfer sent",
        message: "In transit.",
        dedupeKey: `resource_transfer:t1:status:IN_TRANSIT:${recipient2}`,
      },
    ]);

    expect(repo.insertMany).toHaveBeenCalledTimes(1);
    const sentPayloads = (repo.insertMany as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(sentPayloads).toHaveLength(2);
    expect(count).toBe(1);
  });

  it("validates listNotificationsQuerySchema strictly with optional type filter", () => {
    expect(
      listNotificationsQuerySchema.safeParse({
        page: "1",
        limit: "10",
        isRead: "false",
        type: "RESOURCE_REQUEST",
      }).success
    ).toBe(true);

    expect(
      listNotificationsQuerySchema.safeParse({ type: "INVALID_TYPE" }).success
    ).toBe(false);

    expect(
      listNotificationsQuerySchema.safeParse({ isRead: "maybe" }).success
    ).toBe(false);

    expect(
      listNotificationsQuerySchema.safeParse({ unexpectedParam: "1" }).success
    ).toBe(false);
  });

  it("validates emptyNotificationActionBodySchema rejects non-empty mutation bodies", () => {
    expect(emptyNotificationActionBodySchema.safeParse(undefined).success).toBe(
      true
    );
    expect(emptyNotificationActionBodySchema.safeParse({}).success).toBe(true);
    expect(
      emptyNotificationActionBodySchema.safeParse({ isRead: false }).success
    ).toBe(false);
    expect(
      emptyNotificationActionBodySchema.safeParse({
        recipientUserId: new Types.ObjectId().toString(),
      }).success
    ).toBe(false);
  });

  it("requires acceptTerms: true in registerSchema and authService.register", async () => {
    expect(
      registerSchema.safeParse({
        fullName: "Consent Test",
        email: "consent@example.org",
        password: "SafePassword123",
      }).success
    ).toBe(false);

    expect(
      registerSchema.safeParse({
        fullName: "Consent Test",
        email: "consent@example.org",
        password: "SafePassword123",
        acceptTerms: false,
      }).success
    ).toBe(false);

    expect(
      registerSchema.safeParse({
        fullName: "Consent Test",
        email: "consent@example.org",
        password: "SafePassword123",
        acceptTerms: true,
      }).success
    ).toBe(true);

    const svc = createAuthService({
      env: {
        NODE_ENV: "test",
        JWT_ACCESS_SECRET: "stage1-auth-test-secret-at-least-32-chars!!",
        JWT_ACCESS_EXPIRES_IN: "15m",
        JWT_ISSUER: "socialsync-api",
        JWT_AUDIENCE: "socialsync-web",
        BCRYPT_ROUNDS: 4,
        REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: true,
        passwordResetTtlMs: 3_600_000,
        emailVerificationTtlMs: 86_400_000,
        EMAIL_PROVIDER: "disabled",
      },
      recordRegistrationConsent: vi.fn(),
    });

    await expect(
      svc.register({
        fullName: "Bypass Attempt",
        email: "bypass@example.org",
        password: "SafePassword123",
        acceptTerms: false as unknown as true,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "CONSENT_REQUIRED" });
  });
});
