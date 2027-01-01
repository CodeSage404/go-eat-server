import mongoose, { Schema, Document } from 'mongoose';

export interface IActiveDeviceSession extends Document {
  deviceId: string;
  user: mongoose.Types.ObjectId;
  userEmail?: string;
  userRole?: string;
  platform?: string;
  lastActiveAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const activeDeviceSessionSchema = new Schema<IActiveDeviceSession>(
  {
    deviceId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    userEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    userRole: {
      type: String,
      trim: true,
    },
    platform: {
      type: String,
      trim: true,
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Automatically expire inactive device locks after expiresAt
activeDeviceSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const ActiveDeviceSession = mongoose.model<IActiveDeviceSession>(
  'ActiveDeviceSession',
  activeDeviceSessionSchema
);

export default ActiveDeviceSession;
