import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  FULFILLMENT_VERIFICATION_STATUSES,
  type FulfillmentVerificationStatus,
} from "../constants/enums";
import { SAFE_URL_ARRAY_VALIDATOR } from "../utils/urlValidator";

/**
 * Append-only fulfillment verification ledger preventing double-counting via
 * two unique partial indexes on contributionId and resourceTransferId.
 */
export interface IRequirementFulfillment {
  requirementId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  contributionId?: Types.ObjectId;
  resourceTransferId?: Types.ObjectId;
  fulfilledQuantity: number;
  unit: string;
  fulfillmentDate: Date;
  verificationStatus: FulfillmentVerificationStatus;
  evidenceUrls: string[];
  recordedBy: Types.ObjectId;
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  notes?: string;
  verificationNotes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const requirementFulfillmentSchema = new Schema<IRequirementFulfillment>(
  {
    requirementId: {
      type: Schema.Types.ObjectId,
      ref: "NGORequirement",
      required: true,
    },
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    contributionId: {
      type: Schema.Types.ObjectId,
      ref: "Contribution",
      validate: {
        validator: function (
          this: IRequirementFulfillment,
          value: Types.ObjectId | undefined
        ) {
          return !(value && this.resourceTransferId);
        },
        message:
          "A fulfillment record cannot reference both contributionId and resourceTransferId",
      },
    },
    resourceTransferId: {
      type: Schema.Types.ObjectId,
      ref: "ResourceTransfer",
    },
    fulfilledQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "fulfilledQuantity must be a positive safe integer",
      },
    },
    unit: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    fulfillmentDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: FULFILLMENT_VERIFICATION_STATUSES,
      default: "PENDING",
    },
    evidenceUrls: {
      type: [String],
      default: [],
      validate: SAFE_URL_ARRAY_VALIDATOR,
    },
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    verifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    verifiedAt: {
      type: Date,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    verificationNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
  },
  {
    collection: COLLECTION_NAMES.REQUIREMENT_FULFILLMENTS,
    timestamps: true,
  }
);

requirementFulfillmentSchema.index(
  { contributionId: 1 },
  {
    unique: true,
    name: "uniq_requirementFulfillments_contributionId",
    partialFilterExpression: { contributionId: { $type: "objectId" } },
  }
);
requirementFulfillmentSchema.index(
  { resourceTransferId: 1 },
  {
    unique: true,
    name: "uniq_requirementFulfillments_resourceTransferId",
    partialFilterExpression: { resourceTransferId: { $type: "objectId" } },
  }
);
requirementFulfillmentSchema.index(
  { requirementId: 1, fulfillmentDate: -1 },
  { name: "idx_requirementFulfillments_requirement_date" }
);
requirementFulfillmentSchema.index(
  { ngoProfileId: 1, verificationStatus: 1 },
  { name: "idx_requirementFulfillments_ngo_verification" }
);
requirementFulfillmentSchema.index(
  { verificationStatus: 1, createdAt: -1 },
  { name: "idx_requirementFulfillments_verification_created" }
);

export const RequirementFulfillment: Model<IRequirementFulfillment> =
  (mongoose.models
    .RequirementFulfillment as Model<IRequirementFulfillment> | undefined) ??
  model<IRequirementFulfillment>(
    "RequirementFulfillment",
    requirementFulfillmentSchema
  );

export default RequirementFulfillment;
