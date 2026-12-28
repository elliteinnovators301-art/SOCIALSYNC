import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  MEMBERSHIP_STATUSES,
  NGO_MEMBERSHIP_ROLES,
  type MembershipStatus,
  type NgoMembershipRole,
} from "../constants/enums";

/**
 * Tenant-scoped NGO membership record (Subphase 4.4B).
 * Strictly separate from global `users.role` so:
 * - One user may belong to multiple NGOs with independent roles.
 * - One NGO may have multiple members.
 * - NGO permissions are NEVER derived from `users.role`.
 * - Revocation uses soft status (`REVOKED`) to preserve membership auditability.
 */
export interface INGOMembership {
  userId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  role: NgoMembershipRole;
  status: MembershipStatus;
  sourceInvitationId?: Types.ObjectId;
  invitedByUserId?: Types.ObjectId;
  joinedAt: Date;
  membershipVersion: number;
  suspendedAt?: Date;
  revokedByUserId?: Types.ObjectId;
  revokedAt?: Date;
  statusReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const ngoMembershipSchema = new Schema<INGOMembership>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    role: {
      type: String,
      required: true,
      enum: NGO_MEMBERSHIP_ROLES,
    },
    status: {
      type: String,
      required: true,
      enum: MEMBERSHIP_STATUSES,
      default: "ACTIVE",
    },
    sourceInvitationId: {
      type: Schema.Types.ObjectId,
      ref: "NGOInvitation",
    },
    invitedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    joinedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    membershipVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "membershipVersion must be a positive safe integer",
      },
    },
    suspendedAt: {
      type: Date,
    },
    revokedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [
        function (this: INGOMembership) {
          return this.status === "REVOKED";
        },
        "revokedByUserId is required when status is REVOKED",
      ],
    },
    revokedAt: {
      type: Date,
      required: [
        function (this: INGOMembership) {
          return this.status === "REVOKED";
        },
        "revokedAt is required when status is REVOKED",
      ],
    },
    statusReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    collection: COLLECTION_NAMES.NGO_MEMBERSHIPS,
    timestamps: true,
  }
);

// Enforces unique (userId, ngoProfileId) identity — prevents duplicate memberships.
ngoMembershipSchema.index(
  { userId: 1, ngoProfileId: 1 },
  { unique: true, name: "uniq_ngoMemberships_user_ngo" }
);
// Fast member directory and active owner counts inside transactions.
ngoMembershipSchema.index(
  { ngoProfileId: 1, role: 1, status: 1 },
  { name: "idx_ngoMemberships_ngo_role_status" }
);
// Fast lookup of all NGOs a user belongs to.
ngoMembershipSchema.index(
  { userId: 1, status: 1 },
  { name: "idx_ngoMemberships_user_status" }
);

export const NGOMembership: Model<INGOMembership> =
  (mongoose.models.NGOMembership as Model<INGOMembership> | undefined) ??
  model<INGOMembership>("NGOMembership", ngoMembershipSchema);

export default NGOMembership;
