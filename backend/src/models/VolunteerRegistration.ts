import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  ACTIVE_REGISTRATION_STATUSES,
  COLLECTION_NAMES,
  REGISTRATION_STATUSES,
  type RegistrationStatus,
} from "../constants/enums";

export interface IVolunteerRegistration {
  volunteerUserId: Types.ObjectId;
  opportunityId: Types.ObjectId;
  shiftId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  applicationDate: Date;
  status: RegistrationStatus;
  approvedBy?: Types.ObjectId;
  approvedAt?: Date;
  cancelReason?: string;
  cancelledAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const volunteerRegistrationSchema = new Schema<IVolunteerRegistration>(
  {
    volunteerUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    opportunityId: {
      type: Schema.Types.ObjectId,
      ref: "VolunteerOpportunity",
      required: true,
    },
    shiftId: {
      type: Schema.Types.ObjectId,
      ref: "VolunteerShift",
      required: true,
    },
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    applicationDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    status: {
      type: String,
      required: true,
      enum: REGISTRATION_STATUSES,
      default: "APPROVED",
    },
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    approvedAt: {
      type: Date,
    },
    cancelReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    cancelledAt: {
      type: Date,
    },
  },
  {
    collection: COLLECTION_NAMES.VOLUNTEER_REGISTRATIONS,
    timestamps: true,
  }
);

/**
 * Partial unique index preventing duplicate active registrations for the same shift.
 * `$in` inside partialFilterExpression is supported in MongoDB 5.0+ (incl. 8.0 / 8.3)
 * per official MongoDB Partial Indexes documentation.
 * NOTE: Live index creation on MongoDB 8.3 must be verified during approved Phase 5.
 */
volunteerRegistrationSchema.index(
  { shiftId: 1, volunteerUserId: 1 },
  {
    unique: true,
    name: "uniq_volunteerRegistrations_active_shift_volunteer",
    partialFilterExpression: {
      status: { $in: [...ACTIVE_REGISTRATION_STATUSES] },
    },
  }
);
volunteerRegistrationSchema.index(
  { volunteerUserId: 1, applicationDate: -1 },
  { name: "idx_volunteerRegistrations_volunteer_date" }
);
volunteerRegistrationSchema.index(
  { ngoProfileId: 1, shiftId: 1, status: 1 },
  { name: "idx_volunteerRegistrations_ngo_shift_status" }
);

export const VolunteerRegistration: Model<IVolunteerRegistration> =
  (mongoose.models
    .VolunteerRegistration as Model<IVolunteerRegistration> | undefined) ??
  model<IVolunteerRegistration>(
    "VolunteerRegistration",
    volunteerRegistrationSchema
  );

export default VolunteerRegistration;
