import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  IMPACT_REPORT_STATUSES,
  type ImpactReportStatus,
} from "../constants/enums";
import { SAFE_URL_ARRAY_VALIDATOR } from "../utils/urlValidator";

export interface IDistributedResourceItem {
  resourceName: string;
  quantity: number;
  unit: string;
}

export interface IImpactReport {
  campaignId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  title: string;
  beneficiariesReached: number;
  resourcesDistributed: IDistributedResourceItem[];
  outcomesAchieved: string;
  supportingEvidenceUrls: string[];
  consentRecordIds: Types.ObjectId[];
  reportingPeriodStart: Date;
  reportingPeriodEnd: Date;
  currency: string;
  fundsReceivedMinor: number;
  fundsSpentMinor: number;
  verificationStatus: ImpactReportStatus;
  verifiedBy?: Types.ObjectId;
  createdBy: Types.ObjectId;
  publishedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const distributedItemSchema = new Schema<IDistributedResourceItem>(
  {
    resourceName: { type: String, required: true, trim: true, maxlength: 160 },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "quantity must be a positive safe integer",
      },
    },
    unit: { type: String, required: true, trim: true, maxlength: 40 },
  },
  { _id: false }
);

const impactReportSchema = new Schema<IImpactReport>(
  {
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
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    beneficiariesReached: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "beneficiariesReached must be a non-negative safe integer",
      },
    },
    resourcesDistributed: {
      type: [distributedItemSchema],
      default: [],
    },
    outcomesAchieved: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    supportingEvidenceUrls: {
      type: [String],
      default: [],
      validate: SAFE_URL_ARRAY_VALIDATOR,
    },
    consentRecordIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "ConsentRecord" }],
      default: [],
    },
    reportingPeriodStart: {
      type: Date,
      required: true,
    },
    reportingPeriodEnd: {
      type: Date,
      required: true,
      validate: {
        validator: function (this: unknown, value: Date) {
          const doc = this as Partial<IImpactReport>;
          return !doc.reportingPeriodStart || value >= doc.reportingPeriodStart;
        },
        message: "reportingPeriodEnd must be >= reportingPeriodStart",
      },
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      default: "INR",
      match: [/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code"],
    },
    fundsReceivedMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "fundsReceivedMinor must be a non-negative safe integer",
      },
    },
    fundsSpentMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "fundsSpentMinor must be a non-negative safe integer",
      },
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: IMPACT_REPORT_STATUSES,
      default: "DRAFT",
    },
    verifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    publishedAt: {
      type: Date,
    },
  },
  {
    collection: COLLECTION_NAMES.IMPACT_REPORTS,
    timestamps: true,
  }
);

impactReportSchema.index(
  { campaignId: 1, verificationStatus: 1, publishedAt: -1 },
  { name: "idx_impactReports_campaign_status_published" }
);
impactReportSchema.index(
  { ngoProfileId: 1 },
  { name: "idx_impactReports_ngo" }
);
impactReportSchema.index(
  { verificationStatus: 1, createdAt: -1 },
  { name: "idx_impactReports_verification_created" }
);

export const ImpactReport: Model<IImpactReport> =
  (mongoose.models.ImpactReport as Model<IImpactReport> | undefined) ??
  model<IImpactReport>("ImpactReport", impactReportSchema);

export default ImpactReport;
