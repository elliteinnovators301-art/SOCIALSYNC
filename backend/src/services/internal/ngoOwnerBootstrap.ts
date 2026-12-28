import mongoose, { Types, type ClientSession } from "mongoose";
import { ERROR_CODES, HTTP_STATUS } from "../../constants/httpStatus";
import { NGOMembership, type INGOMembership } from "../../models/NGOMembership";
import { NGOProfile } from "../../models/NGOProfile";
import { User } from "../../models/User";
import { ApiError } from "../../utils/ApiError";
import { isValidObjectIdString } from "../../utils/tenantQuery";
import { runInTransaction } from "../../utils/transaction";
import type { SafeMembershipDto } from "../membership.service";
import { lockNgoAnchor } from "./ngoAnchor";

export type OwnerBootstrapSource = "NGO_CREATION" | "MIGRATION_BACKFILL";
const VALID_BOOTSTRAP_SOURCES = new Set<string>([
  "NGO_CREATION",
  "MIGRATION_BACKFILL",
]);

function parseBootstrapObjectId(value: string, label: string): Types.ObjectId {
  if (!isValidObjectIdString(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, ERROR_CODES.INVALID_ID);
  }
  return new Types.ObjectId(value);
}

/**
 * INTERNAL BOOTSTRAP CAPABILITY — intentionally isolated from `MembershipService`
 * and NEVER exposed on any HTTP route or controller (FIN-02).
 *
 * Allowed callers (trusted backend workflows only):
 * 1. Future NGO creation service (`bootstrapSource: "NGO_CREATION"`), passing
 *    the same MongoDB transaction `session` that inserted the new `NGOProfile`.
 * 2. One-time operator migration/backfill scripts
 *    (`bootstrapSource: "MIGRATION_BACKFILL"`).
 *
 * Security invariants:
 * - Validates `bootstrapSource` at runtime (never relies on TypeScript alone).
 * - Acquires `lockNgoAnchor()` inside a MongoDB transaction.
 * - Rejects if the NGO already has any `ACTIVE` or `SUSPENDED` `NGO_OWNER`
 *   (use `membershipService.transferOwnership()` to change ownership).
 */
export async function bootstrapInitialOwnerMembership(input: {
  userId: string;
  ngoProfileId: string;
  bootstrapSource: OwnerBootstrapSource;
  session?: ClientSession;
  now?: () => Date;
  startSession?: () => Promise<ClientSession>;
}): Promise<SafeMembershipDto> {
  if (!VALID_BOOTSTRAP_SOURCES.has(input.bootstrapSource)) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "Initial owner creation is restricted to NGO creation or migration backfill",
      ERROR_CODES.FORBIDDEN
    );
  }

  const userObjId = parseBootstrapObjectId(input.userId, "userId");
  const ngoObjId = parseBootstrapObjectId(input.ngoProfileId, "ngoProfileId");
  const nowFn = input.now ?? (() => new Date());
  const startSession =
    input.startSession ?? (() => mongoose.connection.startSession());

  const runWork = async (session: ClientSession): Promise<SafeMembershipDto> => {
    await lockNgoAnchor(ngoObjId, session);

    const [user, ngo] = await Promise.all([
      User.findOne({ _id: userObjId, isDeleted: false })
        .session(session)
        .lean(),
      NGOProfile.findOne({ _id: ngoObjId, isDeleted: false })
        .session(session)
        .lean(),
    ]);
    if (!user) {
      throw ApiError.notFound("User not found");
    }
    if (!ngo) {
      throw ApiError.notFound("NGO profile not found");
    }

    const existingOwner = await NGOMembership.findOne({
      ngoProfileId: ngoObjId,
      role: "NGO_OWNER",
      status: { $in: ["ACTIVE", "SUSPENDED"] },
    })
      .select("_id")
      .session(session)
      .lean();
    if (existingOwner) {
      throw ApiError.conflict(
        "NGO already has an owner; use ownership transfer instead",
        ERROR_CODES.CONFLICT
      );
    }

    const [created] = await NGOMembership.create(
      [
        {
          userId: userObjId,
          ngoProfileId: ngoObjId,
          role: "NGO_OWNER",
          status: "ACTIVE",
          joinedAt: nowFn(),
          membershipVersion: 1,
        },
      ],
      { session }
    );
    const obj = created.toObject() as unknown as INGOMembership & {
      _id: Types.ObjectId;
    };

    return {
      id: obj._id.toString(),
      userId: obj.userId.toString(),
      ngoProfileId: obj.ngoProfileId.toString(),
      role: obj.role,
      status: obj.status,
      membershipVersion: obj.membershipVersion,
      joinedAt: obj.joinedAt,
      ...(obj.createdAt ? { createdAt: obj.createdAt } : {}),
      ...(obj.updatedAt ? { updatedAt: obj.updatedAt } : {}),
    };
  };

  if (input.session) {
    return runWork(input.session);
  }
  const tx = await runInTransaction(startSession, runWork);
  return tx.value;
}
