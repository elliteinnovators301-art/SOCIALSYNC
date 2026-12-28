import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  CONTRIBUTION_STATUSES,
  CONTRIBUTION_TYPES,
  type ContributionStatus,
  type ContributionType,
} from "../constants/enums";

/**
 * Duplicate monetary amount/currency fields are intentionally omitted.
 * When contributionType === 'MONETARY_SANDBOX', donationId is REQUIRED and
 * serves as the single monetary source of truth.
 */
export interface IContribution {
  requirementId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  contributorUserId: Types.ObjectId;
  contributionType: ContributionType;
  quantity: number;
  unit: string;
  donationId?: Types.ObjectId;
  contributionDate: Date;
  status: ContributionStatus;
  isAnonymous: boolean;
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const contributionSchema = new Schema<IContribution>(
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
    contributorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    contributionType: {
      type: String,
      required: true,
      enum: CONTRIBUTION_TYPES,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "quantity must be a positive safe integer",
      },
    },
    unit: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    donationId: {
      type: Schema.Types.ObjectId,
      ref: "Donation",
      required: [
        function (this: IContribution) {
          return this.contributionType === "MONETARY_SANDBOX";
        },
        "donationId is required when contributionType is MONETARY_SANDBOX",
      ],
    },
    contributionDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    status: {
      type: String,
      required: true,
      enum: CONTRIBUTION_STATUSES,
      default: "PLEDGED",
    },
    isAnonymous: {
      type: Boolean,
      required: true,
      default: false,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    collection: COLLECTION_NAMES.CONTRIBUTIONS,
    timestamps: true,
  }
);

contributionSchema.index(
  { donationId: 1 },
  {
    unique: true,
    name: "uniq_contributions_donationId",
    partialFilterExpression: { donationId: { $type: "objectId" } },
  }
);
contributionSchema.index(
  { requirementId: 1, status: 1 },
  { name: "idx_contributions_requirement_status" }
);
contributionSchema.index(
  { contributorUserId: 1, contributionDate: -1 },
  { name: "idx_contributions_contributor_date" }
);

export const Contribution: Model<IContribution> =
  (mongoose.models.Contribution as Model<IContribution> | undefined) ??
  model<IContribution>("Contribution", contributionSchema);

export default Contribution;
