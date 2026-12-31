"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkExpiryDates = exports.updateDocumentStatus = exports.getOwnerDocuments = exports.uploadDocument = void 0;
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const document_model_1 = __importDefault(require("../models/document.model"));
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const user_model_1 = __importDefault(require("../models/user.model"));
exports.uploadDocument = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { documentName, documentType, expiryDate, issueDate, ownerType, ownerId, fileUrl, } = req.body;
    if (!documentName || !documentType || !ownerType || !ownerId || !fileUrl) {
        throw new appError_1.default('Please provide all required document fields', 400);
    }
    const user = req.user;
    if (user && user.role !== 'admin') {
        const normalizedOwnerType = String(ownerType || '').toLowerCase().trim();
        if (normalizedOwnerType === 'user' || normalizedOwnerType === 'rider') {
            if (user._id.toString() !== String(ownerId)) {
                throw new appError_1.default('You do not have permission to upload documents for this user', 403);
            }
        }
        else if (normalizedOwnerType === 'restaurant' || normalizedOwnerType === 'vendor') {
            const restaurant = await restaurant_model_1.default.findById(ownerId);
            const matchesRestaurantOwner = restaurant && restaurant.owner.toString() === user._id.toString();
            const matchesVendorSelf = normalizedOwnerType === 'vendor' && user._id.toString() === String(ownerId);
            if (!matchesRestaurantOwner && !matchesVendorSelf) {
                throw new appError_1.default('You do not have permission to upload documents for this restaurant', 403);
            }
        }
        else {
            throw new appError_1.default('Invalid document owner type', 403);
        }
    }
    const newDoc = await document_model_1.default.create({
        documentName,
        documentType,
        expiryDate: expiryDate ? new Date(expiryDate) : undefined,
        issueDate: issueDate ? new Date(issueDate) : undefined,
        ownerType,
        ownerId,
        fileUrl,
        verificationStatus: 'pending',
        expiryAlertSent: 'none',
    });
    res.status(201).json({
        status: 'success',
        data: {
            document: newDoc,
        },
    });
});
exports.getOwnerDocuments = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { ownerType, ownerId } = req.params;
    const user = req.user;
    if (user && user.role !== 'admin') {
        const normalizedOwnerType = String(ownerType || '').toLowerCase().trim();
        if (normalizedOwnerType === 'user' || normalizedOwnerType === 'rider') {
            if (user._id.toString() !== String(ownerId)) {
                throw new appError_1.default('You do not have permission to view these documents', 403);
            }
        }
        else if (normalizedOwnerType === 'restaurant' || normalizedOwnerType === 'vendor') {
            const restaurant = await restaurant_model_1.default.findById(ownerId);
            const matchesRestaurantOwner = restaurant && restaurant.owner.toString() === user._id.toString();
            const matchesVendorSelf = normalizedOwnerType === 'vendor' && user._id.toString() === String(ownerId);
            if (!matchesRestaurantOwner && !matchesVendorSelf) {
                throw new appError_1.default('You do not have permission to view these documents', 403);
            }
        }
        else {
            throw new appError_1.default('You do not have permission to view these documents', 403);
        }
    }
    const documents = await document_model_1.default.find({
        ownerType: ownerType,
        ownerId: ownerId,
    }).sort({ createdAt: -1 });
    res.status(200).json({
        status: 'success',
        results: documents.length,
        data: {
            documents,
        },
    });
});
exports.updateDocumentStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const { id } = req.params;
    const { verificationStatus, rejectionReason } = req.body;
    if (!['pending', 'verified', 'rejected', 'expired', 'update_requested'].includes(verificationStatus)) {
        throw new appError_1.default('Invalid verification status', 400);
    }
    const document = await document_model_1.default.findByIdAndUpdate(id, {
        verificationStatus,
        rejectionReason: verificationStatus === 'rejected' ? rejectionReason : undefined,
    }, { returnDocument: 'after', runValidators: true });
    if (!document) {
        throw new appError_1.default('Document not found', 404);
    }
    res.status(200).json({
        status: 'success',
        data: {
            document,
        },
    });
});
exports.checkExpiryDates = (0, catchAsync_1.catchAsync)(async (req, res) => {
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const fourteenDaysFromNow = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    // 1. Mark expired documents and flag associated accounts
    const expiredResult = await document_model_1.default.updateMany({
        expiryDate: { $lt: now },
        verificationStatus: { $ne: 'expired' },
    }, {
        $set: {
            verificationStatus: 'expired',
            expiryAlertSent: 'expired',
        },
    });
    // Find all expired documents to flag corresponding accounts
    const allExpiredDocs = await document_model_1.default.find({
        expiryDate: { $lt: now },
    });
    const expiredVendorIds = allExpiredDocs
        .filter((d) => d.ownerType === 'Vendor' || d.ownerType === 'restaurant')
        .map((d) => d.ownerId);
    const expiredRiderIds = allExpiredDocs
        .filter((d) => d.ownerType === 'Rider' || d.ownerType === 'rider')
        .map((d) => d.ownerId);
    if (expiredVendorIds.length > 0) {
        await restaurant_model_1.default.updateMany({ _id: { $in: expiredVendorIds } }, {
            $set: {
                complianceStatus: 'expired',
                isDocumentExpired: true,
                documentExpiryFlagReason: 'One or more required partner compliance documents have expired.',
            },
        });
    }
    if (expiredRiderIds.length > 0) {
        await user_model_1.default.updateMany({ _id: { $in: expiredRiderIds } }, {
            $set: {
                'riderProfile.isDocumentExpired': true,
                'riderProfile.complianceStatus': 'expired',
            },
        });
    }
    // 2. Query documents expiring within 30, 14, 7 days that haven't had their corresponding alerts sent
    const thirtyDayDocs = await document_model_1.default.find({
        expiryDate: { $gte: now, $lte: thirtyDaysFromNow },
        expiryAlertSent: { $in: ['none'] },
    });
    const fourteenDayDocs = await document_model_1.default.find({
        expiryDate: { $gte: now, $lte: fourteenDaysFromNow },
        expiryAlertSent: { $in: ['none', '30_days'] },
    });
    const sevenDayDocs = await document_model_1.default.find({
        expiryDate: { $gte: now, $lte: sevenDaysFromNow },
        expiryAlertSent: { $in: ['none', '30_days', '14_days'] },
    });
    // Update alert statuses
    await document_model_1.default.updateMany({ _id: { $in: thirtyDayDocs.map((d) => d._id) } }, { $set: { expiryAlertSent: '30_days' } });
    await document_model_1.default.updateMany({ _id: { $in: fourteenDayDocs.map((d) => d._id) } }, { $set: { expiryAlertSent: '14_days' } });
    await document_model_1.default.updateMany({ _id: { $in: sevenDayDocs.map((d) => d._id) } }, { $set: { expiryAlertSent: '7_days' } });
    res.status(200).json({
        status: 'success',
        data: {
            expiredCount: expiredResult.modifiedCount,
            thirtyDayAlerts: thirtyDayDocs.length,
            fourteenDayAlerts: fourteenDayDocs.length,
            sevenDayAlerts: sevenDayDocs.length,
        },
    });
});
