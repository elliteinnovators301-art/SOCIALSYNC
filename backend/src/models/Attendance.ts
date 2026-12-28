import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  ATTENDANCE_STATUSES,
  COLLECTION_NAMES,
  type AttendanceStatus,
} from "../constants/enums";

/**
 * Attendance records NEVER modify volunteerShifts.confirmedCount.
 */
export interface IAttendance {
  registrationId: Types.ObjectId;
  shiftId: Types.ObjectId;
  volunteerUserId: Types.ObjectId;
  ngoProfileId: Types.ObjectId;
  checkInTime?: Date;
  checkOutTime?: Date;
  hoursLogged: number;
  status: AttendanceStatus;
  verifiedBy: Types.ObjectId;
  verifiedAt: Date;
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const attendanceSchema = new Schema<IAttendance>(
  {
    registrationId: {
      type: Schema.Types.ObjectId,
      ref: "VolunteerRegistration",
      required: true,
    },
    shiftId: {
      type: Schema.Types.ObjectId,
      ref: "VolunteerShift",
      required: true,
    },
    volunteerUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    ngoProfileId: {
      type: Schema.Types.ObjectId,
      ref: "NGOProfile",
      required: true,
    },
    checkInTime: {
      type: Date,
    },
    checkOutTime: {
      type: Date,
      validate: {
        validator: function (this: IAttendance, value: Date | undefined) {
          if (!value || !this.checkInTime) return true;
          return value >= this.checkInTime;
        },
        message: "checkOutTime must be >= checkInTime",
      },
    },
    hoursLogged: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 24,
    },
    status: {
      type: String,
      required: true,
      enum: ATTENDANCE_STATUSES,
    },
    verifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    verifiedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    collection: COLLECTION_NAMES.ATTENDANCE,
    timestamps: true,
  }
);

attendanceSchema.index(
  { registrationId: 1 },
  { unique: true, name: "uniq_attendance_registrationId" }
);
attendanceSchema.index(
  { shiftId: 1, status: 1 },
  { name: "idx_attendance_shift_status" }
);
attendanceSchema.index(
  { volunteerUserId: 1, verifiedAt: -1 },
  { name: "idx_attendance_volunteer_verifiedAt" }
);

export const Attendance: Model<IAttendance> =
  (mongoose.models.Attendance as Model<IAttendance> | undefined) ??
  model<IAttendance>("Attendance", attendanceSchema);

export default Attendance;
