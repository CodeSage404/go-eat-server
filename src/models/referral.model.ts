import mongoose, { Schema, Document } from 'mongoose';

export type ReferralAccountType =
  | 'customer'
  | 'vendor'
  | 'rider'
  | 'home_chef'
  | 'business_partner'
  | 'service_provider';

export type ReferralTrigger = 'registration' | 'verification' | 'activation' | 'first_transaction';

export type ReferralPaymentStatus =
  | 'pending_verification'
  | 'eligible'
  | 'approved'
  | 'paid'
  | 'rejected';

export interface IReferralHistoryEntry {
  action: string;
  by?: mongoose.Types.ObjectId;
  byName?: string;
  note?: string;
  at: Date;
}

export interface IAttributionHistoryEntry {
  previousMarketer?: mongoose.Types.ObjectId;
  previousCode?: string;
  newMarketer?: mongoose.Types.ObjectId;
  newCode?: string;
  changedBy?: mongoose.Types.ObjectId;
  changedByName?: string;
  reason?: string;
  at: Date;
}

export interface IReferral extends Document {
  registrant: mongoose.Types.ObjectId;
  registrantName: string;
  registrantEmail?: string;
  registrantPhone?: string;
  accountType: ReferralAccountType;
  codeUsed: string;
  fieldMarketer?: mongoose.Types.ObjectId;
  referrerUser?: mongoose.Types.ObjectId;
  marketerName: string;
  registrationDate: Date;
  verificationStatus: 'pending' | 'verified';
  activationStatus: 'pending' | 'active' | 'suspended';
  trigger: ReferralTrigger;
  paymentAmount: number;
  currency: string;
  paymentStatus: ReferralPaymentStatus;
  paymentHistory: IReferralHistoryEntry[];
  attributionHistory: IAttributionHistoryEntry[];
  attributionLocked: boolean;
  firstTransactionCompletedAt?: Date;
  approvedAt?: Date;
  paidAt?: Date;
  rejectedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const referralSchema = new Schema<IReferral>(
  {
    registrant: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    registrantName: { type: String, trim: true, default: '' },
    registrantEmail: { type: String, trim: true, lowercase: true },
    registrantPhone: { type: String, trim: true },
    accountType: {
      type: String,
      enum: ['customer', 'vendor', 'rider', 'home_chef', 'business_partner', 'service_provider'],
      default: 'customer',
      index: true,
    },
    codeUsed: { type: String, uppercase: true, trim: true, index: true },
    fieldMarketer: { type: Schema.Types.ObjectId, ref: 'FieldMarketer', default: null, index: true },
    referrerUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    marketerName: { type: String, trim: true, default: '' },
    registrationDate: { type: Date, default: Date.now },
    verificationStatus: { type: String, enum: ['pending', 'verified'], default: 'pending' },
    activationStatus: { type: String, enum: ['pending', 'active', 'suspended'], default: 'pending' },
    trigger: {
      type: String,
      enum: ['registration', 'verification', 'activation', 'first_transaction'],
      default: 'verification',
    },
    paymentAmount: { type: Number, default: 0 },
    currency: { type: String, default: 'NGN', uppercase: true },
    paymentStatus: {
      type: String,
      enum: ['pending_verification', 'eligible', 'approved', 'paid', 'rejected'],
      default: 'pending_verification',
      index: true,
    },
    paymentHistory: [
      {
        action: { type: String },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        byName: { type: String },
        note: { type: String },
        at: { type: Date, default: Date.now },
      },
    ],
    attributionHistory: [
      {
        previousMarketer: { type: Schema.Types.ObjectId, ref: 'FieldMarketer' },
        previousCode: { type: String },
        newMarketer: { type: Schema.Types.ObjectId, ref: 'FieldMarketer' },
        newCode: { type: String },
        changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        changedByName: { type: String },
        reason: { type: String },
        at: { type: Date, default: Date.now },
      },
    ],
    attributionLocked: { type: Boolean, default: true },
    firstTransactionCompletedAt: { type: Date },
    approvedAt: { type: Date },
    paidAt: { type: Date },
    rejectedReason: { type: String, trim: true },
  },
  { timestamps: true }
);

referralSchema.index({ fieldMarketer: 1, paymentStatus: 1 });
referralSchema.index({ createdAt: -1 });

const Referral = mongoose.model<IReferral>('Referral', referralSchema);
export default Referral;
