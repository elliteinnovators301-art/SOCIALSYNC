import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  CONSENT_STATUSES,
  CONSENT_TYPES,
  type ConsentStatus,
  type ConsentType,
} from "../constants/enums";

/**
 * Immutable consent history record (no soft-delete flag).
 */
export interface IConsentRecord {
  userId: Types.ObjectId;
  consentType: ConsentType;
  status: ConsentStatus;
  policyVersion: string;
  consentedAt: Date;
  withdrawnAt?: Date;
  campaignId?: Types.ObjectId;
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const consentRecordSchema = new Schema<IConsentRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    consentType: {
      type: String,
      required: true,
      enum: CONSENT_TYPES,
    },
    status: {
      type: String,
      required: true,
      enum: CONSENT_STATUSES,
    },
    policyVersion: {
      type: String,
      required: true,
      trim: true,
      default: "1.0",
      maxlength: 20,
    },
    consentedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    withdrawnAt: {
      type: Date,
      required: [
        function (this: IConsentRecord) {
          return this.status === "WITHDRAWN";
        },
        "withdrawnAt is required when status is WITHDRAWN",
      ],
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    collection: COLLECTION_NAMES.CONSENT_RECORDS,
    timestamps: true,
  }
);

consentRecordSchema.index(
  { userId: 1, consentType: 1, consentedAt: -1 },
  { name: "idx_consentRecords_user_type_consentedAt" }
);
consentRecordSchema.index(
  { campaignId: 1, consentType: 1 },
  { sparse: true, name: "idx_consentRecords_campaign_type" }
);

/**
 * M-03 Immutability safeguard: preserve versioned consent history.
 * Recording a withdrawal MUST create a NEW ConsentRecord (status: 'WITHDRAWN',
 * withdrawnAt) rather than mutating or deleting an existing historical record.
 */
const BLOCKED_CONSENT_MUTATIONS = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
] as const;

for (const op of BLOCKED_CONSENT_MUTATIONS) {
  consentRecordSchema.pre(op, function () {
    throw new Error(
      `ConsentRecord history is immutable (${op} is prohibited). Insert a new record instead.`
    );
  });
}

consentRecordSchema.pre("save", function () {
  if (!this.isNew) {
    throw new Error(
      "ConsentRecord history is immutable. Insert a new ConsentRecord to record withdrawal or update."
    );
  }
});

export const ConsentRecord: Model<IConsentRecord> =
  (mongoose.models.ConsentRecord as Model<IConsentRecord> | undefined) ??
  model<IConsentRecord>("ConsentRecord", consentRecordSchema);

export default ConsentRecord;
