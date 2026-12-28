import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  RESOURCE_REQUEST_APPROVAL_STATUSES,
  RESOURCE_REQUEST_FULFILLMENT_STATUSES,
  type ResourceRequestApprovalStatus,
  type ResourceRequestFulfillmentStatus,
} from "../constants/enums";

export interface IResourceRequest {
  requestingNgoProfileId: Types.ObjectId;
  ownerNgoProfileId: Types.ObjectId;
  resourceListingId: Types.ObjectId;
  linkedRequirementId?: Types.ObjectId;
  requestedQuantity: number;
  requestDate: Date;
  justification?: string;
  approvalStatus: ResourceRequestApprovalStatus;
  fulfillmentStatus: ResourceRequestFulfillmentStatus;
  decidedByUserId?: Types.ObjectId;
  decidedAt?: Date;
  decisionNotes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const resourceRequestSchema = new Schema<IResourceRequest>(
  {
    requestingNgoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
      validate: {
        validator: function (this: unknown, value: unknown) {
          const doc = this as Partial<IResourceRequest>;
          if (!doc.ownerNgoProfileId || !(value instanceof Types.ObjectId)) {
            return true;
          }
          return !value.equals(doc.ownerNgoProfileId);
        },
        message: "An NGO cannot request its own surplus resource listing",
      },
    },
    ownerNgoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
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
    requestedQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "requestedQuantity must be a positive safe integer",
      },
    },
    requestDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    justification: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    approvalStatus: {
      type: String,
      required: true,
      enum: RESOURCE_REQUEST_APPROVAL_STATUSES,
      default: "PENDING",
    },
    fulfillmentStatus: {
      type: String,
      required: true,
      enum: RESOURCE_REQUEST_FULFILLMENT_STATUSES,
      default: "NOT_STARTED",
    },
    decidedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    decidedAt: {
      type: Date,
    },
    decisionNotes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    collection: COLLECTION_NAMES.RESOURCE_REQUESTS,
    timestamps: true,
  }
);

resourceRequestSchema.index(
  { ownerNgoProfileId: 1, approvalStatus: 1 },
  { name: "idx_resourceRequests_owner_approval" }
);
resourceRequestSchema.index(
  { requestingNgoProfileId: 1, approvalStatus: 1 },
  { name: "idx_resourceRequests_requester_approval" }
);
resourceRequestSchema.index(
  { resourceListingId: 1, approvalStatus: 1 },
  { name: "idx_resourceRequests_listing_approval" }
);

export const ResourceRequest: Model<IResourceRequest> =
  (mongoose.models.ResourceRequest as Model<IResourceRequest> | undefined) ??
  model<IResourceRequest>("ResourceRequest", resourceRequestSchema);

export default ResourceRequest;
