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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = __importDefault(require("crypto"));
const user_model_1 = __importStar(require("../models/user.model"));
const riderOnboarding_model_1 = __importDefault(require("../models/riderOnboarding.model"));
const accountDeletionRequest_model_1 = __importStar(require("../models/accountDeletionRequest.model"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const email_service_1 = __importDefault(require("../services/email.service"));
const notification_service_1 = __importDefault(require("../services/notification.service"));
const sms_util_1 = require("../utils/sms.util");
const logger_1 = __importDefault(require("../utils/logger"));
class UserController {
    constructor() {
        /**
         * Add a new saved address
         */
        this.addAddress = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.user._id);
            if (!user)
                throw new appError_1.default('User not found', 404);
            // If setting as default, unset others
            if (req.body.isDefault) {
                user.savedAddresses.forEach(addr => addr.isDefault = false);
            }
            user.savedAddresses.push(req.body);
            await user.save();
            res.status(200).json({
                status: 'success',
                data: { addresses: user.savedAddresses },
            });
        });
        /**
         * Get all saved addresses
         */
        this.getAddresses = (0, catchAsync_1.catchAsync)(async (req, res) => {
            res.status(200).json({
                status: 'success',
                data: { addresses: req.user.savedAddresses },
            });
        });
        /**
         * Delete a saved address
         */
        this.deleteAddress = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.user._id);
            if (!user)
                throw new appError_1.default('User not found', 404);
            user.savedAddresses = user.savedAddresses.filter((addr) => addr._id.toString() !== req.params.id);
            await user.save();
            res.status(200).json({
                status: 'success',
                data: { addresses: user.savedAddresses },
            });
        });
        /**
         * Toggle a restaurant in favorites
         */
        this.toggleFavorite = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { restaurantId } = req.body;
            const user = await user_model_1.default.findById(req.user._id);
            if (!user)
                throw new appError_1.default('User not found', 404);
            const index = user.favorites.indexOf(restaurantId);
            if (index === -1) {
                user.favorites.push(restaurantId);
            }
            else {
                user.favorites.splice(index, 1);
            }
            await user.save();
            res.status(200).json({
                status: 'success',
                data: { favorites: user.favorites },
            });
        });
        /**
         * Get all favorite restaurants
         */
        this.getFavorites = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.user._id).populate('favorites');
            res.status(200).json({
                status: 'success',
                data: { favorites: user?.favorites || [] },
            });
        });
        /**
         * Get authenticated user profile
         */
        this.getProfile = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.user._id).select('-password');
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { user },
            });
        });
        /**
         * Update user profile
         */
        this.updateProfile = (0, catchAsync_1.catchAsync)(async (req, res) => {
            // Filter out unwanted fields that shouldn't be manually updated here
            const { name, email, phoneNumber, phone, profileImage, vehicleType, vehicleNumber, vehicleSpecs, country, countryCode } = req.body;
            const incomingPhone = phoneNumber !== undefined ? phoneNumber : phone;
            const updateData = {};
            if (name)
                updateData.name = name;
            if (email && email.trim() !== '')
                updateData.email = email.toLowerCase();
            if (incomingPhone && incomingPhone.trim() !== '')
                updateData.phoneNumber = incomingPhone.trim();
            if (profileImage !== undefined)
                updateData.profileImage = profileImage;
            if (vehicleType)
                updateData.vehicleType = vehicleType;
            if (vehicleNumber !== undefined)
                updateData.vehicleNumber = vehicleNumber;
            if (country !== undefined || countryCode !== undefined) {
                const cUpper = String(countryCode || country || '').trim().toUpperCase();
                if (cUpper === 'IT' || cUpper === 'ITALY' || cUpper === 'ITALIA') {
                    updateData.country = 'Italy';
                    updateData.countryCode = 'IT';
                    updateData.isItaly = true;
                    updateData.isUk = false;
                    updateData.isNigeria = false;
                }
                else if (cUpper === 'GB' || cUpper === 'UK' || cUpper === 'UNITED KINGDOM') {
                    updateData.country = 'United Kingdom';
                    updateData.countryCode = 'GB';
                    updateData.isItaly = false;
                    updateData.isUk = true;
                    updateData.isNigeria = false;
                }
                else if (cUpper === 'NG' || cUpper === 'NIGERIA') {
                    updateData.country = 'Nigeria';
                    updateData.countryCode = 'NG';
                    updateData.isItaly = false;
                    updateData.isUk = false;
                    updateData.isNigeria = true;
                }
            }
            if (vehicleSpecs !== undefined && typeof vehicleSpecs === 'object') {
                if (vehicleSpecs.topSpeed !== undefined)
                    updateData['vehicleSpecs.topSpeed'] = vehicleSpecs.topSpeed;
                if (vehicleSpecs.deliveryRange !== undefined)
                    updateData['vehicleSpecs.deliveryRange'] = vehicleSpecs.deliveryRange;
                if (vehicleSpecs.cargoCapacity !== undefined)
                    updateData['vehicleSpecs.cargoCapacity'] = vehicleSpecs.cargoCapacity;
                if (vehicleSpecs.fuelCost !== undefined)
                    updateData['vehicleSpecs.fuelCost'] = vehicleSpecs.fuelCost;
                if (vehicleSpecs.batteryCapacity !== undefined)
                    updateData['vehicleSpecs.batteryCapacity'] = vehicleSpecs.batteryCapacity;
            }
            // If an explicitly empty string is sent for a unique field, unset it using $unset so it doesn't trigger E11000
            const unsetData = {};
            if (email !== undefined && email.trim() === '')
                unsetData.email = 1;
            if (incomingPhone !== undefined && incomingPhone.trim() === '')
                unsetData.phoneNumber = 1;
            const updatePayload = { $set: updateData };
            if (Object.keys(unsetData).length > 0) {
                updatePayload.$unset = unsetData;
            }
            const user = await user_model_1.default.findByIdAndUpdate(req.user._id, updatePayload, { new: true, returnDocument: 'after', runValidators: true }).select('-password');
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            // Keep RiderOnboarding in sync if courier updates vehicle or photo
            if (user.role === user_model_1.UserRole.RIDER) {
                try {
                    const onboardingUpdate = {};
                    if (vehicleType) {
                        const normMethod = vehicleType === 'motorbike' ? 'motorcycle' : vehicleType;
                        onboardingUpdate.deliveryMethod = normMethod;
                        onboardingUpdate['vehicle.vehicleType'] = normMethod;
                    }
                    if (vehicleNumber !== undefined) {
                        onboardingUpdate['vehicle.registrationNumber'] = vehicleNumber;
                    }
                    if (profileImage) {
                        onboardingUpdate.profilePhotoUrl = profileImage;
                        onboardingUpdate['documents.riderPhoto'] = profileImage;
                    }
                    if (Object.keys(onboardingUpdate).length > 0) {
                        await riderOnboarding_model_1.default.findOneAndUpdate({ user: user._id }, { $set: onboardingUpdate }, { upsert: false });
                    }
                }
                catch (onboardingErr) {
                    logger_1.default.warn('Failed to sync RiderOnboarding on profile update:', onboardingErr?.message);
                }
            }
            res.status(200).json({
                status: 'success',
                data: { user },
            });
        });
        /**
         * Update user FCM / Push notification token
         */
        this.updateFcmToken = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { fcmToken } = req.body;
            if (!fcmToken) {
                throw new appError_1.default('FCM push token is required', 400);
            }
            const user = await user_model_1.default.findByIdAndUpdate(req.user._id, { fcmToken }, { returnDocument: 'after', runValidators: true }).select('-password');
            res.status(200).json({
                status: 'success',
                data: { user },
            });
        });
        /**
         * Toggle Rider / Vendor Online Shift Status
         */
        this.toggleOnlineStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { isOnline } = req.body;
            const requestedOnline = Boolean(isOnline);
            // Gatekeeping: Courier must be approved by admin before going online
            if (requestedOnline && req.user?.role === user_model_1.UserRole.RIDER) {
                if (req.user.riderVerificationStatus !== 'approved') {
                    throw new appError_1.default('Your courier account is pending document verification and admin approval. You cannot go online until approved.', 403);
                }
            }
            const user = await user_model_1.default.findByIdAndUpdate(req.user._id, { isOnline: requestedOnline }, { returnDocument: 'after', runValidators: true }).select('-password');
            res.status(200).json({
                status: 'success',
                message: `Shift status set to ${requestedOnline ? 'Online' : 'Offline'}`,
                data: { user },
            });
        });
        /**
         * Get Responsible Purchasing Settings & GoEat Buddy
         */
        this.getResponsiblePurchasing = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.user._id).select('responsiblePurchasing');
            const rp = user?.responsiblePurchasing?.toObject ? user.responsiblePurchasing.toObject() : user?.responsiblePurchasing;
            const sanitizedRp = rp ? {
                ...rp,
                buddy: (rp.buddy && rp.buddy.name && rp.buddy.name.trim()) ? rp.buddy : undefined,
            } : {
                spendingLimit: { enabled: false, period: 'week' },
                orderLimit: { enabled: false, period: 'week' },
                takeABreak: { enabled: false, durationDays: 0 },
                selfExclusion: { enabled: false },
                buddy: undefined,
            };
            res.status(200).json({
                status: 'success',
                data: {
                    responsiblePurchasing: sanitizedRp,
                },
            });
        });
        /**
         * Update Responsible Purchasing Settings & GoEat Buddy
         */
        this.updateResponsiblePurchasing = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { responsiblePurchasing } = req.body;
            if (!responsiblePurchasing) {
                throw new appError_1.default('responsiblePurchasing settings payload is required', 400);
            }
            const payload = { ...responsiblePurchasing };
            let shouldSendInvite = false;
            let inviteToken;
            if (payload.buddy && (!payload.buddy.name || !payload.buddy.name.trim())) {
                delete payload.buddy;
            }
            else if (payload.buddy && payload.buddy.name && payload.buddy.contact) {
                inviteToken = crypto_1.default.randomBytes(24).toString('hex');
                payload.buddy.inviteToken = inviteToken;
                payload.buddy.status = 'pending';
                payload.buddy.invitedAt = new Date();
                shouldSendInvite = true;
            }
            let updateQuery = { responsiblePurchasing: payload };
            if (!payload.buddy) {
                updateQuery = {
                    ...updateQuery,
                    $unset: { 'responsiblePurchasing.buddy': 1 },
                };
            }
            const user = await user_model_1.default.findByIdAndUpdate(req.user._id, updateQuery, { returnDocument: 'after', runValidators: true }).select('-password');
            // Trigger outbound invitation dispatch asynchronously
            if (shouldSendInvite && payload.buddy && inviteToken) {
                const baseUrl = (process.env.RENDER_EXTERNAL_URL || 'https://api.goeatone.com').replace(/\/$/, '');
                const acceptUrl = `${baseUrl}/api/v1/users/buddy/respond?token=${inviteToken}&action=accept`;
                const declineUrl = `${baseUrl}/api/v1/users/buddy/respond?token=${inviteToken}&action=decline`;
                const isEmail = payload.buddy.contact.includes('@');
                const senderName = user?.name || 'A friend';
                if (isEmail) {
                    email_service_1.default.sendBuddyInvitation(payload.buddy.contact, {
                        buddyName: payload.buddy.name,
                        userName: senderName,
                        acceptUrl,
                        declineUrl,
                    });
                }
                else {
                    (0, sms_util_1.sendSMS)(payload.buddy.contact, `Hi ${payload.buddy.name}, ${senderName} invited you to be their GoEatOne Buddy on Go-Eat. Tap here to accept: ${acceptUrl}`);
                }
            }
            const resultRp = user?.responsiblePurchasing?.toObject ? user.responsiblePurchasing.toObject() : user?.responsiblePurchasing;
            const sanitizedResult = resultRp ? {
                ...resultRp,
                buddy: (resultRp.buddy && resultRp.buddy.name && resultRp.buddy.name.trim()) ? resultRp.buddy : undefined,
            } : undefined;
            res.status(200).json({
                status: 'success',
                message: 'Responsible purchasing settings updated successfully',
                data: {
                    responsiblePurchasing: sanitizedResult,
                },
            });
        });
        /**
         * Resend GoEatOne Buddy invitation SMS/Email
         */
        this.resendBuddyInvite = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.user._id);
            if (!user)
                throw new appError_1.default('User not found', 404);
            const buddy = user.responsiblePurchasing?.buddy;
            if (!buddy || !buddy.name || !buddy.contact) {
                throw new appError_1.default('No buddy has been designated on this account', 400);
            }
            const inviteToken = crypto_1.default.randomBytes(24).toString('hex');
            user.responsiblePurchasing.buddy.inviteToken = inviteToken;
            user.responsiblePurchasing.buddy.status = 'pending';
            user.responsiblePurchasing.buddy.invitedAt = new Date();
            await user.save({ validateBeforeSave: false });
            const baseUrl = (process.env.RENDER_EXTERNAL_URL || 'https://api.goeatone.com').replace(/\/$/, '');
            const acceptUrl = `${baseUrl}/api/v1/users/buddy/respond?token=${inviteToken}&action=accept`;
            const declineUrl = `${baseUrl}/api/v1/users/buddy/respond?token=${inviteToken}&action=decline`;
            const isEmail = buddy.contact.includes('@');
            const senderName = user.name || 'A friend';
            if (isEmail) {
                email_service_1.default.sendBuddyInvitation(buddy.contact, {
                    buddyName: buddy.name,
                    userName: senderName,
                    acceptUrl,
                    declineUrl,
                });
            }
            else {
                (0, sms_util_1.sendSMS)(buddy.contact, `Hi ${buddy.name}, ${senderName} invited you to be their GoEatOne Buddy on Go-Eat. Tap here to accept: ${acceptUrl}`);
            }
            res.status(200).json({
                status: 'success',
                message: `Invitation resent to ${buddy.name}`,
            });
        });
        /**
         * Public Web Hook: Buddy accepts or declines an invitation via mobile browser
         */
        this.respondToBuddyInvite = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { token, action } = req.query;
            if (!token || !action) {
                return res.status(400).send(renderBuddyResponseHtml({
                    status: 'error',
                    title: 'Invalid Request',
                    message: 'This invitation link is missing required parameters or is improperly formatted.',
                }));
            }
            const user = await user_model_1.default.findOne({ 'responsiblePurchasing.buddy.inviteToken': token });
            if (!user || !user.responsiblePurchasing?.buddy) {
                return res.status(404).send(renderBuddyResponseHtml({
                    status: 'error',
                    title: 'Link Expired or Invalid',
                    message: 'This invitation link has either expired, already been accepted, or is no longer valid.',
                }));
            }
            const buddy = user.responsiblePurchasing.buddy;
            const buddyName = buddy.name;
            const userName = user.name || 'Your friend';
            if (action === 'decline') {
                buddy.status = 'declined';
                buddy.inviteToken = undefined;
                await user.save({ validateBeforeSave: false });
                return res.status(200).send(renderBuddyResponseHtml({
                    status: 'declined',
                    title: 'Invitation Declined',
                    message: `You have declined the GoEatOne Buddy invitation from ${userName}. No further messages or notifications will be sent to you.`,
                }));
            }
            if (action === 'accept') {
                buddy.status = 'active';
                buddy.acceptedAt = new Date();
                buddy.inviteToken = undefined;
                await user.save({ validateBeforeSave: false });
                // Send real-time push notification and in-app message to user
                notification_service_1.default.sendNotification(user._id.toString(), 'GoEatOne Buddy Accepted! 🎉', `${buddyName} accepted your invitation and is now your GoEatOne Buddy.`, { type: 'BUDDY_ACCEPTED' }).catch(err => logger_1.default.error('Failed to send buddy accepted notification:', err));
                return res.status(200).send(renderBuddyResponseHtml({
                    status: 'success',
                    title: `You're now ${userName}'s GoEatOne Buddy!`,
                    message: `Thank you for being someone ${userName} can count on for responsible purchasing support. You will never see their orders, food choices, or payment details.`,
                }));
            }
            return res.status(400).send(renderBuddyResponseHtml({
                status: 'error',
                title: 'Unknown Action',
                message: 'The requested action is not recognized.',
            }));
        });
        /**
         * Delete authenticated user's own account (Self-Service Account Deletion - Apple Guideline 5.1.1(v))
         * Deletions are not immediate: a scheduled (48h) wipe request is recorded instead.
         */
        this.deleteMyAccount = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const userId = req.user._id;
            const user = await user_model_1.default.findById(userId);
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            let deletionRequest = await accountDeletionRequest_model_1.default.findOne({
                user: userId,
                status: accountDeletionRequest_model_1.DeletionRequestStatus.PENDING,
            });
            if (!deletionRequest) {
                deletionRequest = await accountDeletionRequest_model_1.default.create({
                    user: userId,
                    userName: user.name || 'User',
                    userEmail: user.email || '',
                    userPhone: user.phoneNumber || '',
                    reasons: ['Account closure requested from the app'],
                    feedback: '',
                    scheduledWipeAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
                });
                logger_1.default.info(`User ${userId} (${user.email || user.phoneNumber}) requested self-service account deletion. Scheduled wipe at ${deletionRequest.scheduledWipeAt.toISOString()}`);
            }
            res.status(200).json({
                status: 'success',
                message: 'Your account deletion request has been received and is being processed.',
                data: {
                    requestId: deletionRequest._id,
                    scheduledWipeAt: deletionRequest.scheduledWipeAt,
                },
            });
        });
        /**
         * Submit an in-app account deletion request with user survey reasons
         * Records request for admin review and schedules a delayed (48h) account wipe.
         */
        this.requestAccountDeletion = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const userId = req.user._id;
            const { reasons, feedback } = req.body;
            if (!reasons || !Array.isArray(reasons) || reasons.length === 0) {
                throw new appError_1.default('Please select at least one reason for deleting your account.', 400);
            }
            const user = await user_model_1.default.findById(userId);
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            let deletionRequest = await accountDeletionRequest_model_1.default.findOne({
                user: userId,
                status: accountDeletionRequest_model_1.DeletionRequestStatus.PENDING,
            });
            if (!deletionRequest) {
                deletionRequest = await accountDeletionRequest_model_1.default.create({
                    user: userId,
                    userName: user.name || 'User',
                    userEmail: user.email || '',
                    userPhone: user.phoneNumber || '',
                    reasons,
                    feedback: typeof feedback === 'string' ? feedback.trim() : '',
                    scheduledWipeAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
                });
                logger_1.default.info(`User ${userId} (${user.email || user.phoneNumber}) requested account deletion. Scheduled wipe at ${deletionRequest.scheduledWipeAt.toISOString()}`);
            }
            res.status(201).json({
                status: 'success',
                message: 'Your account deletion request has been received and is being processed.',
                data: {
                    requestId: deletionRequest._id,
                    scheduledWipeAt: deletionRequest.scheduledWipeAt,
                },
            });
        });
    }
}
function renderBuddyResponseHtml(options) {
    const isSuccess = options.status === 'success';
    const isDeclined = options.status === 'declined';
    const iconSvg = isSuccess
        ? `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`
        : isDeclined
            ? `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`
            : `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#EF4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${options.title} | Go-Eat</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #F3F4F6;
      color: #1F2937;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      padding: 20px;
    }
    .card {
      background: #FFFFFF;
      max-width: 480px;
      width: 100%;
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 20px 25px -5px rgba(0,0,0,0.08), 0 10px 10px -5px rgba(0,0,0,0.04);
      text-align: center;
    }
    .header {
      background: #004320;
      padding: 32px 24px 28px;
      color: #FFFFFF;
    }
    .brand {
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.5px;
    }
    .subhead {
      font-size: 13px;
      color: #A7F3D0;
      margin-top: 4px;
      font-weight: 500;
    }
    .content {
      padding: 36px 28px;
    }
    .icon-container {
      width: 80px;
      height: 80px;
      border-radius: 50%;
      background: ${isSuccess ? '#ECFDF5' : isDeclined ? '#F3F4F6' : '#FEF2F2'};
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 20px;
    }
    h2 {
      font-size: 22px;
      font-weight: 700;
      color: #111827;
      margin-bottom: 12px;
      line-height: 1.3;
    }
    p {
      font-size: 15px;
      line-height: 1.6;
      color: #4B5563;
      margin-bottom: 24px;
    }
    .badge-box {
      background: #F9FAFB;
      border: 1px solid #E5E7EB;
      border-radius: 14px;
      padding: 16px;
      font-size: 13px;
      color: #6B7280;
      line-height: 1.5;
      margin-bottom: 24px;
      text-align: left;
    }
    .footer-note {
      font-size: 12px;
      color: #9CA3AF;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="brand">Go-Eat</div>
      <div class="subhead">Responsible Purchasing Safeguard</div>
    </div>
    <div class="content">
      <div class="icon-container">
        ${iconSvg}
      </div>
      <h2>${options.title}</h2>
      <p>${options.message}</p>
      ${isSuccess ? `
      <div class="badge-box">
        🛡️ <strong>Privacy Protection:</strong> You will never see purchase amounts, ordered items, delivery locations, or billing details. You are only registered to support responsible choices.
      </div>
      ` : ''}
      <div class="footer-note">You may now safely close this browser window.</div>
    </div>
  </div>
</body>
</html>`;
}
exports.default = new UserController();
