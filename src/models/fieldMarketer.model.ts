import mongoose, { Schema, Document } from 'mongoose';

export interface IFieldMarketer extends Document {
  name: string;
  displayName: string;
  email?: string;
  phone?: string;
  code: string;
  country: string;
  countryCode: string;
  currency: string;
  linkedUser?: mongoose.Types.ObjectId;
  isActive: boolean;
  referralCount?: number;
  notes?: string;
  createdBy?: mongoose.Types.ObjectId;
  createdByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const fieldMarketerSchema = new Schema<IFieldMarketer>(
  {
    name: { type: String, required: true, trim: true },
    displayName: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    country: { type: String, default: 'Nigeria' },
    countryCode: { type: String, default: 'NG', uppercase: true },
    currency: { type: String, default: 'NGN', uppercase: true },
    linkedUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    isActive: { type: Boolean, default: true, index: true },
    referralCount: { type: Number, default: 0 },
    notes: { type: String, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdByName: { type: String },
  },
  { timestamps: true }
);

const FieldMarketer = mongoose.model<IFieldMarketer>('FieldMarketer', fieldMarketerSchema);
export default FieldMarketer;
