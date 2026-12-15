import mongoose, { Schema, Document } from 'mongoose';

export type HomeChefApplicationStatus =
  | 'submitted'
  | 'hygiene_check'
  | 'kitchen_verification'
  | 'setup_training'
  | 'approved'
  | 'rejected';

export interface IHomeChefApplication extends Document {
  applicant?: mongoose.Types.ObjectId;
  reference: string;
  fullName: string;
  kitchenName: string;
  cuisineType: string;
  cookingLocation: 'home' | 'commercial';
  email: string;
  phone: string;
  address: {
    line1: string;
    city: string;
    state?: string;
    postcode: string;
    country: string;
  };
  hygieneCertUrl?: string;
  allergenCertUrl?: string;
  registrationConfirmUrl?: string;
  inspectionReportUrl?: string;
  insuranceCertUrl?: string;
  insuranceExpiryDate?: Date;
  drivingLicenceNumber?: string;
  idDocumentUrl?: string;
  deliveryOptions: {
    selfDelivery: boolean;
    gateCollection: boolean;
    designatedCollection: boolean;
    collectionPointLabel?: string;
    collectionPointAddress?: string;
    collectionPointInstructions?: string;
    collectionPointCoordinates?: [number, number];
  };
  selfDeliveryRadiusKm?: number;
  selfDeliveryMinOrderAmount?: number;
  maxOrdersPerHour?: number;
  availability?: string;
  status: HomeChefApplicationStatus;
  reviewNotes?: string;
  rejectionReason?: string;
  reviewedBy?: mongoose.Types.ObjectId;
  reviewedByName?: string;
  reviewedAt?: Date;
  restaurant?: mongoose.Types.ObjectId;
  timeline: Array<{ stage: string; at: Date; note?: string; byName?: string }>;
  createdAt: Date;
  updatedAt: Date;
}

const homeChefApplicationSchema = new Schema<IHomeChefApplication>(
  {
    applicant: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    reference: { type: String, required: true, unique: true, index: true },
    fullName: { type: String, required: true, trim: true },
    kitchenName: { type: String, required: true, trim: true },
    cuisineType: { type: String, required: true, trim: true },
    cookingLocation: { type: String, enum: ['home', 'commercial'], default: 'home' },
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    phone: { type: String, required: true, trim: true },
    address: {
      line1: { type: String, default: '', trim: true },
      city: { type: String, default: '', trim: true },
      state: { type: String, default: '', trim: true },
      postcode: { type: String, default: '', trim: true },
      country: { type: String, default: 'United Kingdom', trim: true },
    },
    hygieneCertUrl: { type: String },
    allergenCertUrl: { type: String },
    registrationConfirmUrl: { type: String },
    inspectionReportUrl: { type: String },
    insuranceCertUrl: { type: String },
    insuranceExpiryDate: { type: Date },
    drivingLicenceNumber: { type: String, trim: true },
    idDocumentUrl: { type: String },
    deliveryOptions: {
      selfDelivery: { type: Boolean, default: false },
      gateCollection: { type: Boolean, default: false },
      designatedCollection: { type: Boolean, default: true },
      collectionPointLabel: { type: String, trim: true },
      collectionPointAddress: { type: String, trim: true },
      collectionPointInstructions: { type: String, trim: true },
      collectionPointCoordinates: { type: [Number], default: undefined },
    },
    selfDeliveryRadiusKm: { type: Number, default: 5 },
    selfDeliveryMinOrderAmount: { type: Number, default: 0 },
    maxOrdersPerHour: { type: Number, default: 0 },
    availability: { type: String, trim: true },
    status: {
      type: String,
      enum: ['submitted', 'hygiene_check', 'kitchen_verification', 'setup_training', 'approved', 'rejected'],
      default: 'submitted',
      index: true,
    },
    reviewNotes: { type: String, trim: true },
    rejectionReason: { type: String, trim: true },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedByName: { type: String },
    reviewedAt: { type: Date },
    restaurant: { type: Schema.Types.ObjectId, ref: 'Restaurant', default: null },
    timeline: [
      {
        stage: { type: String },
        at: { type: Date, default: Date.now },
        note: { type: String },
        byName: { type: String },
      },
    ],
  },
  { timestamps: true }
);

const HomeChefApplication = mongoose.model<IHomeChefApplication>(
  'HomeChefApplication',
  homeChefApplicationSchema
);
export default HomeChefApplication;
