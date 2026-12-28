import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  SHIFT_STATUSES,
  type ShiftStatus,
} from "../constants/enums";

export interface IVolunteerShift {
  opportunityId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  title: string;
  startTime: Date;
  endTime: Date;
  location: string;
  maxCapacity: number;
  /**
   * Derived count of registrations with status IN ['APPROVED', 'COMPLETED', 'NO_SHOW'].
   * Updated ONLY by slot-consuming registration transitions — NEVER by attendance.
   */
  confirmedCount: number;
  status: ShiftStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

const volunteerShiftSchema = new Schema<IVolunteerShift>(
  {
    opportunityId: {
      type: Schema.Types.ObjectId,
      ref: "VolunteerOpportunity",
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
      maxlength: 120,
    },
    startTime: {
      type: Date,
      required: true,
    },
    endTime: {
      type: Date,
      required: true,
      validate: {
        validator: function (this: unknown, value: Date) {
          const doc = this as Partial<IVolunteerShift>;
          return !doc.startTime || value > doc.startTime;
        },
        message: "endTime must be later than startTime",
      },
    },
    location: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    maxCapacity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "maxCapacity must be a positive safe integer",
      },
    },
    confirmedCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isSafeInteger,
          message: "confirmedCount must be a non-negative safe integer",
        },
        {
          validator: function (this: unknown, value: number) {
            const doc = this as Partial<IVolunteerShift>;
            if (typeof doc.maxCapacity !== "number") return true;
            return value <= doc.maxCapacity;
          },
          message: "confirmedCount cannot exceed maxCapacity",
        },
      ],
    },
    status: {
      type: String,
      required: true,
      enum: SHIFT_STATUSES,
      default: "SCHEDULED",
    },
  },
  {
    collection: COLLECTION_NAMES.VOLUNTEER_SHIFTS,
    timestamps: true,
  }
);

volunteerShiftSchema.index(
  { opportunityId: 1, startTime: 1 },
  { name: "idx_volunteerShifts_opportunity_start" }
);
volunteerShiftSchema.index(
  { ngoProfileId: 1, status: 1, startTime: 1 },
  { name: "idx_volunteerShifts_ngo_status_start" }
);

export const VolunteerShift: Model<IVolunteerShift> =
  (mongoose.models.VolunteerShift as Model<IVolunteerShift> | undefined) ??
  model<IVolunteerShift>("VolunteerShift", volunteerShiftSchema);

export default VolunteerShift;
