"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = __importDefault(require("crypto"));
const user_model_1 = __importDefault(require("../models/user.model"));
const fieldMarketer_model_1 = __importDefault(require("../models/fieldMarketer.model"));
const referral_model_1 = __importDefault(require("../models/referral.model"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const referral_service_1 = __importDefault(require("../services/referral.service"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
function csvEscape(value) {
    if (value === undefined || value === null)
        return '';
    const str = String(value);
    if (/[",\n]/.test(str))
        return `"${str.replace(/"/g, '""')}"`;
    return str;
}
class ReferralController {
    constructor() {
        /**
         * Public: validate a referral code before signup completes.
         * GET /api/v1/referrals/validate/:code?email=&phone=
         */
        this.validateCode = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const rawCode = String(req.params.code || req.query.code || '');
            const email = req.query.email || '';
            const phoneNumber = req.query.phone || '';
            const result = await referral_service_1.default.validateForSignup(rawCode, { email, phoneNumber });
            res.status(200).json({
                status: 'success',
                data: {
                    valid: result.valid,
                    code: result.code,
                    displayName: result.displayName || null,
                    message: result.message || (result.valid ? 'Referral code is valid.' : 'Invalid referral code.'),
                },
            });
        });
        /**
         * Field marketer portal: own code, link, referrals, earnings and payments.
         */
        this.getPortal = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const data = await referral_service_1.default.getPortalData(req.user);
            res.status(200).json({ status: 'success', data });
        });
        /**
         * Authenticated user referral summary: personal referral code, share link, referrals, and discount policy.
         */
        this.getMyReferral = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const data = await referral_service_1.default.getMyReferralSummary(req.user._id);
            res.status(200).json({ status: 'success', data });
        });
        // ------------------------- Admin: Field marketers -------------------------
        this.listMarketers = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const marketers = await fieldMarketer_model_1.default.find().sort({ createdAt: -1 }).lean();
            res.status(200).json({ status: 'success', data: { marketers } });
        });
        this.createMarketer = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { name, displayName, email, phone, code, country, countryCode, currency, linkedUser, notes } = req.body || {};
            if (!name)
                throw new appError_1.default('Marketer name is required', 400);
            const generated = `FM-${crypto_1.default.randomBytes(3).toString('hex').toUpperCase()}`;
            const finalCode = String(code || generated).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
            if (!finalCode)
                throw new appError_1.default('A valid referral code is required', 400);
            const existingCode = await fieldMarketer_model_1.default.findOne({ code: finalCode });
            if (existingCode)
                throw new appError_1.default('This referral code is already in use', 400);
            const cc = String(countryCode || (String(country || '').toLowerCase().includes('united kingdom') ? 'GB' : 'NG')).toUpperCase();
            const cur = currency || (cc === 'GB' ? 'GBP' : cc === 'IT' ? 'EUR' : 'NGN');
            let resolvedLinkedUser = linkedUser || null;
            if (!resolvedLinkedUser && email) {
                const userByEmail = await user_model_1.default.findOne({ email: String(email).toLowerCase() }).select('_id');
                if (userByEmail)
                    resolvedLinkedUser = userByEmail._id;
            }
            const marketer = await fieldMarketer_model_1.default.create({
                name,
                displayName: displayName || name,
                email,
                phone,
                code: finalCode,
                country: country || (cc === 'GB' ? 'United Kingdom' : cc === 'IT' ? 'Italy' : 'Nigeria'),
                countryCode: cc,
                currency: cur,
                linkedUser: resolvedLinkedUser,
                notes,
                isActive: true,
                createdBy: req.user?._id,
                createdByName: req.user?.name,
            });
            res.status(201).json({ status: 'success', data: { marketer } });
        });
        this.updateMarketer = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const marketer = await fieldMarketer_model_1.default.findById(req.params.id);
            if (!marketer)
                throw new appError_1.default('Field marketer not found', 404);
            const allowed = ['name', 'displayName', 'email', 'phone', 'code', 'country', 'countryCode', 'currency', 'linkedUser', 'notes', 'isActive'];
            for (const key of allowed) {
                if (req.body[key] === undefined)
                    continue;
                if (key === 'code') {
                    const nextCode = String(req.body.code).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
                    if (!nextCode)
                        throw new appError_1.default('Referral code cannot be empty', 400);
                    const clash = await fieldMarketer_model_1.default.findOne({ code: nextCode, _id: { $ne: marketer._id } });
                    if (clash)
                        throw new appError_1.default('This referral code is already in use', 400);
                    marketer.code = nextCode;
                }
                else {
                    marketer[key] = req.body[key];
                }
            }
            await marketer.save();
            res.status(200).json({ status: 'success', data: { marketer } });
        });
        this.toggleMarketer = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const marketer = await fieldMarketer_model_1.default.findById(req.params.id);
            if (!marketer)
                throw new appError_1.default('Field marketer not found', 404);
            marketer.isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !marketer.isActive;
            await marketer.save();
            res.status(200).json({
                status: 'success',
                message: `Referral code ${marketer.isActive ? 'activated' : 'deactivated'}`,
                data: { marketer },
            });
        });
        // ------------------------- Admin: Registrations -------------------------
        this.listRegistrations = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { search, accountType, paymentStatus, marketerId, from, to } = req.query;
            const filter = {};
            if (accountType && accountType !== 'all')
                filter.accountType = accountType;
            if (paymentStatus && paymentStatus !== 'all')
                filter.paymentStatus = paymentStatus;
            if (marketerId && marketerId !== 'all')
                filter.fieldMarketer = marketerId;
            if (from || to) {
                filter.registrationDate = {};
                if (from)
                    filter.registrationDate.$gte = new Date(from);
                if (to)
                    filter.registrationDate.$lte = new Date(new Date(to).getTime() + 24 * 60 * 60 * 1000 - 1);
            }
            if (search) {
                const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
                filter.$or = [{ registrantName: rx }, { codeUsed: rx }, { marketerName: rx }, { registrantEmail: rx }];
            }
            const referrals = await referral_model_1.default.find(filter)
                .populate('fieldMarketer', 'name displayName code isActive')
                .populate('registrant', 'name email phoneNumber role status isVerified country countryCode')
                .sort({ createdAt: -1 })
                .lean();
            const marketerIds = [...new Set(referrals.map((r) => r.fieldMarketer?._id?.toString()).filter(Boolean))];
            const marketers = await fieldMarketer_model_1.default.find({ _id: { $in: marketerIds } }).lean();
            const marketersById = new Map(marketers.map((m) => [String(m._id), m]));
            const enriched = referrals.map((r) => {
                const m = r.fieldMarketer?._id ? marketersById.get(String(r.fieldMarketer._id)) || r.fieldMarketer : null;
                return {
                    ...r,
                    fieldMarketerId: m?._id || null,
                    fieldMarketerName: m?.displayName || m?.name || r.marketerName || '',
                    fieldMarketerCode: m?.code || r.codeUsed || '',
                };
            });
            const summary = {
                total: enriched.length,
                pending: enriched.filter((r) => r.paymentStatus === 'pending_verification').length,
                eligible: enriched.filter((r) => r.paymentStatus === 'eligible').length,
                approved: enriched.filter((r) => r.paymentStatus === 'approved').length,
                paid: enriched.filter((r) => r.paymentStatus === 'paid').length,
                rejected: enriched.filter((r) => r.paymentStatus === 'rejected').length,
            };
            res.status(200).json({ status: 'success', data: { referrals: enriched, summary } });
        });
        this.updatePaymentStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { action, note, reason } = req.body || {};
            const record = await referral_model_1.default.findById(req.params.id);
            if (!record)
                throw new appError_1.default('Referral not found', 404);
            this.applyStatusAction(record, String(action || ''), req.user, note, reason);
            await record.save();
            res.status(200).json({ status: 'success', message: `Referral payment ${record.paymentStatus.replace('_', ' ')}`, data: { referral: record } });
        });
        /**
         * Authorised admin correction of referral attribution. Always logged with an audit trail.
         */
        this.correctAttribution = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { marketerId, code, reason } = req.body || {};
            if (!reason || !String(reason).trim()) {
                throw new appError_1.default('A reason is required to correct referral attribution', 400);
            }
            const record = await referral_model_1.default.findById(req.params.id);
            if (!record)
                throw new appError_1.default('Referral not found', 404);
            let newMarketer = null;
            let newCode = '';
            if (marketerId) {
                newMarketer = await fieldMarketer_model_1.default.findById(marketerId);
                if (!newMarketer)
                    throw new appError_1.default('New field marketer not found', 404);
                newCode = newMarketer.code;
            }
            else if (code) {
                const resolved = await referral_service_1.default.resolveCode(String(code));
                if (!resolved.valid)
                    throw new appError_1.default(resolved.message || 'Invalid referral code', 400);
                newCode = resolved.code;
                newMarketer = resolved.marketer || null;
            }
            else {
                throw new appError_1.default('Provide a new marketer or code', 400);
            }
            record.attributionHistory.push({
                previousMarketer: record.fieldMarketer,
                previousCode: record.codeUsed,
                newMarketer: newMarketer?._id,
                newCode,
                changedBy: req.user?._id,
                changedByName: req.user?.name || req.user?.email || 'Admin',
                reason: String(reason),
                at: new Date(),
            });
            record.fieldMarketer = newMarketer?._id || null;
            record.marketerName = newMarketer?.displayName || newMarketer?.name || record.marketerName;
            record.codeUsed = newCode;
            if (!newMarketer)
                record.referrerUser = req.body?.referrerUserId || record.referrerUser;
            record.paymentHistory.push({
                action: 'attribution_corrected',
                by: req.user?._id,
                byName: req.user?.name || 'Admin',
                note: `Changed to ${newCode}. Reason: ${reason}`,
                at: new Date(),
            });
            await record.save();
            res.status(200).json({ status: 'success', message: 'Referral attribution corrected', data: { referral: record } });
        });
        // ------------------------- Admin: Payment rates -------------------------
        this.getRates = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const setting = await setting_model_1.default.findOne();
            res.status(200).json({ status: 'success', data: { rates: setting?.referralPaymentRates || [] } });
        });
        this.updateRates = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const rates = req.body?.rates;
            if (!Array.isArray(rates))
                throw new appError_1.default('rates must be an array', 400);
            const clean = rates.map((r) => ({
                accountType: r.accountType,
                amount: Number(r.amount) || 0,
                currency: String(r.currency || 'NGN').toUpperCase(),
                trigger: r.trigger || 'verification',
                isActive: r.isActive !== false,
            }));
            const settings = await setting_model_1.default.findOneAndUpdate({}, { $set: { referralPaymentRates: clean } }, { returnDocument: 'after', upsert: true, runValidators: true });
            res.status(200).json({ status: 'success', data: { rates: settings?.referralPaymentRates || clean } });
        });
        // ------------------------- Admin: Export -------------------------
        this.exportReferrals = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { format } = req.query;
            const referrals = await referral_model_1.default.find()
                .populate('fieldMarketer', 'displayName name code')
                .sort({ createdAt: -1 })
                .lean();
            const headers = [
                'Registrant Name',
                'Registrant ID',
                'Registrant Email',
                'Registrant Phone',
                'Account Type',
                'Referral Code Used',
                'Field Marketer Name',
                'Field Marketer ID',
                'Registration Date',
                'Verification Status',
                'Activation Status',
                'Payment Amount',
                'Currency',
                'Payment Trigger',
                'Payment Status',
                'Paid At',
            ];
            const rows = referrals.map((r) => [
                r.registrantName,
                r.registrant?._id?.toString() || r.registrant?.toString() || '',
                r.registrantEmail || '',
                r.registrantPhone || '',
                r.accountType,
                r.codeUsed,
                r.fieldMarketer?.displayName || r.fieldMarketer?.name || r.marketerName || '',
                r.fieldMarketer?._id?.toString() || r.fieldMarketer?.toString() || '',
                r.registrationDate ? new Date(r.registrationDate).toISOString() : '',
                r.verificationStatus,
                r.activationStatus,
                r.paymentAmount,
                r.currency,
                r.trigger,
                r.paymentStatus,
                r.paidAt ? new Date(r.paidAt).toISOString() : '',
            ]);
            const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
            const isExcel = String(format || '').toLowerCase() === 'excel' || String(format || '').toLowerCase() === 'xls';
            res.setHeader('Content-Type', isExcel ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="goeatone-referrals-${Date.now()}.${isExcel ? 'xls' : 'csv'}"`);
            res.status(200).send('\uFEFF' + csv);
        });
    }
    applyStatusAction(record, action, admin, note, reason) {
        const byName = admin?.name || admin?.email || 'Admin';
        switch (action) {
            case 'verify':
                if (!['pending_verification'].includes(record.paymentStatus)) {
                    throw new appError_1.default(`Cannot mark as eligible from status ${record.paymentStatus}`, 400);
                }
                record.paymentStatus = 'eligible';
                record.verificationStatus = 'verified';
                break;
            case 'approve':
                if (!['eligible', 'pending_verification'].includes(record.paymentStatus)) {
                    throw new appError_1.default(`Cannot approve a payment from status ${record.paymentStatus}`, 400);
                }
                record.paymentStatus = 'approved';
                record.approvedAt = new Date();
                break;
            case 'reject':
                if (record.paymentStatus === 'paid')
                    throw new appError_1.default('A paid referral cannot be rejected', 400);
                record.paymentStatus = 'rejected';
                record.rejectedReason = reason || note || 'Rejected by admin';
                break;
            case 'pay':
            case 'mark_paid':
                if (record.paymentStatus !== 'approved') {
                    throw new appError_1.default('Payment must be approved before it can be marked as paid', 400);
                }
                record.paymentStatus = 'paid';
                record.paidAt = new Date();
                break;
            case 'reopen':
                if (record.paymentStatus === 'paid')
                    throw new appError_1.default('A paid referral cannot be reopened', 400);
                record.paymentStatus = record.verificationStatus === 'verified' ? 'eligible' : 'pending_verification';
                record.rejectedReason = undefined;
                break;
            default:
                throw new appError_1.default('Unknown payment action', 400);
        }
        record.paymentHistory.push({
            action,
            by: admin?._id,
            byName,
            note: note || reason || '',
            at: new Date(),
        });
    }
}
exports.default = new ReferralController();
