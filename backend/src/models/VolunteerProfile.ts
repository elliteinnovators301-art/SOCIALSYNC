import mongoose, { Schema, Types, model, type Model } from "mongoose";
import { COLLECTION_NAMES } from "../constants/enums";

export interface IAvailabilityWindow {
  dayOfWeek: number; // 0 (Sunday) - 6 (Saturday)
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}

export interface IVolunteerPreferredLocation {
  city: string;
  state: string;
  country: string;
  remoteAvailable: boolean;
}

export interface IVolunteerProfile {
  userId: Types.ObjectId;
  skills: string[];
  interests: string[];
  availability: IAvailabilityWindow[];
  preferredLocation: IVolunteerPreferredLocation;
  experienceYears: number;
  experienceSummary?: string;
  isProfileComplete: boolean;
  isPublicDirectoryVisible: boolean;
  totalVerifiedHours: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const availabilitySchema = new Schema<IAvailabilityWindow>(
  {
    dayOfWeek: {
      type: Number,
      required: true,
      min: 0,
      max: 6,
      validate: {
        validator: Number.isSafeInteger,
        message: "dayOfWeek must be an integer between 0 and 6",
      },
    },
    startTime: {
      type: String,
      required: true,
      match: [/^([01]\d|2[0-3]):[0-5]\d$/, "startTime must use HH:mm format"],
    },
    endTime: {
      type: String,
      required: true,
      match: [/^([01]\d|2[0-3]):[0-5]\d$/, "endTime must use HH:mm format"],
      validate: {
        validator: function (this: unknown, value: string) {
          const doc = this as Partial<IAvailabilityWindow>;
          if (typeof doc.startTime !== "string" || typeof value !== "string") {
            return true;
          }
          const hhmm = /^([01]\d|2[0-3]):([0-5]\d)$/;
          const startMatch = hhmm.exec(doc.startTime);
          const endMatch = hhmm.exec(value);
          if (!startMatch || !endMatch) return true;
          const startMin = Number(startMatch[1]) * 60 + Number(startMatch[2]);
          const endMin = Number(endMatch[1]) * 60 + Number(endMatch[2]);
          return endMin > startMin;
        },
        message: "endTime must be later than startTime",
      },
    },
  },
  { _id: false }
);

const preferredLocationSchema = new Schema<IVolunteerPreferredLocation>(
  {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
    remoteAvailable: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const volunteerProfileSchema = new Schema<IVolunteerProfile>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    skills: {
      type: [String],
      default: [],
      set: (values: string[]) =>
        Array.from(
          new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean))
        ),
    },
    interests: {
      type: [String],
      default: [],
      set: (values: string[]) =>
        Array.from(
          new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean))
        ),
    },
    availability: {
      type: [availabilitySchema],
      default: [],
    },
    preferredLocation: {
      type: preferredLocationSchema,
      required: true,
    },
    experienceYears: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 60,
      validate: {
        validator: Number.isSafeInteger,
        message: "experienceYears must be an integer between 0 and 60",
      },
    },
    experienceSummary: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    isProfileComplete: {
      type: Boolean,
      required: true,
      default: false,
    },
    isPublicDirectoryVisible: {
      type: Boolean,
      required: true,
      default: false,
    },
    totalVerifiedHours: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    collection: COLLECTION_NAMES.VOLUNTEER_PROFILES,
    timestamps: true,
  }
);

volunteerProfileSchema.index(
  { userId: 1 },
  { unique: true, name: "uniq_volunteerProfiles_userId" }
);
volunteerProfileSchema.index(
  { skills: 1, "preferredLocation.city": 1 },
  { name: "idx_volunteerProfiles_skills_city" }
);
volunteerProfileSchema.index(
  { isProfileComplete: 1 },
  { name: "idx_volunteerProfiles_complete" }
);

export const VolunteerProfile: Model<IVolunteerProfile> =
  (mongoose.models.VolunteerProfile as Model<IVolunteerProfile> | undefined) ??
  model<IVolunteerProfile>("VolunteerProfile", volunteerProfileSchema);

export default VolunteerProfile;
