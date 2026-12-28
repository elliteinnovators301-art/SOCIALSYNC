import mongoose, { Schema, Types, model, type Model } from "mongoose";
import { COLLECTION_NAMES } from "../constants/enums";
import { SAFE_URL_ARRAY_VALIDATOR } from "../utils/urlValidator";

export interface ICampaignUpdate {
  campaignId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  authorUserId: Types.ObjectId;
  title: string;
  description: string;
  milestoneLabel?: string;
  mediaUrls: string[];
  consentRecordIds: Types.ObjectId[];
  updateDate: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const campaignUpdateSchema = new Schema<ICampaignUpdate>(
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
    authorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    milestoneLabel: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    mediaUrls: {
      type: [String],
      default: [],
      validate: [
        {
          validator: (urls: string[]) => urls.length <= 5,
          message: "At most 5 media URLs are allowed per update",
        },
        SAFE_URL_ARRAY_VALIDATOR,
      ],
    },
    consentRecordIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "ConsentRecord" }],
      default: [],
    },
    updateDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: COLLECTION_NAMES.CAMPAIGN_UPDATES,
    timestamps: true,
  }
);

campaignUpdateSchema.index(
  { campaignId: 1, updateDate: -1 },
  { name: "idx_campaignUpdates_campaign_date" }
);
campaignUpdateSchema.index(
  { ngoProfileId: 1 },
  { name: "idx_campaignUpdates_ngo" }
);

export const CampaignUpdate: Model<ICampaignUpdate> =
  (mongoose.models.CampaignUpdate as Model<ICampaignUpdate> | undefined) ??
  model<ICampaignUpdate>("CampaignUpdate", campaignUpdateSchema);

export default CampaignUpdate;
