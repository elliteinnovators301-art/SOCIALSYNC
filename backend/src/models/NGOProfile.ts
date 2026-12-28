import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  VERIFICATION_STATUSES,
  type VerificationStatus,
} from "../constants/enums";
import { SAFE_URL_OR_PATH_VALIDATOR } from "../utils/urlValidator";

export interface INGOAddress {
  line1: string;
  city: string;
  state: string;
  postalCode?: string;
  country: string;
}

export interface INGOVerificationDocument {
  docType: string;
  fileUrl: string;
  uploadedAt: Date;
}

export interface INGOProfile {
  /**
   * Immutable creator / legacy reference recorded at NGO creation time.
   * MUST NOT be treated as the authoritative current owner.
   * Authoritative current ownership lives exclusively in `ngoMemberships`
   * (active document with `role: "NGO_OWNER"` and `status: "ACTIVE"`).
   */
  adminUserId: Types.ObjectId;
  organizationName: string;
  registrationNumber: string;
  description: string;
  focusAreas: string[];
  address: INGOAddress;
  contactEmail: string;
  contactPhone?: string;
  websiteUrl?: string;
  logoUrl?: string;
  verificationStatus: VerificationStatus;
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  verificationNotes?: string;
  verificationDocuments: INGOVerificationDocument[];
  isDeleted: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const addressSchema = new Schema<INGOAddress>(
  {
    line1: { type: String, required: true, trim: true, maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    postalCode: { type: String, trim: true, maxlength: 20 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
  },
  { _id: false }
);

const verificationDocSchema = new Schema<INGOVerificationDocument>(
  {
    docType: { type: String, required: true, trim: true, maxlength: 80 },
    fileUrl: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
      validate: SAFE_URL_OR_PATH_VALIDATOR,
    },
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const ngoProfileSchema = new Schema<INGOProfile>(
  {
    adminUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      // Immutable creator/legacy metadata — never updated on ownership transfer.
      immutable: true,
    },
    organizationName: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    registrationNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 80,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    focusAreas: {
      type: [String],
      default: [],
    },
    address: {
      type: addressSchema,
      required: true,
    },
    contactEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid contact email format"],
    },
    contactPhone: {
      type: String,
      trim: true,
      maxlength: 24,
    },
    websiteUrl: {
      type: String,
      trim: true,
      maxlength: 300,
      validate: SAFE_URL_OR_PATH_VALIDATOR,
    },
    logoUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      validate: SAFE_URL_OR_PATH_VALIDATOR,
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: VERIFICATION_STATUSES,
      default: "PENDING",
    },
    verifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    verifiedAt: {
      type: Date,
    },
    verificationNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    verificationDocuments: {
      type: [verificationDocSchema],
      default: [],
      select: false,
    },
    isDeleted: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    collection: COLLECTION_NAMES.NGO_PROFILES,
    timestamps: true,
  }
);

// D-03 (Subphase 4.4B): Relaxed from unique to non-unique so a single user may
// own multiple NGOs. Authoritative ownership lives in `ngoMemberships` (NGO_OWNER).
// NOTE: Applying this index change on an existing live DB requires an explicit,
// approved one-time migration — never drop indexes automatically on startup.
ngoProfileSchema.index(
  { adminUserId: 1 },
  { name: "idx_ngoProfiles_adminUserId" }
);
ngoProfileSchema.index(
  { registrationNumber: 1 },
  { unique: true, name: "uniq_ngoProfiles_registrationNumber" }
);
ngoProfileSchema.index(
  { verificationStatus: 1, "address.city": 1 },
  { name: "idx_ngoProfiles_status_city" }
);

export const NGOProfile: Model<INGOProfile> =
  (mongoose.models.NGOProfile as Model<INGOProfile> | undefined) ??
  model<INGOProfile>("NGOProfile", ngoProfileSchema);

export default NGOProfile;
