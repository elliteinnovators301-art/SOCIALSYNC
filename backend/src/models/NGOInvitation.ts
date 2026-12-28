import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  INVITATION_EMAIL_DELIVERY_STATUSES,
  INVITATION_STATUSES,
  NGO_INVITABLE_ROLES,
  type InvitationEmailDeliveryStatus,
  type InvitationStatus,
  type NgoInvitableRole,
} from "../constants/enums";

/**
 * Secure single-use NGO membership invitation (Subphase 4.4B).
 * Security invariants:
 * - Stores ONLY SHA-256 `tokenHash` (`select: false`); raw tokens are never persisted or logged.
 * - `role` enum (`NGO_INVITABLE_ROLES`) strictly excludes `NGO_OWNER`.
 * - Partial unique index prevents duplicate `PENDING` invitations per `(ngoProfileId, email)`.
 */
export interface INGOInvitation {
  ngoProfileId: Types.ObjectId;
  invitedByUserId: Types.ObjectId;
  email: string;
  role: NgoInvitableRole;
  tokenHash: string;
  /** Monotonic fencing counter incremented on every token rotation/reissue (FIN-01). */
  tokenVersion: number;
  status: InvitationStatus;
  expiresAt: Date;
  acceptedByUserId?: Types.ObjectId;
  acceptedAt?: Date;
  revokedByUserId?: Types.ObjectId;
  revokedAt?: Date;
  revokeReason?: string;
  emailDeliveryStatus: InvitationEmailDeliveryStatus;
  emailDeliveryAttempts: number;
  lastEmailAttemptAt?: Date;
  emailDeliveryProvider?: string;
  reissuedAt?: Date;
  reissuedByUserId?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const ngoInvitationSchema = new Schema<INGOInvitation>(
  {
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    invitedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid invitee email format"],
    },
    role: {
      type: String,
      required: true,
      enum: NGO_INVITABLE_ROLES,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
      match: [/^[a-f0-9]{64}$/, "tokenHash must be a 64-char SHA-256 hex digest"],
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "tokenVersion must be a positive safe integer",
      },
    },
    status: {
      type: String,
      required: true,
      enum: INVITATION_STATUSES,
      default: "PENDING",
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    acceptedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [
        function (this: INGOInvitation) {
          return this.status === "ACCEPTED";
        },
        "acceptedByUserId is required when status is ACCEPTED",
      ],
    },
    acceptedAt: {
      type: Date,
      required: [
        function (this: INGOInvitation) {
          return this.status === "ACCEPTED";
        },
        "acceptedAt is required when status is ACCEPTED",
      ],
    },
    revokedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [
        function (this: INGOInvitation) {
          return this.status === "REVOKED";
        },
        "revokedByUserId is required when status is REVOKED",
      ],
    },
    revokedAt: {
      type: Date,
      required: [
        function (this: INGOInvitation) {
          return this.status === "REVOKED";
        },
        "revokedAt is required when status is REVOKED",
      ],
    },
    revokeReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    emailDeliveryStatus: {
      type: String,
      required: true,
      enum: INVITATION_EMAIL_DELIVERY_STATUSES,
      default: "PENDING",
    },
    emailDeliveryAttempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "emailDeliveryAttempts must be a non-negative safe integer",
      },
    },
    lastEmailAttemptAt: {
      type: Date,
    },
    emailDeliveryProvider: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    reissuedAt: {
      type: Date,
    },
    reissuedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    collection: COLLECTION_NAMES.NGO_INVITATIONS,
    timestamps: true,
  }
);

// Fast atomic lookup during single-use acceptance.
ngoInvitationSchema.index(
  { tokenHash: 1 },
  { unique: true, name: "uniq_ngoInvitations_tokenHash" }
);
// Prevent duplicate PENDING invitations for the same NGO + normalized email.
ngoInvitationSchema.index(
  { ngoProfileId: 1, email: 1 },
  {
    unique: true,
    name: "uniq_ngoInvitations_pending_ngo_email",
    partialFilterExpression: { status: "PENDING" },
  }
);
// Fast tenant invitation listing and expiry sweep.
ngoInvitationSchema.index(
  { ngoProfileId: 1, status: 1, expiresAt: 1 },
  { name: "idx_ngoInvitations_ngo_status_expires" }
);

export const NGOInvitation: Model<INGOInvitation> =
  (mongoose.models.NGOInvitation as Model<INGOInvitation> | undefined) ??
  model<INGOInvitation>("NGOInvitation", ngoInvitationSchema);

export default NGOInvitation;
