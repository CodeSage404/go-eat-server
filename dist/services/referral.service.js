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
const fieldMarketer_model_1 = __importDefault(require("../models/fieldMarketer.model"));
const referral_model_1 = __importDefault(require("../models/referral.model"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const promo_model_1 = __importDefault(require("../models/promo.model"));
const appError_1 = __importDefault(require("../utils/appError"));
const logger_1 = __importDefault(require("../utils/logger"));
class ReferralService {
    normalizeCode(code) {
        return String(code || '').trim().toUpperCase();
    }
    /**
     * Resolve a referral code against active field marketers and existing user codes.
     * Deactivated field marketer codes cannot be used for new registrations.
     */
    async resolveCode(rawCode) {
        const code = this.normalizeCode(rawCode);
        if (!code) {
            return { valid: false, code, message: 'Enter a referral code.' };
        }
        const marketer = await fieldMarketer_model_1.default.findOne({ code });
        if (marketer) {
            if (!marketer.isActive) {
                return { valid: false, code, message: 'This referral code is not active.' };
            }
            return {
                valid: true,
                code,
                displayName: marketer.displayName || marketer.name,
                marketer,
            };
        }
        const referrerUser = await user_model_1.default.findOne({ referralCode: code }).select('name email phoneNumber referralCode role');
        if (referrerUser) {
            return {
                valid: true,
                code,
                displayName: referrerUser.name || 'GoEatOne referrer',
                referrerUser,
            };
        }
        return { valid: false, code, message: 'Referral code not found. Please check the code and try again.' };
    }
    /**
     * Validate a referral code for a signup and check for self-referral.
     */
    async validateForSignup(rawCode, details = {}) {
        const resolved = await this.resolveCode(rawCode);
        if (!resolved.valid)
            return resolved;
        const email = String(details.email || '').trim().toLowerCase();
        const phone = this.normalizePhone(details.phoneNumber);
        if (resolved.referrerUser) {
            if ((email && resolved.referrerUser.email && resolved.referrerUser.email.toLowerCase() === email) ||
                (phone && this.normalizePhone(resolved.referrerUser.phoneNumber) === phone)) {
                return { valid: false, code: resolved.code, message: 'You cannot use your own referral code.' };
            }
        }
        if (resolved.marketer) {
            const marketerEmail = String(resolved.marketer.email || '').trim().toLowerCase();
            const marketerPhone = this.normalizePhone(resolved.marketer.phone);
            if ((email && marketerEmail && marketerEmail === email) || (phone && marketerPhone && marketerPhone === phone)) {
                return { valid: false, code: resolved.code, message: 'You cannot use your own referral code.' };
            }
            if (resolved.marketer.linkedUser) {
                const linked = await user_model_1.default.findById(resolved.marketer.linkedUser).select('email phoneNumber');
                if (linked && ((email && linked.email?.toLowerCase() === email) || (phone && this.normalizePhone(linked.phoneNumber) === phone))) {
                    return { valid: false, code: resolved.code, message: 'You cannot use your own referral code.' };
                }
            }
        }
        return resolved;
    }
    normalizePhone(phone) {
        if (!phone)
            return '';
        return String(phone).replace(/\D/g, '').slice(-10);
    }
    /**
     * Build the referral attribution patch for a signup payload.
     * Throws when the code is invalid, inactive, or a self-referral.
     */
    async buildSignupAttribution(rawCode, details) {
        if (!rawCode || !String(rawCode).trim())
            return {};
        const resolved = await this.validateForSignup(rawCode, details);
        if (!resolved.valid) {
            throw new appError_1.default(resolved.message || 'Invalid referral code', 400);
        }
        return {
            referredBy: resolved.referrerUser?._id,
            referralMarketer: resolved.marketer?._id,
            referralCodeUsed: resolved.code,
        };
    }
    accountTypeForUser(user) {
        const role = String(user.role || 'customer').toLowerCase();
        if (role === 'vendor')
            return 'vendor';
        if (role === 'rider')
            return 'rider';
        return 'customer';
    }
    /**
     * Create the single referral record for a newly verified account.
     * A unique index on registrant prevents duplicate referral payments.
     */
    async createReferralRecord(user) {
        try {
            const existing = await referral_model_1.default.findOne({ registrant: user._id });
            if (existing)
                return existing;
            let fieldMarketer = null;
            let referrerUser = null;
            let codeUsed = user.referralCodeUsed || '';
            let marketerName = '';
            if (user.referralMarketer) {
                fieldMarketer = await fieldMarketer_model_1.default.findById(user.referralMarketer);
            }
            if (user.referredBy) {
                referrerUser = await user_model_1.default.findById(user.referredBy).select('name referralCode email phoneNumber');
            }
            if (!fieldMarketer && !referrerUser)
                return null;
            if (!codeUsed)
                codeUsed = fieldMarketer?.code || referrerUser?.referralCode || '';
            marketerName = fieldMarketer ? fieldMarketer.displayName || fieldMarketer.name : referrerUser?.name || 'Referrer';
            const accountType = this.accountTypeForUser(user);
            const setting = await setting_model_1.default.findOne();
            const countryCode = user.countryCode || 'NG';
            const rates = setting?.referralPaymentRates || [];
            const rate = rates.find((r) => r.isActive !== false &&
                r.accountType === accountType &&
                String(r.currency || '').toUpperCase() === this.currencyForCountry(countryCode)) || rates.find((r) => r.isActive !== false && r.accountType === accountType);
            const trigger = rate?.trigger || 'verification';
            const paymentAmount = Number(rate?.amount) || 0;
            const currency = rate?.currency || this.currencyForCountry(countryCode);
            const isQualifiedNow = trigger === 'registration' || trigger === 'verification';
            const isActive = user.status === user_model_1.UserStatus.ACTIVE;
            const record = await referral_model_1.default.create({
                registrant: user._id,
                registrantName: user.name || user.email || user.phoneNumber || 'New user',
                registrantEmail: user.email,
                registrantPhone: user.phoneNumber,
                accountType,
                codeUsed,
                fieldMarketer: fieldMarketer?._id || null,
                referrerUser: referrerUser?._id || null,
                marketerName,
                registrationDate: user.createdAt || new Date(),
                verificationStatus: user.isVerified ? 'verified' : 'pending',
                activationStatus: isActive ? 'active' : 'pending',
                trigger,
                paymentAmount,
                currency,
                paymentStatus: isQualifiedNow ? 'eligible' : 'pending_verification',
                paymentHistory: [
                    {
                        action: 'created',
                        note: `Referral recorded (${accountType}) using code ${codeUsed}. Trigger: ${trigger}.`,
                        at: new Date(),
                    },
                ],
            });
            if (referrerUser) {
                await user_model_1.default.findByIdAndUpdate(referrerUser._id, { $inc: { referralCount: 1 } }).catch(() => undefined);
                // Issue admin-configured single-use discount promo code(s) for user-to-user referrals
                const discountCfg = setting?.userReferralDiscount;
                if (!discountCfg || discountCfg.enabled !== false) {
                    const issuedNotes = [];
                    if (!discountCfg || discountCfg.rewardReferrer !== false) {
                        const refCode = await this.issueUserReferralPromo(referrerUser.name || 'Referrer', discountCfg);
                        if (refCode)
                            issuedNotes.push(`Referrer promo: ${refCode}`);
                    }
                    if (!discountCfg || discountCfg.rewardReferee !== false) {
                        const newUserCode = await this.issueUserReferralPromo(user.name || 'New user', discountCfg);
                        if (newUserCode)
                            issuedNotes.push(`Referee promo: ${newUserCode}`);
                    }
                    if (issuedNotes.length > 0) {
                        record.paymentHistory.push({
                            action: 'promo_issued',
                            note: `Issued user referral discount code(s): ${issuedNotes.join(' | ')}`,
                            at: new Date(),
                        });
                        await record.save();
                    }
                }
            }
            else if (fieldMarketer) {
                await fieldMarketer_model_1.default.findByIdAndUpdate(fieldMarketer._id, { $inc: { referralCount: 1 } }).catch(() => undefined);
            }
            logger_1.default.info(`🎁 Referral record created for ${user._id} via ${codeUsed} (${fieldMarketer ? 'field marketer' : 'user'})`);
            return record;
        }
        catch (err) {
            if (err?.code === 11000)
                return referral_model_1.default.findOne({ registrant: user._id });
            logger_1.default.error('Failed to create referral record:', err);
            return null;
        }
    }
    /**
     * Advance a referral when the account is verified, activated, or completes its first transaction.
     */
    async qualifyReferral(userId, trigger, opts = {}) {
        try {
            const record = await referral_model_1.default.findOne({ registrant: userId });
            if (!record)
                return null;
            let changed = false;
            if (trigger === 'verification' && record.verificationStatus !== 'verified') {
                record.verificationStatus = 'verified';
                changed = true;
            }
            if (trigger === 'activation') {
                if (record.activationStatus !== 'active') {
                    record.activationStatus = 'active';
                    changed = true;
                }
            }
            if (record.firstTransactionCompletedAt === undefined && trigger === 'first_transaction') {
                changed = true;
            }
            if (record.trigger === trigger && record.paymentStatus === 'pending_verification') {
                record.paymentStatus = 'eligible';
                changed = true;
            }
            if (changed) {
                record.paymentHistory.push({
                    action: `qualified:${trigger}`,
                    note: opts.reason || `Qualified by ${trigger.replace('_', ' ')}`,
                    at: new Date(),
                });
                await record.save();
            }
            return record;
        }
        catch (err) {
            logger_1.default.error('Failed to qualify referral:', err);
            return null;
        }
    }
    currencyForCountry(countryCode) {
        const cc = String(countryCode || '').toUpperCase();
        if (cc === 'GB' || cc === 'UK')
            return 'GBP';
        if (cc === 'IT')
            return 'EUR';
        return 'NGN';
    }
    /**
     * Field marketer portal data, matched by linked user or email. No sensitive customer data.
     */
    async getPortalData(user) {
        const marketer = (await fieldMarketer_model_1.default.findOne({ linkedUser: user._id })) ||
            (user.email ? await fieldMarketer_model_1.default.findOne({ email: String(user.email).toLowerCase() }) : null);
        if (!marketer) {
            throw new appError_1.default('No field marketer profile is linked to this account.', 404);
        }
        const referrals = await referral_model_1.default.find({ fieldMarketer: marketer._id }).sort({ createdAt: -1 }).lean();
        const safeReferrals = referrals.map((r) => ({
            _id: r._id,
            registrantFirstName: String(r.registrantName || '').split(' ')[0] || 'Registrant',
            accountType: r.accountType,
            registrationDate: r.registrationDate,
            verificationStatus: r.verificationStatus,
            activationStatus: r.activationStatus,
            paymentAmount: r.paymentAmount,
            currency: r.currency,
            paymentStatus: r.paymentStatus,
        }));
        const totals = {
            totalReferrals: referrals.length,
            verified: referrals.filter((r) => r.verificationStatus === 'verified').length,
            eligible: referrals.filter((r) => r.paymentStatus === 'eligible').length,
            approved: referrals.filter((r) => r.paymentStatus === 'approved').length,
            paid: referrals.filter((r) => r.paymentStatus === 'paid').length,
            totalEarned: referrals
                .filter((r) => r.paymentStatus === 'paid')
                .reduce((sum, r) => sum + (Number(r.paymentAmount) || 0), 0),
            pendingEarnings: referrals
                .filter((r) => ['eligible', 'approved'].includes(r.paymentStatus))
                .reduce((sum, r) => sum + (Number(r.paymentAmount) || 0), 0),
            currency: marketer.currency,
        };
        return {
            marketer: {
                _id: marketer._id,
                name: marketer.name,
                displayName: marketer.displayName,
                code: marketer.code,
                country: marketer.country,
                currency: marketer.currency,
                isActive: marketer.isActive,
            },
            referralLink: `https://goeatone.com/signup?ref=${marketer.code}`,
            referrals: safeReferrals,
            totals,
        };
    }
    /**
     * Issue a single-use Promo discount code for a qualified user-to-user referral.
     */
    async issueUserReferralPromo(recipientName, cfg = {}) {
        try {
            const discountPercentage = Math.max(1, Math.min(100, Number(cfg?.discountPercentage) || 10));
            const maxDiscountAmount = Math.max(0, Number(cfg?.maxDiscountAmount ?? 2000));
            const minOrderAmount = Math.max(0, Number(cfg?.minOrderAmount ?? 0));
            const expiryDays = Math.max(1, Number(cfg?.expiryDays) || 30);
            const expiryDate = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
            for (let attempt = 0; attempt < 3; attempt++) {
                const code = `REF-${crypto_1.default.randomBytes(3).toString('hex').toUpperCase()}`;
                try {
                    await promo_model_1.default.create({
                        code,
                        discountPercentage,
                        ...(maxDiscountAmount > 0 ? { maxDiscountAmount } : {}),
                        minOrderAmount,
                        expiryDate,
                        isActive: true,
                        usageLimit: 1,
                        usedCount: 0,
                    });
                    logger_1.default.info(`🎟️ Issued referral discount promo ${code} (${discountPercentage}% off) for ${recipientName}`);
                    return code;
                }
                catch (err) {
                    if (err?.code !== 11000)
                        throw err;
                }
            }
            return null;
        }
        catch (err) {
            logger_1.default.error('Failed to issue user referral promo:', err);
            return null;
        }
    }
    /**
     * Get an authenticated customer's personal referral code, share link, referral history,
     * and admin-configured discount policy.
     */
    async getMyReferralSummary(userId) {
        const user = await user_model_1.default.findById(userId).select('name email referralCode referralCount referralEarnings');
        if (!user) {
            throw new appError_1.default('User account not found', 404);
        }
        if (!user.referralCode) {
            await user.save();
        }
        const [setting, referrals] = await Promise.all([
            setting_model_1.default.findOne().select('userReferralDiscount').lean(),
            referral_model_1.default.find({ referrerUser: user._id })
                .select('registrantName accountType registrationDate verificationStatus activationStatus paymentHistory createdAt')
                .sort({ createdAt: -1 })
                .lean(),
        ]);
        return {
            referralCode: user.referralCode,
            referralLink: `https://goeatone.com/?ref=${encodeURIComponent(user.referralCode)}`,
            referralCount: user.referralCount || referrals.length,
            referralEarnings: user.referralEarnings || 0,
            discountPolicy: setting?.userReferralDiscount || {
                enabled: true,
                discountPercentage: 10,
                maxDiscountAmount: 2000,
                minOrderAmount: 0,
                expiryDays: 30,
                rewardReferrer: true,
                rewardReferee: true,
            },
            referrals: referrals.map((r) => ({
                _id: r._id,
                registrantName: String(r.registrantName || 'Friend').split(' ')[0],
                accountType: r.accountType,
                registrationDate: r.registrationDate || r.createdAt,
                verificationStatus: r.verificationStatus,
                activationStatus: r.activationStatus,
                issuedPromos: Array.isArray(r.paymentHistory)
                    ? r.paymentHistory
                        .filter((h) => h.action === 'promo_issued')
                        .map((h) => h.note)
                    : [],
            })),
        };
    }
}
exports.default = new ReferralService();
