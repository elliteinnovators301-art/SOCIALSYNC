import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  OPPORTUNITY_STATUSES,
  VOLUNTEER_REGISTRATION_MODES,
  type OpportunityStatus,
  type VolunteerRegistrationMode,
} from "../constants/enums";

export interface IOpportunityLocation {
  city: string;
  state: string;
  country: string;
  venue?: string;
  isRemote: boolean;
}

export interface IVolunteerOpportunity {
  ngoProfileId: Types.ObjectId;
  campaignId?: Types.ObjectId;
  title: string;
  description: string;
  requiredSkills: string[];
  location: IOpportunityLocation;
  requiredVolunteers: number;
  status: OpportunityStatus;
  registrationMode?: VolunteerRegistrationMode;
  createdAt?: Date;
  updatedAt?: Date;
}

const opportunityLocationSchema = new Schema<IOpportunityLocation>(
  {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
    venue: { type: String, trim: true, maxlength: 200 },
    isRemote: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const volunteerOpportunitySchema = new Schema<IVolunteerOpportunity>(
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
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 160,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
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
      type: opportunityLocationSchema,
      required: true,
    },
    requiredVolunteers: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "requiredVolunteers must be a positive safe integer",
      },
    },
    status: {
      type: String,
      required: true,
      enum: OPPORTUNITY_STATUSES,
      default: "OPEN",
    },
    registrationMode: {
      type: String,
      enum: VOLUNTEER_REGISTRATION_MODES,
      default: "INSTANT_CONFIRMATION",
    },
  },
  {
    collection: COLLECTION_NAMES.VOLUNTEER_OPPORTUNITIES,
    timestamps: true,
  }
);

volunteerOpportunitySchema.index(
  { status: 1, requiredSkills: 1, "location.city": 1 },
  { name: "idx_volunteerOpportunities_status_skills_city" }
);
volunteerOpportunitySchema.index(
  { ngoProfileId: 1, status: 1 },
  { name: "idx_volunteerOpportunities_ngo_status" }
);
volunteerOpportunitySchema.index(
  { campaignId: 1 },
  { sparse: true, name: "idx_volunteerOpportunities_campaign" }
);

export const VolunteerOpportunity: Model<IVolunteerOpportunity> =
  (mongoose.models
    .VolunteerOpportunity as Model<IVolunteerOpportunity> | undefined) ??
  model<IVolunteerOpportunity>(
    "VolunteerOpportunity",
    volunteerOpportunitySchema
  );

export default VolunteerOpportunity;
