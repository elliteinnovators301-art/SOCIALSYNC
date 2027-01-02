import mongoose, { Schema, model, type Model } from "mongoose";
import {
  ACCOUNT_STATUSES,
  COLLECTION_NAMES,
  USER_ROLES,
  type AccountStatus,
  type UserRole,
} from "../constants/enums";
import { SAFE_URL_OR_PATH_VALIDATOR } from "../utils/urlValidator";

export interface IUserLocation {
  city?: string;
  state?: string;
  country?: string;
}

export interface IRefreshSession {
  sessionId: string;
  familyId: string;
  tokenHash: string;
  previousTokenHashes: string[];
  expiresAt: Date;
  createdAt: Date;
  lastRotatedAt?: Date;
  revokedAt?: Date;
  userAgent?: string;
}

export interface IUser {
  fullName: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  phone?: string;
  avatarUrl?: string;
  location?: IUserLocation;
  tokenVersion: number;
  refreshSessions?: IRefreshSession[];
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: Date;
  lastLoginAt?: Date;
  isDeleted: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const refreshSessionSchema = new Schema<IRefreshSession>(
  {
    sessionId: { type: String, required: true },
    familyId: { type: String, required: true },
    tokenHash: { type: String, required: true },
    previousTokenHashes: {
      type: [String],
      default: [],
      validate: {
        validator: (hashes: string[]) => hashes.length <= 10,
        message: "At most 10 rotated token hashes retained per session family",
      },
    },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, required: true, default: Date.now },
    lastRotatedAt: { type: Date },
    revokedAt: { type: Date },
    userAgent: { type: String, maxlength: 256 },
  },
  { _id: false }
);

const userLocationSchema = new Schema<IUserLocation>(
  {
    city: { type: String, trim: true, maxlength: 80 },
    state: { type: String, trim: true, maxlength: 80 },
    country: { type: String, trim: true, maxlength: 80 },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email format"],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: USER_ROLES,
    },
    accountStatus: {
      type: String,
      required: true,
      enum: ACCOUNT_STATUSES,
      default: "ACTIVE",
    },
    emailVerified: {
      type: Boolean,
      required: true,
      default: false,
    },
    emailVerificationTokenHash: {
      type: String,
      select: false,
    },
    emailVerificationExpiresAt: {
      type: Date,
      select: false,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 24,
    },
    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      validate: SAFE_URL_OR_PATH_VALIDATOR,
    },
    location: {
      type: userLocationSchema,
      default: () => ({}),
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "tokenVersion must be a non-negative integer",
      },
    },
    refreshSessions: {
      type: [refreshSessionSchema],
      default: [],
      select: false,
      validate: {
        validator: (sessions: IRefreshSession[]) => sessions.length <= 5,
        message: "At most 5 active refresh sessions are allowed",
      },
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetExpiresAt: {
      type: Date,
      select: false,
    },
    lastLoginAt: {
      type: Date,
    },
    isDeleted: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    collection: COLLECTION_NAMES.USERS,
    timestamps: true,
  }
);

userSchema.index({ email: 1 }, { unique: true, name: "uniq_users_email" });
userSchema.index(
  { role: 1, accountStatus: 1 },
  { name: "idx_users_role_status" }
);
userSchema.index(
  { isDeleted: 1, createdAt: -1 },
  { name: "idx_users_deleted_created" }
);

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser> | undefined) ??
  model<IUser>("User", userSchema);

export default User;
