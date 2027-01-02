import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  EXPENSE_CATEGORIES,
  EXPENSE_RECORD_STATUSES,
  EXPENSE_VERIFICATION_STATUSES,
  type ExpenseCategory,
  type ExpenseRecordStatus,
  type ExpenseVerificationStatus,
} from "../constants/enums";
import { SAFE_URL_OR_PATH_VALIDATOR } from "../utils/urlValidator";

export interface ICampaignExpense {
  campaignId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  description: string;
  vendorName?: string;
  expenseDate: Date;
  receiptUrl?: string;
  submittedBy: Types.ObjectId;
  verificationStatus: ExpenseVerificationStatus;
  verifiedBy?: Types.ObjectId;
  status: ExpenseRecordStatus;
  voidReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const campaignExpenseSchema = new Schema<ICampaignExpense>(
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
    category: {
      type: String,
      required: true,
      enum: EXPENSE_CATEGORIES,
    },
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "amountMinor must be a positive safe integer",
      },
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      default: "INR",
      match: [/^[A-Z]{3}$/, "currency must be a 3-letter ISO 4217 code"],
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    vendorName: {
      type: String,
      trim: true,
      maxlength: 160,
    },
    expenseDate: {
      type: Date,
      required: true,
    },
    receiptUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      select: false,
      validate: SAFE_URL_OR_PATH_VALIDATOR,
    },
    submittedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: EXPENSE_VERIFICATION_STATUSES,
      default: "PENDING",
    },
    verifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    status: {
      type: String,
      required: true,
      enum: EXPENSE_RECORD_STATUSES,
      default: "ACTIVE",
    },
    voidReason: {
      type: String,
      trim: true,
      maxlength: 500,
      required: [
        function (this: ICampaignExpense) {
          return this.status === "VOIDED";
        },
        "voidReason is required when status is VOIDED",
      ],
    },
  },
  {
    collection: COLLECTION_NAMES.CAMPAIGN_EXPENSES,
    timestamps: true,
  }
);

campaignExpenseSchema.index(
  { campaignId: 1, status: 1, expenseDate: -1 },
  { name: "idx_campaignExpenses_campaign_status_date" }
);
campaignExpenseSchema.index(
  { ngoProfileId: 1, verificationStatus: 1 },
  { name: "idx_campaignExpenses_ngo_verification" }
);
campaignExpenseSchema.index(
  { verificationStatus: 1, createdAt: -1 },
  { name: "idx_campaignExpenses_verification_created" }
);

export const CampaignExpense: Model<ICampaignExpense> =
  (mongoose.models.CampaignExpense as Model<ICampaignExpense> | undefined) ??
  model<ICampaignExpense>("CampaignExpense", campaignExpenseSchema);

export default CampaignExpense;
