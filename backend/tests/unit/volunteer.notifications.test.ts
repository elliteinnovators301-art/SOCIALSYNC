import { Types, type ClientSession } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Attendance } from "../../src/models/Attendance";
import { NGOMembership } from "../../src/models/NGOMembership";
import { NGOProfile } from "../../src/models/NGOProfile";
import { VolunteerOpportunity } from "../../src/models/VolunteerOpportunity";
import { VolunteerProfile } from "../../src/models/VolunteerProfile";
import { VolunteerRegistration } from "../../src/models/VolunteerRegistration";
import { VolunteerShift } from "../../src/models/VolunteerShift";
import { AuditLog } from "../../src/models/AuditLog";
import {
  createNotificationService,
  type NotificationRepository,
} from "../../src/services/notification.service";
import { createVolunteerService } from "../../src/services/volunteer.service";
import type { AuthenticatedUser } from "../../src/types/auth.types";
import type { TenantScope } from "../../src/types/authz.types";

function makeFakeSession(onTransactionState?: (active: boolean) => void) {
  return {
    async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
      onTransactionState?.(true);
      try {
        return await fn();
      } finally {
        onTransactionState?.(false);
      }
    },
    async endSession(): Promise<void> {
      return;
    },
  } as unknown as ClientSession;
}

function makeQuery<T>(value: T) {
  const q = {
    select: () => q,
    session: () => q,
    lean: vi.fn().mockResolvedValue(value),
  };
  return q;
}

function makeActor(id: string, role: AuthenticatedUser["role"] = "VOLUNTEER"): AuthenticatedUser {
  return {
    id,
    fullName: "Test User",
    email: "test@example.org",
    role,
    accountStatus: "ACTIVE",
    emailVerified: true,
    tokenVersion: 1,
  };
}

describe("Stage 1 — Volunteer lifecycle notifications (unit)", () => {
  const ngoId = new Types.ObjectId();
  const oppId = new Types.ObjectId();
  const shiftId = new Types.ObjectId();
  const regId = new Types.ObjectId();
  const attId = new Types.ObjectId();
  const volunteerId = new Types.ObjectId();
  const ownerId = new Types.ObjectId();
  const adminId = new Types.ObjectId();
  const coordId = new Types.ObjectId();
  const scope: TenantScope = { ngoProfileId: ngoId };
  const fixedNow = new Date("2027-01-15T10:00:00.000Z");

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupNotificationMock(getInTx?: () => boolean) {
    return {
      emitNotificationSafe: vi.fn().mockImplementation(async () => {
        if (getInTx?.()) throw new Error("Notification emitted inside transaction!");
        return { id: new Types.ObjectId().toHexString() };
      }),
      emitBulkNotificationsSafe: vi.fn().mockImplementation(async (items: unknown[]) => {
        if (getInTx?.()) throw new Error("Bulk notification emitted inside transaction!");
        return items.length;
      }),
    };
  }

  function mockCommonRegistrationGuards(
    registrationMode: "INSTANT_CONFIRMATION" | "NGO_APPROVAL_REQUIRED"
  ) {
    vi.spyOn(VolunteerOpportunity, "findOne").mockReturnValue(
      makeQuery({
        _id: oppId,
        ngoProfileId: ngoId,
        registrationMode,
        title: "Clean Water Drive",
      }) as never
    );
    vi.spyOn(NGOProfile, "findOne").mockReturnValue(
      makeQuery({ _id: ngoId, verificationStatus: "VERIFIED" }) as never
    );
    vi.spyOn(VolunteerShift, "findOne").mockReturnValue(
      makeQuery({
        _id: shiftId,
        title: "Morning Setup",
        maxCapacity: 5,
        confirmedCount: 1,
      }) as never
    );
    vi.spyOn(VolunteerShift, "updateOne").mockResolvedValue({ matchedCount: 1 } as never);
    vi.spyOn(AuditLog, "create").mockResolvedValue([] as never);
  }

  it("emits VOLUNTEER_SHIFT confirmation strictly post-commit for INSTANT_CONFIRMATION", async () => {
    let inTx = false;
    const notif = setupNotificationMock(() => inTx);
    mockCommonRegistrationGuards("INSTANT_CONFIRMATION");
    vi.spyOn(VolunteerRegistration, "create").mockResolvedValue([
      {
        _id: regId,
        toObject: () => ({
          _id: regId,
          volunteerUserId: volunteerId,
          opportunityId: oppId,
          shiftId,
          ngoProfileId: ngoId,
          status: "APPROVED",
          approvedAt: fixedNow,
        }),
      },
    ] as never);

    const service = createVolunteerService({
      startSession: async () => makeFakeSession((v) => { inTx = v; }),
      now: () => fixedNow,
      notificationService: notif,
    });

    const created = await service.registerForShift({
      actor: makeActor(volunteerId.toHexString(), "VOLUNTEER"),
      opportunityId: oppId.toHexString(),
      shiftId: shiftId.toHexString(),
    });

    expect(created.status).toBe("APPROVED");
    expect(notif.emitNotificationSafe).toHaveBeenCalledTimes(1);
    expect(notif.emitNotificationSafe).toHaveBeenCalledWith({
      recipientUserId: volunteerId.toHexString(),
      type: "VOLUNTEER_SHIFT",
      title: "Shift registration confirmed",
      message: 'Your registration for "Morning Setup" (Clean Water Drive) has been confirmed.',
      relatedEntityType: "VolunteerRegistration",
      relatedEntityId: regId.toHexString(),
    });
    expect(notif.emitBulkNotificationsSafe).not.toHaveBeenCalled();
  });

  it("notifies volunteer AND active eligible NGO staff for NGO_APPROVAL_REQUIRED submission", async () => {
    let inTx = false;
    const notif = setupNotificationMock(() => inTx);
    mockCommonRegistrationGuards("NGO_APPROVAL_REQUIRED");
    vi.spyOn(VolunteerRegistration, "create").mockResolvedValue([
      {
        _id: regId,
        toObject: () => ({
          _id: regId,
          volunteerUserId: volunteerId,
          opportunityId: oppId,
          shiftId,
          ngoProfileId: ngoId,
          status: "PENDING",
        }),
      },
    ] as never);
    const membershipSpy = vi.spyOn(NGOMembership, "find").mockReturnValue(
      makeQuery([{ userId: ownerId }, { userId: adminId }, { userId: coordId }]) as never
    );

    const service = createVolunteerService({
      startSession: async () => makeFakeSession((v) => { inTx = v; }),
      now: () => fixedNow,
      notificationService: notif,
    });

    const created = await service.registerForShift({
      actor: makeActor(volunteerId.toHexString(), "VOLUNTEER"),
      opportunityId: oppId.toHexString(),
      shiftId: shiftId.toHexString(),
    });

    expect(created.status).toBe("PENDING");
    expect(membershipSpy).toHaveBeenCalledWith({
      ngoProfileId: ngoId,
      role: { $in: ["NGO_OWNER", "NGO_ADMIN", "COORDINATOR"] },
      status: "ACTIVE",
    });
    expect(notif.emitNotificationSafe).toHaveBeenCalledTimes(1);
    expect(notif.emitNotificationSafe).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: volunteerId.toHexString(),
        type: "VOLUNTEER_SHIFT",
        title: "Shift application submitted",
      })
    );
    expect(notif.emitBulkNotificationsSafe).toHaveBeenCalledTimes(1);
    const bulkPayload = notif.emitBulkNotificationsSafe.mock.calls[0][0] as Array<{
      recipientUserId: string;
      type: string;
      title: string;
    }>;
    expect(bulkPayload.map((p) => p.recipientUserId)).toEqual([
      ownerId.toHexString(),
      adminId.toHexString(),
      coordId.toHexString(),
    ]);
    expect(bulkPayload[0].title).toBe("New volunteer application");
  });

  it("emits zero notifications when duplicate registration triggers 11000", async () => {
    const notif = setupNotificationMock();
    mockCommonRegistrationGuards("INSTANT_CONFIRMATION");
    const dupErr = Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
    vi.spyOn(VolunteerRegistration, "create").mockRejectedValue(dupErr);

    const service = createVolunteerService({
      startSession: async () => makeFakeSession(),
      now: () => fixedNow,
      notificationService: notif,
    });

    await expect(
      service.registerForShift({
        actor: makeActor(volunteerId.toHexString(), "VOLUNTEER"),
        opportunityId: oppId.toHexString(),
        shiftId: shiftId.toHexString(),
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(notif.emitNotificationSafe).not.toHaveBeenCalled();
    expect(notif.emitBulkNotificationsSafe).not.toHaveBeenCalled();
  });

  it("emits notifications for APPROVED, REJECTED, CANCELLED, COMPLETED, and NO_SHOW transitions", async () => {
    const cases = [
      { from: "PENDING", to: "APPROVED", expectedTitle: "Shift registration approved" },
      { from: "PENDING", to: "REJECTED", expectedTitle: "Shift registration rejected" },
      { from: "APPROVED", to: "CANCELLED", expectedTitle: "Shift registration cancelled" },
      { from: "APPROVED", to: "COMPLETED", expectedTitle: "Shift completed" },
      { from: "APPROVED", to: "NO_SHOW", expectedTitle: "Shift marked as no-show" },
    ] as const;

    for (const tc of cases) {
      vi.restoreAllMocks();
      let inTx = false;
      const notif = setupNotificationMock(() => inTx);
      vi.spyOn(VolunteerRegistration, "findOne").mockReturnValue(
        makeQuery({
          _id: regId,
          volunteerUserId: volunteerId,
          shiftId,
          ngoProfileId: ngoId,
          status: tc.from,
        }) as never
      );
      vi.spyOn(VolunteerShift, "updateOne").mockResolvedValue({ matchedCount: 1 } as never);
      vi.spyOn(VolunteerShift, "findById").mockReturnValue(
        makeQuery({ title: "Evening Relief" }) as never
      );
      vi.spyOn(VolunteerRegistration, "findOneAndUpdate").mockReturnValue(
        makeQuery({
          _id: regId,
          volunteerUserId: volunteerId,
          shiftId,
          ngoProfileId: ngoId,
          status: tc.to,
        }) as never
      );
      vi.spyOn(AuditLog, "create").mockResolvedValue([] as never);

      const service = createVolunteerService({
        startSession: async () => makeFakeSession((v) => { inTx = v; }),
        now: () => fixedNow,
        notificationService: notif,
      });

      const updated = await service.updateRegistrationStatus({
        actor: makeActor(adminId.toHexString(), "NGO_ADMIN"),
        scope,
        registrationId: regId.toHexString(),
        dto: { status: tc.to },
      });

      expect(updated.status).toBe(tc.to);
      expect(notif.emitNotificationSafe).toHaveBeenCalledTimes(1);
      expect(notif.emitNotificationSafe).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: volunteerId.toHexString(),
          type: "VOLUNTEER_SHIFT",
          title: tc.expectedTitle,
          relatedEntityType: "VolunteerRegistration",
          relatedEntityId: regId.toHexString(),
        })
      );
    }
  });

  it("emits ZERO notifications on repeated no-op status update", async () => {
    const notif = setupNotificationMock();
    vi.spyOn(VolunteerRegistration, "findOne").mockReturnValue(
      makeQuery({
        _id: regId,
        volunteerUserId: volunteerId,
        shiftId,
        ngoProfileId: ngoId,
        status: "APPROVED",
      }) as never
    );
    vi.spyOn(VolunteerRegistration, "findOneAndUpdate").mockReturnValue(
      makeQuery({
        _id: regId,
        volunteerUserId: volunteerId,
        shiftId,
        ngoProfileId: ngoId,
        status: "APPROVED",
      }) as never
    );

    const service = createVolunteerService({
      startSession: async () => makeFakeSession(),
      now: () => fixedNow,
      notificationService: notif,
    });

    const result = await service.updateRegistrationStatus({
      actor: makeActor(adminId.toHexString(), "NGO_ADMIN"),
      scope,
      registrationId: regId.toHexString(),
      dto: { status: "APPROVED" },
    });

    expect(result.status).toBe("APPROVED");
    expect(notif.emitNotificationSafe).not.toHaveBeenCalled();
  });

  it("notifies active eligible NGO staff (excluding self) on volunteer withdrawal with zero PII", async () => {
    let inTx = false;
    const notif = setupNotificationMock(() => inTx);
    vi.spyOn(VolunteerRegistration, "findOne").mockReturnValue(
      makeQuery({
        _id: regId,
        volunteerUserId: coordId,
        shiftId,
        ngoProfileId: ngoId,
        status: "APPROVED",
      }) as never
    );
    vi.spyOn(VolunteerRegistration, "findOneAndUpdate").mockReturnValue(
      makeQuery({
        _id: regId,
        volunteerUserId: coordId,
        shiftId,
        ngoProfileId: ngoId,
        status: "WITHDRAWN",
        cancelReason: "Private medical appointment",
      }) as never
    );
    vi.spyOn(VolunteerShift, "updateOne").mockResolvedValue({ matchedCount: 1 } as never);
    vi.spyOn(VolunteerShift, "findById").mockReturnValue(
      makeQuery({ title: "Distribution Morning" }) as never
    );
    vi.spyOn(NGOMembership, "find").mockReturnValue(
      makeQuery([{ userId: ownerId }, { userId: adminId }, { userId: coordId }]) as never
    );
    vi.spyOn(AuditLog, "create").mockResolvedValue([] as never);

    const service = createVolunteerService({
      startSession: async () => makeFakeSession((v) => { inTx = v; }),
      now: () => fixedNow,
      notificationService: notif,
    });

    const result = await service.withdrawMyRegistration({
      actor: makeActor(coordId.toHexString(), "NGO_ADMIN"),
      registrationId: regId.toHexString(),
      reason: "Private medical appointment",
    });

    expect(result.status).toBe("WITHDRAWN");
    expect(notif.emitBulkNotificationsSafe).toHaveBeenCalledTimes(1);
    const items = notif.emitBulkNotificationsSafe.mock.calls[0][0] as Array<{
      recipientUserId: string;
      message: string;
      title: string;
    }>;
    // Actor (coordId) excluded from staff notification
    expect(items.map((i) => i.recipientUserId)).toEqual([
      ownerId.toHexString(),
      adminId.toHexString(),
    ]);
    expect(items[0].title).toBe("Volunteer withdrew from shift");
    expect(items[0].message).not.toContain("Private medical appointment");
    expect(items[0].message).not.toContain("test@example.org");
  });

  it("notifies volunteer when attendance is recorded, and skips notification on duplicate (11000)", async () => {
    let inTx = false;
    const notif = setupNotificationMock(() => inTx);
    vi.spyOn(VolunteerRegistration, "findOne").mockReturnValue(
      makeQuery({
        _id: regId,
        volunteerUserId: volunteerId,
        shiftId,
        ngoProfileId: ngoId,
        status: "APPROVED",
      }) as never
    );
    vi.spyOn(VolunteerRegistration, "findOneAndUpdate").mockReturnValue(
      makeQuery({
        _id: regId,
        volunteerUserId: volunteerId,
        shiftId,
        ngoProfileId: ngoId,
        status: "APPROVED",
      }) as never
    );
    vi.spyOn(VolunteerShift, "findById").mockReturnValue(
      makeQuery({ title: "Community Clinic" }) as never
    );
    vi.spyOn(VolunteerProfile, "updateOne").mockResolvedValue({ matchedCount: 1 } as never);
    vi.spyOn(AuditLog, "create").mockResolvedValue([] as never);
    vi.spyOn(Attendance, "create").mockResolvedValue([
      {
        _id: attId,
        toObject: () => ({
          _id: attId,
          registrationId: regId,
          shiftId,
          volunteerUserId: volunteerId,
          ngoProfileId: ngoId,
          status: "PRESENT",
          hoursLogged: 4,
        }),
      },
    ] as never);

    const service = createVolunteerService({
      startSession: async () => makeFakeSession((v) => { inTx = v; }),
      now: () => fixedNow,
      notificationService: notif,
    });

    await service.recordAttendance({
      actor: makeActor(adminId.toHexString(), "NGO_ADMIN"),
      scope,
      registrationId: regId.toHexString(),
      dto: { status: "PRESENT", hoursLogged: 4 },
    });

    expect(notif.emitNotificationSafe).toHaveBeenCalledTimes(1);
    expect(notif.emitNotificationSafe).toHaveBeenCalledWith({
      recipientUserId: volunteerId.toHexString(),
      type: "VOLUNTEER_SHIFT",
      title: "Attendance recorded",
      message: 'Your attendance for "Community Clinic" was recorded as PRESENT (4h).',
      relatedEntityType: "Attendance",
      relatedEntityId: attId.toHexString(),
    });

    // Duplicate attendance throws 11000 and must NOT emit another notification
    vi.spyOn(Attendance, "create").mockRejectedValue(
      Object.assign(new Error("E11000"), { code: 11000 })
    );
    await expect(
      service.recordAttendance({
        actor: makeActor(adminId.toHexString(), "NGO_ADMIN"),
        scope,
        registrationId: regId.toHexString(),
        dto: { status: "PRESENT", hoursLogged: 4 },
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(notif.emitNotificationSafe).toHaveBeenCalledTimes(1);
  });

  it("isolates real notification repository failures without rolling back completed operations", async () => {
    const failingRepo: NotificationRepository = {
      create: vi.fn().mockRejectedValue(new Error("Simulated Mongo write outage")),
      insertMany: vi.fn().mockRejectedValue(new Error("Simulated Mongo bulk outage")),
    };
    const realSafeNotif = createNotificationService({ repo: failingRepo });
    mockCommonRegistrationGuards("INSTANT_CONFIRMATION");
    vi.spyOn(VolunteerRegistration, "create").mockResolvedValue([
      {
        _id: regId,
        toObject: () => ({
          _id: regId,
          volunteerUserId: volunteerId,
          opportunityId: oppId,
          shiftId,
          ngoProfileId: ngoId,
          status: "APPROVED",
          approvedAt: fixedNow,
        }),
      },
    ] as never);

    const service = createVolunteerService({
      startSession: async () => makeFakeSession(),
      now: () => fixedNow,
      notificationService: realSafeNotif,
    });

    const created = await service.registerForShift({
      actor: makeActor(volunteerId.toHexString(), "VOLUNTEER"),
      opportunityId: oppId.toHexString(),
      shiftId: shiftId.toHexString(),
    });

    expect(created.status).toBe("APPROVED");
    expect(failingRepo.create).toHaveBeenCalledTimes(1);
  });
});
