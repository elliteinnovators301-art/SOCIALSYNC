import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  DONATION_STATUSES,
  DONATION_TYPES,
  type DonationStatus,
  type DonationType,
} from "../constants/enums";

/**
 * Append-only sandbox donation ledger.
 * IMPORTANT: No bank credentials, card numbers, CVVs, or real payment data are stored.
 */
export interface IDonation {
  donorUserId: Types.ObjectId;
  campaignId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  requirementId?: Types.ObjectId;
  amountMinor: number;
  currency: string;
  donationType: DonationType;
  /** Always strictly true in sandbox architecture; immutable once saved. */
  isSandbox: boolean;
  sandboxTransactionRef: string;
  idempotencyKey: string;
  donationDate: Date;
  status: DonationStatus;
  failureReason?: string;
  isAnonymous: boolean;
  donorMessage?: string;
  reversalReason?: string;
  reversedBy?: Types.ObjectId;
  reversedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const donationSchema = new Schema<IDonation>(
  {
    donorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
    },
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    requirementId: {
      type: Schema.Types.ObjectId,
      ref: "NGORequirement",
    },
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "amountMinor must be a positive safe integer",
      },
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      default: "INR",
      match: [/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code"],
    },
    donationType: {
      type: String,
      required: true,
      enum: DONATION_TYPES,
      default: "ONE_TIME",
    },
    isSandbox: {
      type: Boolean,
      required: true,
      default: true,
      immutable: true,
      validate: {
        validator: (value: boolean) => value === true,
        message: "Only sandbox donations (isSandbox: true) are permitted",
      },
    },
    sandboxTransactionRef: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
    },
    donationDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    status: {
      type: String,
      required: true,
      enum: DONATION_STATUSES,
      default: "PENDING",
    },
    failureReason: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    isAnonymous: {
      type: Boolean,
      required: true,
      default: false,
    },
    donorMessage: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    reversalReason: {
      type: String,
      trim: true,
      maxlength: 500,
      required: [
        function (this: IDonation) {
          return this.status === "REVERSED";
        },
        "reversalReason is required when status is REVERSED",
      ],
    },
    reversedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [
        function (this: IDonation) {
          return this.status === "REVERSED";
        },
        "reversedBy is required when status is REVERSED",
      ],
    },
    reversedAt: {
      type: Date,
      required: [
        function (this: IDonation) {
          return this.status === "REVERSED";
        },
        "reversedAt is required when status is REVERSED",
      ],
    },
  },
  {
    collection: COLLECTION_NAMES.DONATIONS,
    timestamps: true,
  }
);

donationSchema.index(
  { donorUserId: 1, idempotencyKey: 1 },
  { unique: true, name: "uniq_donations_donor_idempotency" }
);
donationSchema.index(
  { sandboxTransactionRef: 1 },
  { unique: true, name: "uniq_donations_sandboxRef" }
);
donationSchema.index(
  { campaignId: 1, status: 1, donationDate: -1 },
  { name: "idx_donations_campaign_status_date" }
);
donationSchema.index(
  { donorUserId: 1, donationDate: -1 },
  { name: "idx_donations_donor_date" }
);

export const Donation: Model<IDonation> =
  (mongoose.models.Donation as Model<IDonation> | undefined) ??
  model<IDonation>("Donation", donationSchema);

export default Donation;
