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
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const auth_service_1 = __importDefault(require("../services/auth.service"));
const user_model_1 = __importStar(require("../models/user.model"));
const riderOnboarding_model_1 = __importDefault(require("../models/riderOnboarding.model"));
const otp_util_1 = __importDefault(require("../utils/otp.util"));
const email_service_1 = __importDefault(require("../services/email.service"));
const logger_1 = __importDefault(require("../utils/logger"));
const twilioVerify_util_1 = require("../utils/twilioVerify.util");
const auditLogger_1 = require("../utils/auditLogger");
const referral_service_1 = __importDefault(require("../services/referral.service"));
class AuthController {
    constructor() {
        this.signupUser = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, phoneNumber, password } = req.body;
            if (!password || (!email && !phoneNumber)) {
                throw new appError_1.default('Please provide email or phone number along with password', 400);
            }
            // Validate referral code (active marketer / user code, no self-referral)
            const referralAttribution = await referral_service_1.default.buildSignupAttribution(req.body.referralCode, {
                email,
                phoneNumber,
            });
            // Validate uniqueness against existing VERIFIED users (does NOT write to DB yet)
            const cleanData = await auth_service_1.default.validateUniqueness({
                ...this.pickSignupFields(req.body, false),
                role: user_model_1.UserRole.CUSTOMER,
                status: user_model_1.UserStatus.ACTIVE,
                ...referralAttribution,
            });
            const identifier = cleanData.email || cleanData.phoneNumber;
            if (!identifier) {
                throw new appError_1.default('Verification identifier missing', 400);
            }
            // Cache pending registration in Redis for 10 minutes (stored under raw identifier and all phone variations)
            await otp_util_1.default.storePendingUser(identifier, cleanData, 600);
            if (cleanData.phoneNumber) {
                const e164 = (0, twilioVerify_util_1.formatPhoneNumber)(cleanData.phoneNumber);
                const local = cleanData.phoneNumber.startsWith('+234')
                    ? '0' + cleanData.phoneNumber.slice(4)
                    : cleanData.phoneNumber;
                await otp_util_1.default.storePendingUser(e164, cleanData, 600);
                await otp_util_1.default.storePendingUser(local, cleanData, 600);
            }
            // Dispatch verification OTP via both email and phone
            const dispatchResult = await this.initiateVerification(cleanData.email, cleanData.phoneNumber);
            res.status(200).json({
                status: 'success',
                message: `Signup details saved. A fresh verification code has been sent via ${dispatchResult.channel}.`,
                data: {
                    channel: dispatchResult.channel,
                    remainingAttempts: dispatchResult.remaining,
                },
            });
        });
        this.signupCourier = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, phoneNumber, password } = req.body;
            if (!password || (!email && !phoneNumber)) {
                throw new appError_1.default('Please provide email or phone number along with password', 400);
            }
            const referralAttribution = await referral_service_1.default.buildSignupAttribution(req.body.referralCode, {
                email,
                phoneNumber,
            });
            const cleanData = await auth_service_1.default.validateUniqueness({
                ...this.pickSignupFields(req.body, true),
                hasSkippedRiderOnboarding: Boolean(req.body.hasSkippedRiderOnboarding),
                role: user_model_1.UserRole.RIDER,
                status: user_model_1.UserStatus.PENDING,
                ...referralAttribution,
            });
            const identifier = cleanData.email || cleanData.phoneNumber;
            if (!identifier) {
                throw new appError_1.default('Verification identifier missing', 400);
            }
            await otp_util_1.default.storePendingUser(identifier, cleanData, 600);
            if (cleanData.phoneNumber) {
                const e164 = (0, twilioVerify_util_1.formatPhoneNumber)(cleanData.phoneNumber);
                const local = cleanData.phoneNumber.startsWith('+234')
                    ? '0' + cleanData.phoneNumber.slice(4)
                    : cleanData.phoneNumber;
                await otp_util_1.default.storePendingUser(e164, cleanData, 600);
                await otp_util_1.default.storePendingUser(local, cleanData, 600);
            }
            const dispatchResult = await this.initiateVerification(cleanData.email, cleanData.phoneNumber);
            res.status(200).json({
                status: 'success',
                message: `Courier signup details saved. A fresh verification code has been sent via ${dispatchResult.channel}.`,
                data: {
                    channel: dispatchResult.channel,
                    remainingAttempts: dispatchResult.remaining,
                },
            });
        });
        this.signupVendor = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, phoneNumber, password } = req.body;
            if (!password || (!email && !phoneNumber)) {
                throw new appError_1.default('Please provide email or phone number along with password', 400);
            }
            const referralAttribution = await referral_service_1.default.buildSignupAttribution(req.body.referralCode, {
                email,
                phoneNumber,
            });
            const cleanData = await auth_service_1.default.validateUniqueness({
                ...this.pickSignupFields(req.body, false),
                role: user_model_1.UserRole.VENDOR,
                status: user_model_1.UserStatus.PENDING,
                ...referralAttribution,
            });
            const identifier = cleanData.email || cleanData.phoneNumber;
            if (!identifier) {
                throw new appError_1.default('Verification identifier missing', 400);
            }
            await otp_util_1.default.storePendingUser(identifier, cleanData, 600);
            if (cleanData.phoneNumber) {
                const e164 = (0, twilioVerify_util_1.formatPhoneNumber)(cleanData.phoneNumber);
                const local = cleanData.phoneNumber.startsWith('+234')
                    ? '0' + cleanData.phoneNumber.slice(4)
                    : cleanData.phoneNumber;
                await otp_util_1.default.storePendingUser(e164, cleanData, 600);
                await otp_util_1.default.storePendingUser(local, cleanData, 600);
            }
            const dispatchResult = await this.initiateVerification(cleanData.email, cleanData.phoneNumber);
            res.status(200).json({
                status: 'success',
                message: `Vendor signup details saved. A fresh verification code has been sent via ${dispatchResult.channel}.`,
                data: {
                    channel: dispatchResult.channel,
                    remainingAttempts: dispatchResult.remaining,
                },
            });
        });
        this.verifyOTP = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, phoneNumber, otp } = req.body;
            const identifier = email || phoneNumber;
            if (!identifier || !otp) {
                throw new appError_1.default('Please provide email or phone number and OTP code', 400);
            }
            let isValid = false;
            if (phoneNumber) {
                isValid = await (0, twilioVerify_util_1.checkWhatsAppVerification)(phoneNumber, otp);
            }
            else if (email) {
                isValid = await otp_util_1.default.verifyOTP(email.toLowerCase(), otp);
            }
            if (!isValid) {
                throw new appError_1.default('Invalid or expired OTP code', 400);
            }
            // Reset OTP request rate limit upon successful verification
            await otp_util_1.default.resetRequestLimit(identifier);
            let user;
            let token;
            // Check if there is a pending registration payload cached in Redis across all phone variations
            let pendingUserData = await otp_util_1.default.getPendingUser(identifier);
            if (!pendingUserData && phoneNumber) {
                const e164 = (0, twilioVerify_util_1.formatPhoneNumber)(phoneNumber);
                const local = phoneNumber.startsWith('+234') ? '0' + phoneNumber.slice(4) : phoneNumber;
                pendingUserData = (await otp_util_1.default.getPendingUser(e164)) || (await otp_util_1.default.getPendingUser(local));
            }
            if (pendingUserData) {
                // NOW save the verified user document into MongoDB
                const result = await auth_service_1.default.createVerifiedUser(pendingUserData);
                user = result.user;
                token = result.token;
                (0, auditLogger_1.logPlatformActivity)({
                    user: user.name || user.email || user.phoneNumber || 'User',
                    action: `New user verified and registered: ${user.name || 'User'} (${user.email || user.phoneNumber || ''}) [Role: ${(user.role || 'user').toUpperCase()}]`,
                    category: 'auth',
                    ipAddress: req.ip || '127.0.0.1',
                    status: 'success',
                });
                await otp_util_1.default.deletePendingUser(identifier);
                if (phoneNumber) {
                    await otp_util_1.default.deletePendingUser((0, twilioVerify_util_1.formatPhoneNumber)(phoneNumber));
                    const local = phoneNumber.startsWith('+234') ? '0' + phoneNumber.slice(4) : phoneNumber;
                    await otp_util_1.default.deletePendingUser(local);
                }
                // 🚲 Automatically provision and sync RiderOnboarding profile for new couriers
                if (user.role === user_model_1.UserRole.RIDER) {
                    const rawVehicleType = pendingUserData.vehicleType || user.vehicleType || 'motorcycle';
                    const deliveryMethod = rawVehicleType === 'motorbike' ? 'motorcycle' : rawVehicleType;
                    const docs = pendingUserData.documents || {};
                    const hasDocuments = Boolean(docs.riderPhoto ||
                        docs.selfieVerification ||
                        docs.license ||
                        docs.vehiclePhoto ||
                        docs.proofOfAddress);
                    const hasSkipped = Boolean(pendingUserData.hasSkippedRiderOnboarding);
                    const initialStatus = hasDocuments && !hasSkipped ? 'under_review' : 'pending';
                    await riderOnboarding_model_1.default.findOneAndUpdate({ user: user._id }, {
                        $set: {
                            fullName: user.name || pendingUserData.name || '',
                            phoneNumber: user.phoneNumber || pendingUserData.phoneNumber || '',
                            emailAddress: user.email || pendingUserData.email || '',
                            dob: 'Not provided',
                            residentialAddress: 'Not provided',
                            emergencyContact: {
                                name: 'Not provided',
                                phone: user.phoneNumber || pendingUserData.phoneNumber || 'Not provided',
                                relationship: 'Not provided',
                            },
                            country: user.country || 'Nigeria',
                            countryCode: user.countryCode || (user.isNigeria ? 'NG' : 'GB'),
                            deliveryMethod,
                            vehicle: {
                                vehicleType: deliveryMethod,
                                registrationNumber: pendingUserData.vehicleNumber || user.vehicleNumber || '',
                                vehiclePhotoUrl: docs.vehiclePhoto || undefined,
                            },
                            documents: {
                                riderPhoto: docs.riderPhoto || docs.selfieVerification || user.profileImage,
                                selfieVerification: docs.selfieVerification || docs.riderPhoto || user.profileImage,
                                driverLicense: docs.license || docs.driverLicense,
                                proofOfAddress: docs.proofOfAddress,
                                vehiclePhoto: docs.vehiclePhoto,
                                vehicleRegistration: docs.vehicleRegistration || docs.vehiclePapers,
                            },
                            status: initialStatus,
                        },
                        $setOnInsert: {
                            user: user._id,
                            currentStep: 1,
                        },
                    }, { upsert: true, returnDocument: 'after' });
                    const updatedUser = await user_model_1.default.findByIdAndUpdate(user._id, {
                        riderVerificationStatus: initialStatus,
                        hasSkippedRiderOnboarding: hasSkipped,
                    }, { returnDocument: 'after' });
                    if (updatedUser) {
                        user = updatedUser;
                    }
                    // Operational alert to support@goeatone.com if documents were submitted at signup
                    if (initialStatus === 'under_review') {
                        const submittedDocs = [];
                        if (docs.license || docs.driverLicense)
                            submittedDocs.push("Driver's License");
                        if (docs.riderPhoto || docs.selfieVerification)
                            submittedDocs.push('Selfie Photo');
                        if (docs.proofOfAddress)
                            submittedDocs.push('Proof of Address');
                        if (docs.vehiclePhoto)
                            submittedDocs.push('Vehicle Photo');
                        if (docs.vehicleRegistration || docs.vehiclePapers)
                            submittedDocs.push('Vehicle Registration Papers');
                        const documentsList = submittedDocs.length > 0 ? submittedDocs.join(', ') : 'Initial Registration Documents Uploaded';
                        email_service_1.default.sendAdminRiderSubmissionAlert({
                            riderName: user.name || pendingUserData.name || 'Courier',
                            email: user.email || pendingUserData.email || 'Not provided',
                            phoneNumber: user.phoneNumber || pendingUserData.phoneNumber || 'Not provided',
                            deliveryMethod,
                            vehicleReg: pendingUserData.vehicleNumber || user.vehicleNumber || 'N/A',
                            country: user.country || 'Nigeria',
                            documentsList,
                            riderId: user._id.toString(),
                        }).catch((adminErr) => {
                            logger_1.default.warn(`⚠️ Failed to dispatch admin rider signup alert: ${adminErr.message}`);
                        });
                    }
                }
            }
            else {
                // Update existing DB user if already present
                const query = email
                    ? { email: email.toLowerCase() }
                    : {
                        $or: [
                            { phoneNumber },
                            { phoneNumber: (0, twilioVerify_util_1.formatPhoneNumber)(phoneNumber) },
                            { phoneNumber: phoneNumber.startsWith('+234') ? '0' + phoneNumber.slice(4) : phoneNumber },
                        ],
                    };
                user = await user_model_1.default.findOneAndUpdate(query, { isVerified: true }, { returnDocument: 'after' });
                if (!user) {
                    throw new appError_1.default('User registration not found. Please sign up again.', 404);
                }
                token = auth_service_1.default.signToken(user._id);
                // Ensure existing verified rider has a linked RiderOnboarding document
                if (user.role === user_model_1.UserRole.RIDER) {
                    const existingOnboarding = await riderOnboarding_model_1.default.findOne({ user: user._id });
                    if (!existingOnboarding) {
                        const rawMethod = user.vehicleType || 'motorcycle';
                        const deliveryMethod = (rawMethod === 'motorbike' ? 'motorcycle' : rawMethod);
                        await riderOnboarding_model_1.default.create({
                            user: user._id,
                            fullName: user.name || 'Courier',
                            phoneNumber: user.phoneNumber || '',
                            emailAddress: user.email || '',
                            dob: 'Not provided',
                            residentialAddress: 'Not provided',
                            emergencyContact: {
                                name: 'Not provided',
                                phone: user.phoneNumber || 'Not provided',
                                relationship: 'Not provided',
                            },
                            country: user.country || 'Nigeria',
                            countryCode: user.countryCode || (user.isNigeria ? 'NG' : 'GB'),
                            deliveryMethod,
                            vehicle: {
                                vehicleType: deliveryMethod,
                                registrationNumber: user.vehicleNumber || '',
                            },
                            documents: {
                                riderPhoto: user.profileImage,
                                selfieVerification: user.profileImage,
                            },
                            status: user.riderVerificationStatus || 'pending',
                        });
                    }
                }
            }
            // Send welcome email if user has an email address
            if (user && user.email) {
                try {
                    await email_service_1.default.sendTemplateEmail(user.email, 'WELCOME_USER', 'Welcome to GoEatOne!', { name: user.name || 'User' });
                }
                catch (err) {
                    logger_1.default.error(`Error sending welcome email to ${user.email}:`, err.message);
                }
            }
            // Return success response with token and verified user
            res.status(200).json({
                status: 'success',
                token,
                data: { user },
                message: email
                    ? 'Email verified successfully.'
                    : 'Phone number verified successfully.',
            });
        });
        this.resendOTP = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, phoneNumber } = req.body;
            const identifier = email || phoneNumber;
            if (!identifier) {
                throw new appError_1.default('Please provide an email or phone number to resend OTP', 400);
            }
            const dispatchResult = await this.initiateVerification(email, phoneNumber);
            res.status(200).json({
                status: 'success',
                message: `A fresh verification code has been sent via ${dispatchResult.channel}. (${dispatchResult.remaining} resend attempts remaining).`,
                data: {
                    channel: dispatchResult.channel,
                    remainingAttempts: dispatchResult.remaining,
                },
            });
        });
        this.login = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, phoneNumber, password, role, expectedRole, deviceId, deviceName, platform } = req.body;
            const identifier = email || phoneNumber;
            const userAgent = req.headers['user-agent'] || '';
            const rawIp = req.headers['x-forwarded-for'] || req.ip || req.socket.remoteAddress || '';
            const ipAddress = typeof rawIp === 'string' ? rawIp.split(',')[0].trim() : '';
            const deviceInfo = {
                deviceId: deviceId || req.headers['x-device-id'],
                deviceName: deviceName || req.headers['x-device-name'],
                platform: platform || req.headers['x-platform'],
                userAgent,
                ipAddress,
            };
            const targetRole = expectedRole || role || req.headers['x-expected-role'];
            const { user, token } = await auth_service_1.default.login(identifier, password, targetRole, deviceInfo);
            res.status(200).json({
                status: 'success',
                token,
                data: { user },
            });
        });
        this.googleLogin = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { token, role, deviceId, deviceName, platform } = req.body;
            if (!token)
                throw new appError_1.default('Google token is required', 400);
            const safeRole = this.sanitizeSocialRole(role);
            const rawIp = req.headers['x-forwarded-for'] || req.ip || req.socket.remoteAddress || '';
            const ipAddress = typeof rawIp === 'string' ? rawIp.split(',')[0].trim() : '';
            const deviceInfo = {
                deviceId: deviceId || req.headers['x-device-id'],
                deviceName: deviceName || req.headers['x-device-name'],
                platform: platform || req.headers['x-platform'],
                userAgent: req.headers['user-agent'] || '',
                ipAddress,
            };
            const result = await auth_service_1.default.socialLogin('google', token, safeRole, undefined, deviceInfo);
            res.status(200).json({
                status: 'success',
                token: result.token,
                data: { user: result.user },
            });
        });
        this.appleLogin = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { token, role, name, deviceId, deviceName, platform } = req.body;
            if (!token)
                throw new appError_1.default('Apple token is required', 400);
            const safeRole = this.sanitizeSocialRole(role);
            const rawIp = req.headers['x-forwarded-for'] || req.ip || req.socket.remoteAddress || '';
            const ipAddress = typeof rawIp === 'string' ? rawIp.split(',')[0].trim() : '';
            const deviceInfo = {
                deviceId: deviceId || req.headers['x-device-id'],
                deviceName: deviceName || req.headers['x-device-name'],
                platform: platform || req.headers['x-platform'],
                userAgent: req.headers['user-agent'] || '',
                ipAddress,
            };
            const result = await auth_service_1.default.socialLogin('apple', token, safeRole, name, deviceInfo);
            res.status(200).json({
                status: 'success',
                token: result.token,
                data: { user: result.user },
            });
        });
        this.logout = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const deviceId = req.body?.deviceId || req.headers['x-device-id'];
            if (req.user?._id) {
                await auth_service_1.default.releaseDeviceSession(String(req.user._id), deviceId);
            }
            res.status(200).json({
                status: 'success',
                message: 'Logged out successfully. This device is now free to sign in with another account.',
            });
        });
        this.appleAuthStart = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const role = this.sanitizeSocialRole(req.query.role);
            const clientRedirectUri = this.sanitizeAppleRedirectUri(req.query.redirect_uri, role);
            let clientId = process.env.APPLE_SERVICES_ID || 'com.emmanuelnwafor.goeat.auth';
            if (role === user_model_1.UserRole.RIDER) {
                clientId = process.env.APPLE_SERVICES_ID_RIDER || 'com.emmanuelnwafor.goeatdelivery.auth';
            }
            else if (role === user_model_1.UserRole.VENDOR) {
                clientId = process.env.APPLE_SERVICES_ID_VENDOR || 'com.emmanuelnwafor.goeatpartners.auth';
            }
            const serverCallbackUrl = `${(process.env.API_PUBLIC_URL || 'https://api.goeatone.com').replace(/\/$/, '')}/api/v1/auth/apple/callback`;
            const stateObj = { role, clientRedirectUri };
            const state = Buffer.from(JSON.stringify(stateObj)).toString('base64url');
            const appleAuthUrl = `https://appleid.apple.com/auth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(serverCallbackUrl)}&response_type=code%20id_token&scope=name%20email&response_mode=form_post&state=${encodeURIComponent(state)}`;
            res.redirect(appleAuthUrl);
        });
        this.appleCallback = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const payload = req.method === 'POST' ? req.body : req.query;
            const { id_token, user: userJson, state, error } = payload;
            let role = user_model_1.UserRole.CUSTOMER;
            let clientRedirectUri = 'go-eat://apple-auth';
            if (state) {
                try {
                    const decodedState = JSON.parse(Buffer.from(String(state), 'base64url').toString('utf8'));
                    if (decodedState.role)
                        role = this.sanitizeSocialRole(decodedState.role);
                    if (decodedState.clientRedirectUri) {
                        clientRedirectUri = this.sanitizeAppleRedirectUri(decodedState.clientRedirectUri, role);
                    }
                }
                catch (e) {
                    logger_1.default.warn('Failed to parse Apple state parameter:', e);
                }
            }
            if (error) {
                const errUrl = `${clientRedirectUri}?error=${encodeURIComponent(String(error))}`;
                return res.send(`<html><head><script>window.location.href = ${JSON.stringify(errUrl)};</script></head><body>Redirecting back to app...</body></html>`);
            }
            if (!id_token) {
                const noTokenUrl = `${clientRedirectUri}?error=${encodeURIComponent('No ID token returned by Apple')}`;
                return res.send(`<html><head><script>window.location.href = ${JSON.stringify(noTokenUrl)};</script></head><body>Redirecting back to app...</body></html>`);
            }
            let fullName = undefined;
            if (userJson) {
                try {
                    const parsedUser = typeof userJson === 'string' ? JSON.parse(userJson) : userJson;
                    if (parsedUser.name) {
                        const { firstName, lastName } = parsedUser.name;
                        fullName = `${firstName || ''} ${lastName || ''}`.trim() || undefined;
                    }
                }
                catch { }
            }
            let result;
            try {
                result = await auth_service_1.default.socialLogin('apple', id_token, role, fullName);
            }
            catch (err) {
                const rawMessage = err?.message || 'Unable to complete Apple Sign In for this account.';
                const safeMessage = String(rawMessage)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
                const errRedirect = `${clientRedirectUri}?error=${encodeURIComponent(rawMessage)}`;
                const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 403;
                return res.status(statusCode).send(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>GoEatOne — Sign In Notice</title>
    <style>
      body {
        margin: 0;
        padding: 24px;
        min-height: 100vh;
        box-sizing: border-box;
        background: #F9FAFB;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #111827;
      }
      .card {
        background: #FFFFFF;
        border: 1px solid #E5E7EB;
        border-radius: 24px;
        padding: 36px 28px;
        max-width: 420px;
        width: 100%;
        text-align: center;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.08);
      }
      .badge {
        width: 56px;
        height: 56px;
        border-radius: 16px;
        background: #FEF2F2;
        border: 1px solid #FECACA;
        color: #DC2626;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0 auto 18px auto;
        font-size: 26px;
        font-weight: 800;
      }
      h2 {
        font-size: 20px;
        font-weight: 800;
        margin: 0 0 10px 0;
        color: #0F3725;
      }
      p {
        font-size: 14px;
        line-height: 1.6;
        color: #4B5563;
        margin: 0 0 24px 0;
      }
      .btn {
        display: inline-block;
        width: 100%;
        box-sizing: border-box;
        padding: 13px 20px;
        border-radius: 9999px;
        background: #0F3725;
        color: #FFFFFF;
        text-decoration: none;
        font-size: 14px;
        font-weight: 700;
      }
      .hint {
        margin-top: 14px;
        font-size: 12px;
        color: #9CA3AF;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="badge">!</div>
      <h2>Sign-In Could Not Be Completed</h2>
      <p>${safeMessage}</p>
      <a class="btn" href="${this.escapeHtmlAttr(errRedirect)}">Return to GoEatOne App</a>
      <div class="hint">You can close this window and sign in with the matching GoEatOne app.</div>
    </div>
  </body>
</html>`);
            }
            const targetUrl = `${clientRedirectUri}?token=${encodeURIComponent(result.token)}&user=${encodeURIComponent(JSON.stringify(result.user))}`;
            const escapedTargetUrl = this.escapeHtmlAttr(targetUrl);
            const jsTargetUrl = JSON.stringify(targetUrl);
            // Return clean white HTML with instant native redirect and animated spinner
            res.send(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="refresh" content="0;url=${escapedTargetUrl}" />
    <title>Signing in to GoEatOne...</title>
    <script>
      try {
        window.location.replace(${jsTargetUrl});
      } catch (e) {
        window.location.href = ${jsTargetUrl};
      }
    </script>
    <style>
      body {
        margin: 0;
        padding: 0;
        background: #FFFFFF;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100vh;
        color: #111827;
      }
      .card {
        text-align: center;
        padding: 32px 24px;
        max-width: 360px;
        width: 100%;
      }
      .spinner {
        width: 42px;
        height: 42px;
        border: 3.5px solid #F3F4F6;
        border-top: 3.5px solid #0F7644;
        border-radius: 50%;
        animation: spin 0.75s linear infinite;
        margin: 0 auto 20px auto;
      }
      @keyframes spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      h2 {
        font-size: 19px;
        font-weight: 700;
        margin: 0 0 6px 0;
        color: #111827;
      }
      p {
        font-size: 13px;
        color: #6B7280;
        margin: 0 0 16px 0;
      }
      a {
        font-size: 12px;
        color: #0F7644;
        text-decoration: underline;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="spinner"></div>
      <h2>Signing you in...</h2>
      <p>Returning you to GoEatOne</p>
      <a href="${targetUrl}">Tap here if not redirected automatically</a>
    </div>
  </body>
</html>`);
        });
        this.getMe = (0, catchAsync_1.catchAsync)(async (req, res) => {
            let user = req.user;
            if (user && user.role === user_model_1.UserRole.RIDER) {
                try {
                    const onboarding = await riderOnboarding_model_1.default.findOne({ user: user._id }).lean();
                    if (onboarding) {
                        const photo = onboarding.profilePhotoUrl ||
                            onboarding.documents?.riderPhoto ||
                            onboarding.documents?.selfieVerification;
                        if (photo && !user.profileImage) {
                            user.profileImage = photo;
                            await user_model_1.default.findByIdAndUpdate(user._id, { profileImage: photo });
                        }
                        if (onboarding.status) {
                            user.riderVerificationStatus = onboarding.status;
                        }
                    }
                }
                catch (err) {
                    // Fallback gracefully without breaking auth
                }
            }
            res.status(200).json({
                status: 'success',
                data: { user },
            });
        });
        this.updateMe = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const allowedFields = ['name', 'phoneNumber', 'notificationsEnabled', 'profileImage', 'dateOfBirth'];
            const filteredBody = {};
            Object.keys(req.body).forEach(key => {
                if (allowedFields.includes(key)) {
                    filteredBody[key] = req.body[key];
                }
            });
            if (!filteredBody.dateOfBirth && req.body?.dob) {
                const parsedDob = new Date(req.body.dob);
                if (!Number.isNaN(parsedDob.getTime()))
                    filteredBody.dateOfBirth = parsedDob;
            }
            const currentUser = req.user;
            const updatedUser = await user_model_1.default.findByIdAndUpdate(currentUser._id, filteredBody, {
                returnDocument: 'after',
                runValidators: true,
            });
            res.status(200).json({
                status: 'success',
                data: { user: updatedUser },
            });
        });
        this.completeProfile = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { name, email } = req.body;
            const currentUser = req.user;
            if (!name || !email) {
                throw new appError_1.default('Please provide both full name and email', 400);
            }
            const lowerEmail = email.toLowerCase().trim();
            const existingUser = await user_model_1.default.findOne({ email: lowerEmail, _id: { $ne: currentUser._id } });
            if (existingUser && existingUser.isVerified) {
                throw new appError_1.default('Email is already registered by another account', 400);
            }
            const updatedUser = await user_model_1.default.findByIdAndUpdate(currentUser._id, { name: name.trim(), email: lowerEmail }, { returnDocument: 'after', runValidators: true });
            if (!updatedUser) {
                throw new appError_1.default('User profile update failed', 400);
            }
            const otp = otp_util_1.default.generateOTP();
            await otp_util_1.default.storeOTP(lowerEmail, otp);
            await email_service_1.default.sendOTP(lowerEmail, otp);
            res.status(200).json({
                status: 'success',
                message: 'Profile details saved. Verification OTP dispatched to email.',
                data: { user: updatedUser },
            });
        });
        this.changePassword = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { currentPassword, newPassword } = req.body;
            const currentUser = req.user;
            if (!currentPassword || !newPassword) {
                throw new appError_1.default('Please provide current password and new password', 400);
            }
            const user = await user_model_1.default.findById(currentUser._id).select('+password');
            if (!user || !(await user.comparePassword(currentPassword))) {
                throw new appError_1.default('Current password is incorrect', 401);
            }
            user.password = newPassword;
            user.hasChangedPassword = true;
            await user.save();
            const token = auth_service_1.default.signToken(user._id);
            res.status(200).json({
                status: 'success',
                message: 'Password updated successfully',
                token,
            });
        });
        this.forgotPassword = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, role } = req.body;
            const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
            if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                throw new appError_1.default('Please provide a valid email address', 400);
            }
            const user = await user_model_1.default.findOne({ email: cleanEmail });
            if (!user) {
                if (role === 'vendor' || role === 'partner') {
                    throw new appError_1.default('No registered GoEatOne partner account found with this email. Please check your email or contact support.', 404);
                }
                if (role === 'customer') {
                    throw new appError_1.default('No registered customer account found with this email address. Please check your email or sign up.', 404);
                }
                if (role === 'rider' || role === 'courier') {
                    throw new appError_1.default('No registered courier account found with this email address.', 404);
                }
                throw new appError_1.default('No user found with that email address', 404);
            }
            // Role check: Ensure partner password reset is strictly restricted to partner accounts
            if ((role === 'vendor' || role === 'partner') && user.role !== user_model_1.UserRole.VENDOR) {
                throw new appError_1.default('This email is not registered as a GoEatOne partner account. Please check your credentials or log in as a customer.', 403);
            }
            // Role check: Ensure courier password reset is strictly restricted to rider accounts
            if ((role === 'rider' || role === 'courier') && user.role !== user_model_1.UserRole.RIDER) {
                throw new appError_1.default('This email is not registered as a GoEatOne courier account.', 403);
            }
            // Role check: Ensure customer modal/portal password reset is strictly restricted to customer accounts
            if (role === 'customer' && user.role !== user_model_1.UserRole.CUSTOMER) {
                if (user.role === user_model_1.UserRole.VENDOR) {
                    throw new appError_1.default('This email is registered as a GoEatOne Partner account. Please use the Partner Portal to reset your password.', 403);
                }
                else if (user.role === user_model_1.UserRole.RIDER) {
                    throw new appError_1.default('This email is registered as a GoEatOne Courier account. Please use the Courier app to manage your account.', 403);
                }
                else if (user.role === user_model_1.UserRole.ADMIN) {
                    throw new appError_1.default('Administrative accounts must use the official GoEatOne Admin Portal.', 403);
                }
                else {
                    throw new appError_1.default('This account is not registered as a customer account.', 403);
                }
            }
            // Send 6-digit password reset code strictly via email
            await this.initiateVerification(cleanEmail, undefined);
            res.status(200).json({
                status: 'success',
                message: 'Password reset code sent to your email address.',
            });
        });
        this.resetPassword = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, otp, token, newPassword, password, role } = req.body;
            const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
            const resetOtp = String(otp ?? token ?? '').trim();
            const finalPassword = String(newPassword ?? password ?? '');
            if (!cleanEmail || !resetOtp || !finalPassword) {
                throw new appError_1.default('Please provide email, verification code, and new password', 400);
            }
            if (finalPassword.length < 6) {
                throw new appError_1.default('New password must be at least 6 characters long', 400);
            }
            const isValid = await otp_util_1.default.verifyOTP(cleanEmail, resetOtp);
            if (!isValid) {
                throw new appError_1.default('Invalid or expired verification code', 400);
            }
            const user = await user_model_1.default.findOne({ email: cleanEmail }).select('+password');
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            if ((role === 'vendor' || role === 'partner') && user.role !== user_model_1.UserRole.VENDOR) {
                throw new appError_1.default('This account is not registered as a GoEatOne partner account.', 403);
            }
            if ((role === 'rider' || role === 'courier') && user.role !== user_model_1.UserRole.RIDER) {
                throw new appError_1.default('This account is not registered as a GoEatOne courier account.', 403);
            }
            if (role === 'customer' && user.role !== user_model_1.UserRole.CUSTOMER) {
                if (user.role === user_model_1.UserRole.VENDOR) {
                    throw new appError_1.default('This email is registered as a GoEatOne Partner account. Please use the Partner Portal to reset your password.', 403);
                }
                else {
                    throw new appError_1.default('This account is not registered as a customer account.', 403);
                }
            }
            user.password = finalPassword;
            user.hasChangedPassword = true;
            await user.save();
            res.status(200).json({
                status: 'success',
                message: 'Password reset successful. You can now log in.',
            });
        });
        this.updateUserLocation = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { address, coordinates, country, countryCode, isNigeria, isItaly, isUk } = req.body;
            const currentUser = req.user;
            if (!address || !coordinates || !Array.isArray(coordinates) || coordinates.length < 2) {
                throw new appError_1.default('Address string and coordinates array [lng, lat] are required', 400);
            }
            const lng = Number(coordinates[0]);
            const lat = Number(coordinates[1]);
            let resolvedCountry = country;
            let resolvedCode = countryCode;
            if (!resolvedCountry) {
                const lowerAddr = address.toLowerCase();
                if (lowerAddr.includes('italy') ||
                    lowerAddr.includes('italia') ||
                    (lat >= 36.0 && lat <= 47.5 && lng >= 6.5 && lng <= 18.5)) {
                    resolvedCountry = 'Italy';
                    resolvedCode = 'IT';
                }
                else if (lowerAddr.includes('united kingdom') ||
                    lowerAddr.includes('uk') ||
                    lowerAddr.includes('england') ||
                    lowerAddr.includes('london') ||
                    (lat >= 49.5 && lat <= 61.0 && lng >= -8.5 && lng <= 2.0)) {
                    resolvedCountry = 'UK';
                    resolvedCode = 'UK';
                }
                else {
                    resolvedCountry = 'Nigeria';
                    resolvedCode = 'NG';
                }
            }
            const updatePayload = {
                location: {
                    type: 'Point',
                    coordinates: [lng, lat],
                },
                country: resolvedCountry,
                countryCode: resolvedCode || 'NG',
                isNigeria: isNigeria !== undefined ? isNigeria : resolvedCountry === 'Nigeria',
                isItaly: isItaly !== undefined ? isItaly : resolvedCountry === 'Italy',
                isUk: isUk !== undefined ? isUk : resolvedCountry === 'UK',
            };
            const updatedUser = await user_model_1.default.findByIdAndUpdate(currentUser._id, updatePayload, { returnDocument: 'after' });
            logger_1.default.info(`📍 Location persisted to DB for user ${currentUser._id}: ${address} (${lng}, ${lat}) [Country: ${resolvedCountry}]`);
            res.status(200).json({
                status: 'success',
                message: 'User location saved to database successfully',
                data: { user: updatedUser },
            });
        });
    }
    async initiateVerification(email, phoneNumber) {
        const primaryId = email || phoneNumber || '';
        if (!primaryId) {
            throw new appError_1.default('Verification identifier missing', 400);
        }
        // Check and enforce OTP request rate limit (Max 6 attempts per identifier per 30 minutes)
        const { allowed, count, remaining } = await otp_util_1.default.checkAndIncrementRequestLimit(primaryId, 6, 1800);
        if (!allowed) {
            throw new appError_1.default('You have exceeded the maximum limit of 6 OTP requests for this account. Please wait 30 minutes before requesting another code or sign up using an alternative email address.', 429);
        }
        // 1. Generate ONE single, shared 6-digit OTP code
        const otp = otp_util_1.default.generateOTP();
        const deliveredChannels = [];
        // 2. If email is provided, store in Redis and dispatch via Brevo/SMTP immediately
        if (email) {
            const cleanEmail = email.toLowerCase().trim();
            await otp_util_1.default.storeOTP(cleanEmail, otp);
            try {
                await email_service_1.default.sendOTP(cleanEmail, otp);
                deliveredChannels.push('email');
                logger_1.default.info(`📧 Verification OTP dispatched via email to ${cleanEmail}`);
            }
            catch (err) {
                logger_1.default.warn(`⚠️ Failed to send verification email to ${cleanEmail}:`, err.message);
            }
        }
        // 3. If phone is provided, store across all phone formats in Redis and dispatch via Twilio (WhatsApp & SMS)
        if (phoneNumber) {
            const formattedPhone = (0, twilioVerify_util_1.formatPhoneNumber)(phoneNumber);
            try {
                const phoneResult = await (0, twilioVerify_util_1.startWhatsAppVerification)(formattedPhone, otp);
                if (phoneResult.channel !== 'redis') {
                    deliveredChannels.push(phoneResult.channel);
                }
            }
            catch (err) {
                logger_1.default.warn(`⚠️ Phone verification note for ${formattedPhone}:`, err.message);
            }
        }
        let channelText = 'email and phone';
        if (deliveredChannels.includes('email') && (deliveredChannels.includes('whatsapp') || deliveredChannels.includes('sms'))) {
            channelText = 'email and phone';
        }
        else if (deliveredChannels.includes('email')) {
            channelText = 'email';
        }
        else if (deliveredChannels.includes('whatsapp')) {
            channelText = 'WhatsApp';
        }
        else if (deliveredChannels.includes('sms')) {
            channelText = 'SMS';
        }
        else {
            channelText = email ? 'email' : 'phone';
        }
        return { channel: channelText, remaining };
    }
    sanitizeSocialRole(rawRole) {
        const allowed = [user_model_1.UserRole.CUSTOMER, user_model_1.UserRole.VENDOR, user_model_1.UserRole.RIDER];
        const normalized = String(rawRole || user_model_1.UserRole.CUSTOMER).toLowerCase().trim();
        if (!allowed.includes(normalized)) {
            throw new appError_1.default('Invalid role for social sign-in', 403);
        }
        return normalized;
    }
    sanitizeAppleRedirectUri(rawUri, role) {
        const defaultUri = role === user_model_1.UserRole.VENDOR
            ? 'go-eat-partners://apple-auth'
            : role === user_model_1.UserRole.RIDER
                ? 'go-eat-courier://apple-auth'
                : 'go-eat://apple-auth';
        if (!rawUri || typeof rawUri !== 'string')
            return defaultUri;
        const trimmed = rawUri.trim();
        const allowedPrefixes = [
            'go-eat://',
            'go-eat-courier://',
            'go-eat-partners://',
            'https://goeatone.com/',
            'https://www.goeatone.com/',
            'http://localhost:3000/',
            'exp://',
        ];
        const isAllowed = allowedPrefixes.some((prefix) => trimmed.startsWith(prefix));
        if (!isAllowed || /[\r\n"'<>]/.test(trimmed)) {
            return defaultUri;
        }
        return trimmed;
    }
    escapeHtmlAttr(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }
    pickSignupFields(body, allowCourierFields = false) {
        const picked = {};
        const commonAllowed = [
            'name',
            'email',
            'phoneNumber',
            'password',
            'country',
            'countryCode',
            'isNigeria',
            'isUk',
            'isItaly',
            'profileImage',
            'referralCode',
            'dateOfBirth',
        ];
        for (const key of commonAllowed) {
            if (body && body[key] !== undefined)
                picked[key] = body[key];
        }
        if (!picked.dateOfBirth && body?.dob) {
            const parsedDob = new Date(body.dob);
            if (!Number.isNaN(parsedDob.getTime()))
                picked.dateOfBirth = parsedDob;
        }
        if (allowCourierFields) {
            const courierAllowed = [
                'vehicleType',
                'vehicleNumber',
                'vehicleSpecs',
                'documents',
                'dob',
                'residentialAddress',
                'emergencyContact',
            ];
            for (const key of courierAllowed) {
                if (body && body[key] !== undefined)
                    picked[key] = body[key];
            }
        }
        return picked;
    }
}
exports.default = new AuthController();
