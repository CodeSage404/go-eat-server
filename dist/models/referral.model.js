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
const referralSchema = new mongoose_1.Schema({
    registrant: {
        type: mongoose_1.Schema.Types.ObjectId,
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
    fieldMarketer: { type: mongoose_1.Schema.Types.ObjectId, ref: 'FieldMarketer', default: null, index: true },
    referrerUser: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', default: null },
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
            by: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User' },
            byName: { type: String },
            note: { type: String },
            at: { type: Date, default: Date.now },
        },
    ],
    attributionHistory: [
        {
            previousMarketer: { type: mongoose_1.Schema.Types.ObjectId, ref: 'FieldMarketer' },
            previousCode: { type: String },
            newMarketer: { type: mongoose_1.Schema.Types.ObjectId, ref: 'FieldMarketer' },
            newCode: { type: String },
            changedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User' },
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
}, { timestamps: true });
referralSchema.index({ fieldMarketer: 1, paymentStatus: 1 });
referralSchema.index({ createdAt: -1 });
const Referral = mongoose_1.default.model('Referral', referralSchema);
exports.default = Referral;
