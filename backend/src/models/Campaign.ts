import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  CAMPAIGN_CATEGORIES,
  CAMPAIGN_STATUSES,
  COLLECTION_NAMES,
  MODERATION_DECISIONS,
  type CampaignCategory,
  type CampaignStatus,
  type ModerationDecision,
} from "../constants/enums";
import { SAFE_URL_OR_PATH_VALIDATOR } from "../utils/urlValidator";

export interface ICampaignImage {
  url: string;
  altText?: string;
  isCover: boolean;
}

export interface ICampaignLocation {
  city: string;
  state: string;
  country: string;
}

export interface ICampaignModerationEntry {
  decision: ModerationDecision;
  moderatorId: Types.ObjectId;
  notes: string;
  decidedAt: Date;
}

export interface ICampaign {
  ngoProfileId: Types.ObjectId;
  createdByUserId: Types.ObjectId;
  title: string;
  slug: string;
  summary: string;
  description: string;
  category: CampaignCategory;
  images: ICampaignImage[];
  currency: string;
  goalAmountMinor: number;
  /** Derived cache: SUM(donations.amountMinor WHERE status === 'SUCCEEDED'). */
  totalRaisedMinor: number;
  /** Derived cache: SUM(campaignExpenses.amountMinor WHERE status === 'ACTIVE'). */
  totalSpentMinor: number;
  /**
   * Derived cache: COUNT(donations WHERE status === 'SUCCEEDED').
   * Explicitly counts successful donation records, NOT distinct donors.
   */
  successfulDonationCount: number;
  location: ICampaignLocation;
  startDate: Date;
  endDate: Date;
  status: CampaignStatus;
  moderationHistory: ICampaignModerationEntry[];
  submittedAt?: Date;
  approvedAt?: Date;
  isDeleted: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const imageSchema = new Schema<ICampaignImage>(
  {
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
      validate: SAFE_URL_OR_PATH_VALIDATOR,
    },
    altText: { type: String, trim: true, maxlength: 200 },
    isCover: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const locationSchema = new Schema<ICampaignLocation>(
  {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
  },
  { _id: false }
);

const moderationEntrySchema = new Schema<ICampaignModerationEntry>(
  {
    decision: { type: String, required: true, enum: MODERATION_DECISIONS },
    moderatorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    notes: { type: String, required: true, trim: true, maxlength: 1000 },
    decidedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const campaignSchema = new Schema<ICampaign>(
  {
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    createdByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 160,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 200,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 10000,
    },
    category: {
      type: String,
      required: true,
      enum: CAMPAIGN_CATEGORIES,
    },
    images: {
      type: [imageSchema],
      default: [],
      validate: {
        validator: (imgs: ICampaignImage[]) => imgs.length <= 5,
        message: "A campaign may include at most 5 images",
      },
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      default: "INR",
      match: [/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code"],
    },
    goalAmountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "goalAmountMinor must be a positive safe integer",
      },
    },
    totalRaisedMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "totalRaisedMinor must be a non-negative safe integer",
      },
    },
    totalSpentMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "totalSpentMinor must be a non-negative safe integer",
      },
    },
    successfulDonationCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "successfulDonationCount must be a non-negative safe integer",
      },
    },
    location: {
      type: locationSchema,
      required: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
      validate: {
        validator: function (this: unknown, value: Date) {
          const doc = this as Partial<ICampaign>;
          return !doc.startDate || value > doc.startDate;
        },
        message: "endDate must be later than startDate",
      },
    },
    status: {
      type: String,
      required: true,
      enum: CAMPAIGN_STATUSES,
      default: "DRAFT",
    },
    moderationHistory: {
      type: [moderationEntrySchema],
      default: [],
    },
    submittedAt: { type: Date },
    approvedAt: { type: Date },
    isDeleted: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    collection: COLLECTION_NAMES.CAMPAIGNS,
    timestamps: true,
  }
);

campaignSchema.index({ slug: 1 }, { unique: true, name: "uniq_campaigns_slug" });
campaignSchema.index(
  { status: 1, category: 1, endDate: 1 },
  { name: "idx_campaigns_status_category_endDate" }
);
campaignSchema.index(
  { ngoProfileId: 1, status: 1 },
  { name: "idx_campaigns_ngo_status" }
);
campaignSchema.index(
  { title: "text", summary: "text" },
  { name: "txt_campaigns_title_summary" }
);

export const Campaign: Model<ICampaign> =
  (mongoose.models.Campaign as Model<ICampaign> | undefined) ??
  model<ICampaign>("Campaign", campaignSchema);

export default Campaign;
