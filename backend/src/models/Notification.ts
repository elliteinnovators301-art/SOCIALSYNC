import mongoose, { Schema, Types, model, type Model } from "mongoose";
import {
  COLLECTION_NAMES,
  NOTIFICATION_TYPES,
  type NotificationType,
} from "../constants/enums";

export interface INotification {
  recipientUserId: Types.ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: Types.ObjectId;
  isRead: boolean;
  readAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      required: true,
      enum: NOTIFICATION_TYPES,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    relatedEntityType: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    relatedEntityId: {
      type: Schema.Types.ObjectId,
    },
    isRead: {
      type: Boolean,
      required: true,
      default: false,
    },
    readAt: {
      type: Date,
    },
  },
  {
    collection: COLLECTION_NAMES.NOTIFICATIONS,
    timestamps: true,
  }
);

notificationSchema.index(
  { recipientUserId: 1, isRead: 1, createdAt: -1 },
  { name: "idx_notifications_recipient_read_created" }
);

export const Notification: Model<INotification> =
  (mongoose.models.Notification as Model<INotification> | undefined) ??
  model<INotification>("Notification", notificationSchema);

export default Notification;
