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
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const crypto_1 = __importDefault(require("crypto"));
const user_model_1 = __importStar(require("../models/user.model"));
const activeDeviceSession_model_1 = __importDefault(require("../models/activeDeviceSession.model"));
const appError_1 = __importDefault(require("../utils/appError"));
const logger_1 = __importDefault(require("../utils/logger"));
const google_auth_library_1 = require("google-auth-library");
const apple_service_1 = require("./apple.service");
const email_service_1 = __importDefault(require("./email.service"));
const activity_service_1 = __importDefault(require("./activity.service"));
const referral_service_1 = __importDefault(require("./referral.service"));
const deviceMeta_util_1 = require("../utils/deviceMeta.util");
const googleClient = new google_auth_library_1.OAuth2Client(process.env.GOOGLE_CLIENT_ID);
class AuthService {
    constructor() {
        this.DEVICE_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
    }
    /**
     * Security rule: One Device, One Active Account.
     * Prevents signing into a different account on the same device until the active account logs out.
     */
    async enforceSingleAccountPerDevice(user, deviceInfo) {
        const rawDeviceId = deviceInfo?.deviceId?.trim();
        if (!rawDeviceId)
            return;
        const now = new Date();
        const existingSession = await activeDeviceSession_model_1.default.findOne({
            deviceId: rawDeviceId,
            expiresAt: { $gt: now },
        });
        if (existingSession && String(existingSession.user) !== String(user._id)) {
            throw new appError_1.default('Another account is currently signed in on this device. For your security, please log out of that account first before signing in with a different account.', 403);
        }
        await activeDeviceSession_model_1.default.findOneAndUpdate({ deviceId: rawDeviceId }, {
            $set: {
                user: user._id,
                userEmail: user.email,
                userRole: user.role,
                platform: deviceInfo?.platform || 'unknown',
                lastActiveAt: now,
                expiresAt: new Date(now.getTime() + this.DEVICE_SESSION_TTL_MS),
            },
        }, { upsert: true, new: true });
    }
    /**
     * Releases the device lock when a user explicitly logs out.
     */
    async releaseDeviceSession(userId, deviceId) {
        const cleanDeviceId = deviceId?.trim();
        if (cleanDeviceId) {
            await activeDeviceSession_model_1.default.deleteOne({
                deviceId: cleanDeviceId,
                user: userId,
            });
        }
        else {
            await activeDeviceSession_model_1.default.deleteMany({ user: userId });
        }
    }
    signToken(id) {
        const options = {
            expiresIn: process.env.JWT_EXPIRES_IN || '365d',
        };
        return jsonwebtoken_1.default.sign({ id }, process.env.JWT_SECRET, options);
    }
    /**
     * Sanitizes input and validates uniqueness against existing VERIFIED users in MongoDB.
     * Does NOT save the user to MongoDB yet.
     */
    async validateUniqueness(userData) {
        const cleanData = { ...userData };
        if (cleanData.email === '' || cleanData.email === null || cleanData.email === undefined) {
            delete cleanData.email;
        }
        else {
            cleanData.email = cleanData.email.toLowerCase().trim();
        }
        if (cleanData.phoneNumber === '' || cleanData.phoneNumber === null || cleanData.phoneNumber === undefined) {
            delete cleanData.phoneNumber;
        }
        else {
            cleanData.phoneNumber = cleanData.phoneNumber.trim();
        }
        if (cleanData.phoneNumber) {
            const existingUser = await user_model_1.default.findOne({ phoneNumber: cleanData.phoneNumber });
            if (existingUser) {
                if (existingUser.isVerified) {
                    throw new appError_1.default('Phone number already in use', 400);
                }
                else {
                    // Remove old unverified record to allow fresh re-signup
                    await user_model_1.default.deleteOne({ _id: existingUser._id });
                }
            }
        }
        if (cleanData.email) {
            const existingUser = await user_model_1.default.findOne({ email: cleanData.email });
            if (existingUser) {
                if (existingUser.isVerified) {
                    throw new appError_1.default('Email already in use', 400);
                }
                else {
                    // Remove old unverified record to allow fresh re-signup
                    await user_model_1.default.deleteOne({ _id: existingUser._id });
                }
            }
        }
        return cleanData;
    }
    /**
     * Creates or activates a verified user in MongoDB AFTER OTP verification succeeds.
     */
    async createVerifiedUser(userData) {
        const cleanData = await this.validateUniqueness(userData);
        cleanData.isVerified = true;
        const user = await user_model_1.default.create(cleanData);
        if (user.referredBy || user.referralMarketer) {
            try {
                await referral_service_1.default.createReferralRecord(user);
            }
            catch (err) {
                logger_1.default.error(`Failed to record referral:`, err);
            }
        }
        const token = this.signToken(user._id);
        user.password = undefined;
        logger_1.default.info(`👤 New verified user created in DB: ${user.phoneNumber || user.email} as ${user.role}`);
        return { user, token };
    }
    async register(userData) {
        return this.createVerifiedUser(userData);
    }
    async login(identifier, password, expectedRole, deviceInfo) {
        if (!identifier || !password) {
            throw new appError_1.default('Please provide email/phone and password', 400);
        }
        const cleanIdentifier = identifier.toLowerCase().trim();
        const user = await user_model_1.default.findOne({
            $or: [
                { email: cleanIdentifier },
                { phoneNumber: identifier }
            ]
        }).select('+password');
        if (!user) {
            throw new appError_1.default('Incorrect email/phone or password', 401);
        }
        // 🛡️ Account Lockout Check
        if (user.lockUntil && user.lockUntil > new Date()) {
            const remainingMinutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / (60 * 1000));
            throw new appError_1.default(`Account is temporarily locked due to multiple failed login attempts. Please try again in ${remainingMinutes} minute(s).`, 429);
        }
        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
            if (user.failedLoginAttempts >= 5) {
                user.lockUntil = new Date(Date.now() + 15 * 60 * 1000); // 15-minute freeze
                user.failedLoginAttempts = 0;
                await user.save({ validateBeforeSave: false });
                throw new appError_1.default('Account has been temporarily locked due to multiple failed login attempts. Please try again in 15 minutes.', 429);
            }
            await user.save({ validateBeforeSave: false });
            throw new appError_1.default('Incorrect email/phone or password', 401);
        }
        // Reset failed attempts upon successful password verification
        if (user.failedLoginAttempts || user.lockUntil) {
            user.failedLoginAttempts = 0;
            user.lockUntil = null;
        }
        // 🔒 Role Enforcement: Prevent cross-role account access (e.g. Vendor logging into Customer app)
        if (expectedRole) {
            const normalizedExpected = expectedRole.toLowerCase();
            const userRole = user.role.toLowerCase();
            let isAllowed = false;
            if (normalizedExpected === user_model_1.UserRole.CUSTOMER) {
                isAllowed = (userRole === user_model_1.UserRole.CUSTOMER);
            }
            else if (normalizedExpected === user_model_1.UserRole.VENDOR) {
                isAllowed = (userRole === user_model_1.UserRole.VENDOR || userRole === user_model_1.UserRole.STAFF || userRole === user_model_1.UserRole.ADMIN);
            }
            else if (normalizedExpected === user_model_1.UserRole.RIDER) {
                isAllowed = (userRole === user_model_1.UserRole.RIDER);
            }
            else if (normalizedExpected === user_model_1.UserRole.ADMIN) {
                isAllowed = (userRole === user_model_1.UserRole.ADMIN);
            }
            else {
                isAllowed = (userRole === normalizedExpected);
            }
            if (!isAllowed) {
                const portalName = userRole === user_model_1.UserRole.VENDOR
                    ? 'GoEatOne Partner / Vendor'
                    : userRole === user_model_1.UserRole.RIDER
                        ? 'GoEatOne Delivery'
                        : userRole === user_model_1.UserRole.ADMIN
                            ? 'GoEatOne Admin'
                            : 'GoEatOne Customer';
                throw new appError_1.default(`Access denied. This account is registered as a ${userRole}. Please log in using the ${portalName} application.`, 403);
            }
        }
        // 🛡️ One Device, One Account Security Check
        await this.enforceSingleAccountPerDevice(user, deviceInfo);
        // 🛡️ Device Login Tracking & Security Alert (skip on initial signup / first login / same device)
        const now = new Date();
        const cleanDevice = deviceInfo || {};
        const parsedDevice = (0, deviceMeta_util_1.parseFriendlyDeviceName)(cleanDevice);
        const shouldSendNewDeviceAlert = Boolean(user.lastLoginAt && user.email && activity_service_1.default.isNewDevice(user, cleanDevice));
        if (shouldSendNewDeviceAlert && user.email) {
            const userEmail = user.email;
            const userName = user.name || 'User';
            const friendlyName = parsedDevice.friendlyDeviceName;
            const ipDisplay = (cleanDevice.ipAddress || '').replace(/^::ffff:/i, '') || 'Undisclosed';
            // Resolve approximate GeoIP location asynchronously so login stays fast
            (0, deviceMeta_util_1.resolveLocationFromIp)(cleanDevice.ipAddress)
                .then((resolvedLocation) => email_service_1.default.sendNewDeviceLoginAlert(userEmail, {
                name: userName,
                email: userEmail,
                deviceName: friendlyName,
                ipAddress: ipDisplay,
                location: resolvedLocation,
                timestamp: now.toUTCString(),
            }))
                .catch((err) => logger_1.default.error(`Failed to dispatch new device login email to ${userEmail}:`, err?.message || err));
        }
        // Record login metadata and real-time activity
        user.lastLoginAt = now;
        user.lastActiveAt = now;
        user.lastLoginDevice = {
            deviceId: cleanDevice.deviceId,
            deviceName: parsedDevice.friendlyDeviceName,
            platform: cleanDevice.platform,
            userAgent: cleanDevice.userAgent,
            ipAddress: cleanDevice.ipAddress,
            loggedInAt: now,
        };
        const known = user.knownDevices || [];
        const existingIndex = known.findIndex((d) => {
            if (cleanDevice.deviceId && d.deviceId)
                return d.deviceId === cleanDevice.deviceId;
            if (cleanDevice.userAgent && d.userAgent)
                return d.userAgent === cleanDevice.userAgent;
            const dMeta = (0, deviceMeta_util_1.parseFriendlyDeviceName)({
                deviceName: d.deviceName,
                platform: d.platform,
                userAgent: d.userAgent,
            });
            return dMeta.deviceFingerprint === parsedDevice.deviceFingerprint;
        });
        if (existingIndex >= 0) {
            known[existingIndex].lastSeenAt = now;
            known[existingIndex].deviceName = parsedDevice.friendlyDeviceName;
            if (cleanDevice.deviceId)
                known[existingIndex].deviceId = cleanDevice.deviceId;
            if (cleanDevice.userAgent)
                known[existingIndex].userAgent = cleanDevice.userAgent;
            if (cleanDevice.ipAddress)
                known[existingIndex].ipAddress = cleanDevice.ipAddress;
        }
        else {
            known.push({
                deviceId: cleanDevice.deviceId,
                deviceName: parsedDevice.friendlyDeviceName,
                platform: cleanDevice.platform,
                userAgent: cleanDevice.userAgent,
                ipAddress: cleanDevice.ipAddress,
                firstSeenAt: now,
                lastSeenAt: now,
            });
        }
        user.knownDevices = known;
        await user.save({ validateBeforeSave: false });
        const token = this.signToken(user._id);
        user.password = undefined;
        logger_1.default.info(`👤 User logged in: ${user.phoneNumber || user.email} [${user.role}] from ${parsedDevice.friendlyDeviceName}`);
        return { user, token };
    }
    async socialLogin(type, token, role = user_model_1.UserRole.CUSTOMER, providedName, deviceInfo) {
        const allowedSocialRoles = [user_model_1.UserRole.CUSTOMER, user_model_1.UserRole.VENDOR, user_model_1.UserRole.RIDER];
        const safeRole = allowedSocialRoles.includes(role) ? role : user_model_1.UserRole.CUSTOMER;
        if (role && !allowedSocialRoles.includes(role)) {
            throw new appError_1.default('Social login is not permitted for privileged administrative roles', 403);
        }
        let email;
        let socialId;
        let name;
        let picture = undefined;
        if (type === 'google') {
            let payload = null;
            const validAudiences = [
                process.env.GOOGLE_CLIENT_ID,
                process.env.GOOGLE_IOS_CLIENT_ID,
                '195791016618-46mo0kle1vi8pt34d8adc8n3s6n1poql.apps.googleusercontent.com',
                '195791016618-jf7m1lp87m040tgcvl4da92qtn71ehgq.apps.googleusercontent.com',
                '11578371068-gsti8o4ben9b531qllg4peqrjg9adtfa.apps.googleusercontent.com',
            ].filter(Boolean);
            try {
                const ticket = await googleClient.verifyIdToken({
                    idToken: token,
                    audience: validAudiences,
                });
                payload = ticket.getPayload();
            }
            catch (tokenErr) {
                logger_1.default.warn('Google verifyIdToken SDK check failed, trying tokeninfo endpoint with audience verification:', tokenErr?.message);
                try {
                    const tokenInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
                    if (tokenInfoRes.ok) {
                        const info = await tokenInfoRes.json();
                        const aud = info?.aud || info?.azp;
                        if (aud && validAudiences.includes(aud)) {
                            payload = info;
                        }
                        else {
                            logger_1.default.warn(`Rejected Google tokeninfo with untrusted audience: ${aud}`);
                        }
                    }
                    else {
                        // Verify OAuth access_token audience before accepting userinfo
                        const accessInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
                        if (accessInfoRes.ok) {
                            const accessInfo = await accessInfoRes.json();
                            const aud = accessInfo?.aud || accessInfo?.azp;
                            if (aud && validAudiences.includes(aud)) {
                                const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                                    headers: { Authorization: `Bearer ${token}` },
                                });
                                if (userInfoRes.ok) {
                                    payload = await userInfoRes.json();
                                }
                            }
                            else {
                                logger_1.default.warn(`Rejected Google access_token with untrusted audience: ${aud}`);
                            }
                        }
                    }
                }
                catch (fetchErr) {
                    logger_1.default.error('Google token verification fetch error:', fetchErr);
                }
            }
            if (payload && (payload.email || payload.sub)) {
                email = (payload.email || '').toLowerCase().trim();
                socialId = payload.sub || payload.id;
                name = payload.name || providedName || (email ? email.split('@')[0] : 'Google User');
                picture = payload.picture || payload.avatar_url || payload.photoUrl;
            }
            else {
                throw new appError_1.default('Invalid or expired Google authentication token', 400);
            }
        }
        else {
            const applePayload = await apple_service_1.appleService.verifyIdToken(token);
            email = (applePayload.email || '').toLowerCase().trim();
            socialId = applePayload.sub;
            name = providedName?.trim() || (email ? email.split('@')[0] : 'Apple User');
        }
        // Try finding by socialId (googleId or appleId) first, or by email
        const searchConditions = [];
        if (type === 'google' && socialId)
            searchConditions.push({ googleId: socialId });
        if (type === 'apple' && socialId)
            searchConditions.push({ appleId: socialId });
        if (email)
            searchConditions.push({ email });
        let user = searchConditions.length > 0 ? await user_model_1.default.findOne({ $or: searchConditions }) : null;
        if (user) {
            // 🔒 Role Enforcement on Social Login
            if (safeRole && user.role !== safeRole) {
                const portalName = user.role === user_model_1.UserRole.VENDOR
                    ? 'GoEatOne Partner'
                    : user.role === user_model_1.UserRole.RIDER
                        ? 'GoEatOne Courier'
                        : user.role === user_model_1.UserRole.ADMIN
                            ? 'GoEatOne Admin'
                            : 'GoEatOne Customer';
                throw new appError_1.default(`Access denied. This account is registered as a ${user.role}. Please log in using the ${portalName} application.`, 403);
            }
            if (type === 'google' && !user.googleId)
                user.googleId = socialId;
            if (type === 'apple' && !user.appleId)
                user.appleId = socialId;
            if (picture && (!user.profileImage || user.profileImage === 'default-profile.png')) {
                user.profileImage = picture;
            }
            const now = new Date();
            const cleanDevice = deviceInfo || {};
            const parsedDevice = (0, deviceMeta_util_1.parseFriendlyDeviceName)(cleanDevice);
            if (user.lastLoginAt && user.email && activity_service_1.default.isNewDevice(user, cleanDevice)) {
                const userEmail = user.email;
                const userName = user.name || 'User';
                const ipDisplay = (cleanDevice.ipAddress || '').replace(/^::ffff:/i, '') || 'Undisclosed';
                (0, deviceMeta_util_1.resolveLocationFromIp)(cleanDevice.ipAddress)
                    .then((resolvedLocation) => email_service_1.default.sendNewDeviceLoginAlert(userEmail, {
                    name: userName,
                    email: userEmail,
                    deviceName: parsedDevice.friendlyDeviceName,
                    ipAddress: ipDisplay,
                    location: resolvedLocation,
                    timestamp: now.toUTCString(),
                }))
                    .catch(() => undefined);
            }
            user.lastLoginAt = now;
            user.lastActiveAt = now;
            if (cleanDevice.deviceId || cleanDevice.userAgent) {
                user.lastLoginDevice = {
                    deviceId: cleanDevice.deviceId,
                    deviceName: parsedDevice.friendlyDeviceName,
                    platform: cleanDevice.platform,
                    userAgent: cleanDevice.userAgent,
                    ipAddress: cleanDevice.ipAddress,
                    loggedInAt: now,
                };
                const known = user.knownDevices || [];
                const idx = known.findIndex((d) => (cleanDevice.deviceId && d.deviceId === cleanDevice.deviceId) ||
                    (cleanDevice.userAgent && d.userAgent === cleanDevice.userAgent));
                if (idx >= 0) {
                    known[idx].lastSeenAt = now;
                    known[idx].deviceName = parsedDevice.friendlyDeviceName;
                }
                else {
                    known.push({
                        deviceId: cleanDevice.deviceId,
                        deviceName: parsedDevice.friendlyDeviceName,
                        platform: cleanDevice.platform,
                        userAgent: cleanDevice.userAgent,
                        ipAddress: cleanDevice.ipAddress,
                        firstSeenAt: now,
                        lastSeenAt: now,
                    });
                }
                user.knownDevices = known;
            }
            await user.save();
        }
        else {
            if (!email && type === 'apple') {
                email = `${socialId}@privaterelay.appleid.com`;
            }
            // Generate a secure random password for social accounts
            const randomPassword = crypto_1.default.randomBytes(24).toString('hex') + 'A1!';
            const now = new Date();
            const cleanDevice = deviceInfo || {};
            const parsedDevice = (0, deviceMeta_util_1.parseFriendlyDeviceName)(cleanDevice);
            const initialDevice = cleanDevice.deviceId || cleanDevice.userAgent
                ? {
                    deviceId: cleanDevice.deviceId,
                    deviceName: parsedDevice.friendlyDeviceName,
                    platform: cleanDevice.platform,
                    userAgent: cleanDevice.userAgent,
                    ipAddress: cleanDevice.ipAddress,
                    loggedInAt: now,
                }
                : undefined;
            user = await user_model_1.default.create({
                email,
                name,
                role: safeRole,
                status: safeRole === user_model_1.UserRole.CUSTOMER ? user_model_1.UserStatus.ACTIVE : user_model_1.UserStatus.PENDING,
                password: randomPassword,
                googleId: type === 'google' ? socialId : undefined,
                appleId: type === 'apple' ? socialId : undefined,
                profileImage: picture || 'default-profile.png',
                isVerified: true,
                lastLoginAt: now,
                lastActiveAt: now,
                ...(initialDevice
                    ? {
                        lastLoginDevice: initialDevice,
                        knownDevices: [
                            {
                                deviceId: cleanDevice.deviceId,
                                deviceName: parsedDevice.friendlyDeviceName,
                                platform: cleanDevice.platform,
                                userAgent: cleanDevice.userAgent,
                                ipAddress: cleanDevice.ipAddress,
                                firstSeenAt: now,
                                lastSeenAt: now,
                            },
                        ],
                    }
                    : {}),
            });
        }
        // 🛡️ One Device, One Account Security Check
        await this.enforceSingleAccountPerDevice(user, deviceInfo);
        const jwtToken = this.signToken(user._id);
        return { user, token: jwtToken };
    }
}
exports.default = new AuthService();
