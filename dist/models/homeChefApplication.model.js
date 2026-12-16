"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const homeChefApplicationSchema = new mongoose_1.Schema({
    applicant: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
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
    reviewedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User' },
    reviewedByName: { type: String },
    reviewedAt: { type: Date },
    restaurant: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Restaurant', default: null },
    timeline: [
        {
            stage: { type: String },
            at: { type: Date, default: Date.now },
            note: { type: String },
            byName: { type: String },
        },
    ],
}, { timestamps: true });
const HomeChefApplication = mongoose_1.default.model('HomeChefApplication', homeChefApplicationSchema);
exports.default = HomeChefApplication;
