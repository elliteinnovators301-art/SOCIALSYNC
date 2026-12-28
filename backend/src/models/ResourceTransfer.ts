import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  RESOURCE_TRANSFER_STATUSES,
  type ResourceTransferStatus,
} from "../constants/enums";

/**
 * Append-oriented inter-NGO transfer ledger (no soft-delete flag).
 * Exactly one transfer may exist per approved resourceRequestId.
 */
export interface IResourceTransfer {
  resourceRequestId: Types.ObjectId;
  sourceNgoProfileId: Types.ObjectId;
  receivingNgoProfileId: Types.ObjectId;
  resourceListingId: Types.ObjectId;
  linkedRequirementId?: Types.ObjectId;
  quantityTransferred: number;
  unit: string;
  transferDate: Date;
  status: ResourceTransferStatus;
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  trackingNotes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const resourceTransferSchema = new Schema<IResourceTransfer>(
  {
    resourceRequestId: {
      type: Schema.Types.ObjectId,
      ref: "ResourceRequest",
      required: true,
    },
    sourceNgoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    receivingNgoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
      validate: {
        validator: function (this: unknown, value: unknown) {
          const doc = this as Partial<IResourceTransfer>;
          if (!doc.sourceNgoProfileId || !(value instanceof Types.ObjectId)) {
            return true;
          }
          return !value.equals(doc.sourceNgoProfileId);
        },
        message: "sourceNgoProfileId and receivingNgoProfileId must differ",
      },
    },
    resourceListingId: {
      type: Schema.Types.ObjectId,
      ref: "ResourceListing",
      required: true,
    },
    linkedRequirementId: {
      type: Schema.Types.ObjectId,
      ref: "NGORequirement",
    },
    quantityTransferred: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "quantityTransferred must be a positive safe integer",
      },
    },
    unit: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    transferDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    status: {
      type: String,
      required: true,
      enum: RESOURCE_TRANSFER_STATUSES,
      default: "SCHEDULED",
    },
    verifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    verifiedAt: {
      type: Date,
    },
    trackingNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
  },
  {
    collection: COLLECTION_NAMES.RESOURCE_TRANSFERS,
    timestamps: true,
  }
);

resourceTransferSchema.index(
  { resourceRequestId: 1 },
  { unique: true, name: "uniq_resourceTransfers_requestId" }
);
resourceTransferSchema.index(
  { sourceNgoProfileId: 1, status: 1 },
  { name: "idx_resourceTransfers_source_status" }
);
resourceTransferSchema.index(
  { receivingNgoProfileId: 1, status: 1 },
  { name: "idx_resourceTransfers_receiving_status" }
);

export const ResourceTransfer: Model<IResourceTransfer> =
  (mongoose.models.ResourceTransfer as Model<IResourceTransfer> | undefined) ??
  model<IResourceTransfer>("ResourceTransfer", resourceTransferSchema);

export default ResourceTransfer;
