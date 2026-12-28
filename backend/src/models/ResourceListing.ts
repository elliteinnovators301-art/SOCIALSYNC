import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  RESOURCE_CATEGORIES,
  RESOURCE_CONDITIONS,
  RESOURCE_LISTING_STATUSES,
  type ResourceCategory,
  type ResourceCondition,
  type ResourceListingStatus,
} from "../constants/enums";

export interface IResourceListingLocation {
  city: string;
  state: string;
  country: string;
  addressLine?: string;
}

/**
 * Outgoing surplus inventory offered for inter-NGO redistribution.
 * Must NOT double-count stock declared in ngoRequirements.onHandQuantity.
 */
export interface IResourceListing {
  ngoProfileId: Types.ObjectId;
  category: ResourceCategory;
  resourceName: string;
  description?: string;
  totalQuantity: number;
  allocatedQuantity: number;
  availableQuantity: number;
  unit: string;
  condition: ResourceCondition;
  location: IResourceListingLocation;
  expiryDate?: Date;
  status: ResourceListingStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

const listingLocationSchema = new Schema<IResourceListingLocation>(
  {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
    addressLine: { type: String, trim: true, maxlength: 200 },
  },
  { _id: false }
);

const resourceListingSchema = new Schema<IResourceListing>(
  {
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    category: {
      type: String,
      required: true,
      enum: RESOURCE_CATEGORIES,
    },
    resourceName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    totalQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "totalQuantity must be a positive safe integer",
      },
    },
    allocatedQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isSafeInteger,
          message: "allocatedQuantity must be a non-negative safe integer",
        },
        {
          validator: function (this: unknown, value: number) {
            const doc = this as Partial<IResourceListing>;
            if (typeof doc.totalQuantity !== "number") return true;
            return value <= doc.totalQuantity;
          },
          message: "allocatedQuantity cannot exceed totalQuantity",
        },
      ],
    },
    availableQuantity: {
      type: Number,
      required: true,
      default: function (this: IResourceListing) {
        return Math.max(0, this.totalQuantity - (this.allocatedQuantity ?? 0));
      },
      min: 0,
      validate: [
        {
          validator: Number.isSafeInteger,
          message: "availableQuantity must be a non-negative safe integer",
        },
        {
          validator: function (this: unknown, value: number) {
            const doc = this as Partial<IResourceListing>;
            // Query updates lack full sibling fields; enforce via atomic pipeline in services.
            if (typeof doc.totalQuantity !== "number") return true;
            const expected = Math.max(
              0,
              doc.totalQuantity - (doc.allocatedQuantity ?? 0)
            );
            return value === expected;
          },
          message:
            "availableQuantity must equal max(0, totalQuantity - allocatedQuantity)",
        },
      ],
    },
    unit: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    condition: {
      type: String,
      required: true,
      enum: RESOURCE_CONDITIONS,
      default: "NEW",
    },
    location: {
      type: listingLocationSchema,
      required: true,
    },
    expiryDate: {
      type: Date,
    },
    status: {
      type: String,
      required: true,
      enum: RESOURCE_LISTING_STATUSES,
      default: "AVAILABLE",
    },
  },
  {
    collection: COLLECTION_NAMES.RESOURCE_LISTINGS,
    timestamps: true,
  }
);

resourceListingSchema.index(
  { status: 1, category: 1, "location.city": 1, availableQuantity: -1 },
  { name: "idx_resourceListings_search" }
);
resourceListingSchema.index(
  { ngoProfileId: 1, status: 1 },
  { name: "idx_resourceListings_ngo_status" }
);
resourceListingSchema.index(
  { expiryDate: 1 },
  { sparse: true, name: "idx_resourceListings_expiry" }
);

export const ResourceListing: Model<IResourceListing> =
  (mongoose.models.ResourceListing as Model<IResourceListing> | undefined) ??
  model<IResourceListing>("ResourceListing", resourceListingSchema);

export default ResourceListing;
