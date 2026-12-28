import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  REQUIREMENT_STATUSES,
  RESOURCE_CATEGORIES,
  URGENCY_LEVELS,
  type RequirementStatus,
  type ResourceCategory,
  type UrgencyLevel,
} from "../constants/enums";

export interface IRequirementLocation {
  city: string;
  state: string;
  country: string;
  serviceArea?: string;
}

/**
 * Quantity invariants:
 * - onHandQuantity: pre-existing stock held by NGO (NOT listed in resourceListings)
 * - fulfilledQuantity: verified new quantity from append-only requirementFulfillments
 * - onHandQuantity + fulfilledQuantity <= requiredQuantity
 * - shortageQuantity = Math.max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))
 */
export interface INGORequirement {
  ngoProfileId: Types.ObjectId;
  campaignId?: Types.ObjectId;
  category: ResourceCategory;
  resourceName: string;
  description?: string;
  unit: string;
  requiredQuantity: number;
  onHandQuantity: number;
  fulfilledQuantity: number;
  shortageQuantity: number;
  urgency: UrgencyLevel;
  requiredSkills: string[];
  location: IRequirementLocation;
  requiredByDate: Date;
  status: RequirementStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

const requirementLocationSchema = new Schema<IRequirementLocation>(
  {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
    serviceArea: { type: String, trim: true, maxlength: 120 },
  },
  { _id: false }
);

const ngoRequirementSchema = new Schema<INGORequirement>(
  {
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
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
    unit: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: "units",
      maxlength: 40,
    },
    requiredQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "requiredQuantity must be a positive safe integer",
      },
    },
    onHandQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "onHandQuantity must be a non-negative safe integer",
      },
    },
    fulfilledQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isSafeInteger,
          message: "fulfilledQuantity must be a non-negative safe integer",
        },
        {
          validator: function (this: unknown, value: number) {
            const doc = this as Partial<INGORequirement>;
            if (typeof doc.requiredQuantity !== "number") return true;
            return (doc.onHandQuantity ?? 0) + value <= doc.requiredQuantity;
          },
          message:
            "onHandQuantity + fulfilledQuantity cannot exceed requiredQuantity",
        },
      ],
    },
    shortageQuantity: {
      type: Number,
      required: true,
      default: function (this: INGORequirement) {
        return Math.max(
          0,
          this.requiredQuantity -
            ((this.onHandQuantity ?? 0) + (this.fulfilledQuantity ?? 0))
        );
      },
      min: 0,
      validate: [
        {
          validator: Number.isSafeInteger,
          message: "shortageQuantity must be a non-negative safe integer",
        },
        {
          validator: function (this: unknown, value: number) {
            const doc = this as Partial<INGORequirement>;
            // Query updates lack full sibling fields; enforce via atomic pipeline in services.
            if (typeof doc.requiredQuantity !== "number") return true;
            const expected = Math.max(
              0,
              doc.requiredQuantity -
                ((doc.onHandQuantity ?? 0) + (doc.fulfilledQuantity ?? 0))
            );
            return value === expected;
          },
          message:
            "shortageQuantity must equal max(0, requiredQuantity - (onHandQuantity + fulfilledQuantity))",
        },
      ],
    },
    urgency: {
      type: String,
      required: true,
      enum: URGENCY_LEVELS,
      default: "MEDIUM",
    },
    requiredSkills: {
      type: [String],
      default: [],
      set: (values: string[]) =>
        Array.from(
          new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean))
        ),
    },
    location: {
      type: requirementLocationSchema,
      required: true,
    },
    requiredByDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      required: true,
      enum: REQUIREMENT_STATUSES,
      default: "OPEN",
    },
  },
  {
    collection: COLLECTION_NAMES.NGO_REQUIREMENTS,
    timestamps: true,
  }
);

ngoRequirementSchema.index(
  { status: 1, urgency: 1, shortageQuantity: -1, requiredByDate: 1 },
  { name: "idx_ngoRequirements_active_shortages" }
);
ngoRequirementSchema.index(
  { category: 1, status: 1 },
  { name: "idx_ngoRequirements_category_status" }
);
ngoRequirementSchema.index(
  { ngoProfileId: 1, status: 1 },
  { name: "idx_ngoRequirements_ngo_status" }
);
ngoRequirementSchema.index(
  { campaignId: 1 },
  { sparse: true, name: "idx_ngoRequirements_campaign" }
);

export const NGORequirement: Model<INGORequirement> =
  (mongoose.models.NGORequirement as Model<INGORequirement> | undefined) ??
  model<INGORequirement>("NGORequirement", ngoRequirementSchema);

export default NGORequirement;
