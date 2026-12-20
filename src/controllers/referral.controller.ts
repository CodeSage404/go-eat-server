import { Request, Response } from 'express';
import crypto from 'crypto';
import User from '../models/user.model';
import FieldMarketer from '../models/fieldMarketer.model';
import Referral from '../models/referral.model';
import Setting from '../models/setting.model';
import referralService from '../services/referral.service';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';

function csvEscape(value: any): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

class ReferralController {
  /**
   * Public: validate a referral code before signup completes.
   * GET /api/v1/referrals/validate/:code?email=&phone=
   */
  public validateCode = catchAsync(async (req: Request, res: Response) => {
    const rawCode = String(req.params.code || req.query.code || '');
    const email = (req.query.email as string) || '';
    const phoneNumber = (req.query.phone as string) || '';
    const result = await referralService.validateForSignup(rawCode, { email, phoneNumber });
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
  public getPortal = catchAsync(async (req: any, res: Response) => {
    const data = await referralService.getPortalData(req.user);
    res.status(200).json({ status: 'success', data });
  });

  /**
   * Authenticated user referral summary: personal referral code, share link, referrals, and discount policy.
   */
  public getMyReferral = catchAsync(async (req: any, res: Response) => {
    const data = await referralService.getMyReferralSummary(req.user._id);
    res.status(200).json({ status: 'success', data });
  });

  // ------------------------- Admin: Field marketers -------------------------

  public listMarketers = catchAsync(async (req: Request, res: Response) => {
    const marketers = await FieldMarketer.find().sort({ createdAt: -1 }).lean();
    res.status(200).json({ status: 'success', data: { marketers } });
  });

  public createMarketer = catchAsync(async (req: any, res: Response) => {
    const { name, displayName, email, phone, code, country, countryCode, currency, linkedUser, notes } = req.body || {};
    if (!name) throw new AppError('Marketer name is required', 400);

    const generated = `FM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const finalCode = String(code || generated).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!finalCode) throw new AppError('A valid referral code is required', 400);

    const existingCode = await FieldMarketer.findOne({ code: finalCode });
    if (existingCode) throw new AppError('This referral code is already in use', 400);

    const cc = String(countryCode || (String(country || '').toLowerCase().includes('united kingdom') ? 'GB' : 'NG')).toUpperCase();
    const cur = currency || (cc === 'GB' ? 'GBP' : cc === 'IT' ? 'EUR' : 'NGN');

    let resolvedLinkedUser = linkedUser || null;
    if (!resolvedLinkedUser && email) {
      const userByEmail = await User.findOne({ email: String(email).toLowerCase() }).select('_id');
      if (userByEmail) resolvedLinkedUser = userByEmail._id;
    }

    const marketer = await FieldMarketer.create({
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

  public updateMarketer = catchAsync(async (req: Request, res: Response) => {
    const marketer = await FieldMarketer.findById(req.params.id);
    if (!marketer) throw new AppError('Field marketer not found', 404);

    const allowed = ['name', 'displayName', 'email', 'phone', 'code', 'country', 'countryCode', 'currency', 'linkedUser', 'notes', 'isActive'];
    for (const key of allowed) {
      if (req.body[key] === undefined) continue;
      if (key === 'code') {
        const nextCode = String(req.body.code).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
        if (!nextCode) throw new AppError('Referral code cannot be empty', 400);
        const clash = await FieldMarketer.findOne({ code: nextCode, _id: { $ne: marketer._id } });
        if (clash) throw new AppError('This referral code is already in use', 400);
        marketer.code = nextCode;
      } else {
        (marketer as any)[key] = req.body[key];
      }
    }
    await marketer.save();
    res.status(200).json({ status: 'success', data: { marketer } });
  });

  public toggleMarketer = catchAsync(async (req: Request, res: Response) => {
    const marketer = await FieldMarketer.findById(req.params.id);
    if (!marketer) throw new AppError('Field marketer not found', 404);
    marketer.isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !marketer.isActive;
    await marketer.save();
    res.status(200).json({
      status: 'success',
      message: `Referral code ${marketer.isActive ? 'activated' : 'deactivated'}`,
      data: { marketer },
    });
  });

  // ------------------------- Admin: Registrations -------------------------

  public listRegistrations = catchAsync(async (req: Request, res: Response) => {
    const { search, accountType, paymentStatus, marketerId, from, to } = req.query as any;
    const filter: any = {};
    if (accountType && accountType !== 'all') filter.accountType = accountType;
    if (paymentStatus && paymentStatus !== 'all') filter.paymentStatus = paymentStatus;
    if (marketerId && marketerId !== 'all') filter.fieldMarketer = marketerId;
    if (from || to) {
      filter.registrationDate = {};
      if (from) filter.registrationDate.$gte = new Date(from);
      if (to) filter.registrationDate.$lte = new Date(new Date(to).getTime() + 24 * 60 * 60 * 1000 - 1);
    }
    if (search) {
      const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ registrantName: rx }, { codeUsed: rx }, { marketerName: rx }, { registrantEmail: rx }];
    }

    const referrals = await Referral.find(filter)
      .populate('fieldMarketer', 'name displayName code isActive')
      .populate('registrant', 'name email phoneNumber role status isVerified country countryCode')
      .sort({ createdAt: -1 })
      .lean();

    const marketerIds = [...new Set(referrals.map((r: any) => r.fieldMarketer?._id?.toString()).filter(Boolean))];
    const marketers = await FieldMarketer.find({ _id: { $in: marketerIds } }).lean();
    const marketersById = new Map(marketers.map((m) => [String(m._id), m]));

    const enriched = referrals.map((r: any) => {
      const m: any = r.fieldMarketer?._id ? marketersById.get(String(r.fieldMarketer._id)) || r.fieldMarketer : null;
      return {
        ...r,
        fieldMarketerId: m?._id || null,
        fieldMarketerName: m?.displayName || m?.name || r.marketerName || '',
        fieldMarketerCode: m?.code || r.codeUsed || '',
      };
    });

    const summary = {
      total: enriched.length,
      pending: enriched.filter((r: any) => r.paymentStatus === 'pending_verification').length,
      eligible: enriched.filter((r: any) => r.paymentStatus === 'eligible').length,
      approved: enriched.filter((r: any) => r.paymentStatus === 'approved').length,
      paid: enriched.filter((r: any) => r.paymentStatus === 'paid').length,
      rejected: enriched.filter((r: any) => r.paymentStatus === 'rejected').length,
    };

    res.status(200).json({ status: 'success', data: { referrals: enriched, summary } });
  });

  private applyStatusAction(record: any, action: string, admin: any, note?: string, reason?: string) {
    const byName = admin?.name || admin?.email || 'Admin';
    switch (action) {
      case 'verify':
        if (!['pending_verification'].includes(record.paymentStatus)) {
          throw new AppError(`Cannot mark as eligible from status ${record.paymentStatus}`, 400);
        }
        record.paymentStatus = 'eligible';
        record.verificationStatus = 'verified';
        break;
      case 'approve':
        if (!['eligible', 'pending_verification'].includes(record.paymentStatus)) {
          throw new AppError(`Cannot approve a payment from status ${record.paymentStatus}`, 400);
        }
        record.paymentStatus = 'approved';
        record.approvedAt = new Date();
        break;
      case 'reject':
        if (record.paymentStatus === 'paid') throw new AppError('A paid referral cannot be rejected', 400);
        record.paymentStatus = 'rejected';
        record.rejectedReason = reason || note || 'Rejected by admin';
        break;
      case 'pay':
      case 'mark_paid':
        if (record.paymentStatus !== 'approved') {
          throw new AppError('Payment must be approved before it can be marked as paid', 400);
        }
        record.paymentStatus = 'paid';
        record.paidAt = new Date();
        break;
      case 'reopen':
        if (record.paymentStatus === 'paid') throw new AppError('A paid referral cannot be reopened', 400);
        record.paymentStatus = record.verificationStatus === 'verified' ? 'eligible' : 'pending_verification';
        record.rejectedReason = undefined;
        break;
      default:
        throw new AppError('Unknown payment action', 400);
    }
    record.paymentHistory.push({
      action,
      by: admin?._id,
      byName,
      note: note || reason || '',
      at: new Date(),
    });
  }

  public updatePaymentStatus = catchAsync(async (req: any, res: Response) => {
    const { action, note, reason } = req.body || {};
    const record = await Referral.findById(req.params.id);
    if (!record) throw new AppError('Referral not found', 404);
    this.applyStatusAction(record, String(action || ''), req.user, note, reason);
    await record.save();
    res.status(200).json({ status: 'success', message: `Referral payment ${record.paymentStatus.replace('_', ' ')}`, data: { referral: record } });
  });

  /**
   * Authorised admin correction of referral attribution. Always logged with an audit trail.
   */
  public correctAttribution = catchAsync(async (req: any, res: Response) => {
    const { marketerId, code, reason } = req.body || {};
    if (!reason || !String(reason).trim()) {
      throw new AppError('A reason is required to correct referral attribution', 400);
    }
    const record = await Referral.findById(req.params.id);
    if (!record) throw new AppError('Referral not found', 404);

    let newMarketer: any = null;
    let newCode = '';
    if (marketerId) {
      newMarketer = await FieldMarketer.findById(marketerId);
      if (!newMarketer) throw new AppError('New field marketer not found', 404);
      newCode = newMarketer.code;
    } else if (code) {
      const resolved = await referralService.resolveCode(String(code));
      if (!resolved.valid) throw new AppError(resolved.message || 'Invalid referral code', 400);
      newCode = resolved.code;
      newMarketer = resolved.marketer || null;
    } else {
      throw new AppError('Provide a new marketer or code', 400);
    }

    record.attributionHistory.push({
      previousMarketer: record.fieldMarketer as any,
      previousCode: record.codeUsed,
      newMarketer: newMarketer?._id,
      newCode,
      changedBy: req.user?._id,
      changedByName: req.user?.name || req.user?.email || 'Admin',
      reason: String(reason),
      at: new Date(),
    } as any);

    record.fieldMarketer = newMarketer?._id || null;
    record.marketerName = newMarketer?.displayName || newMarketer?.name || record.marketerName;
    record.codeUsed = newCode;
    if (!newMarketer) record.referrerUser = req.body?.referrerUserId || record.referrerUser;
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

  public getRates = catchAsync(async (req: Request, res: Response) => {
    const setting = await Setting.findOne();
    res.status(200).json({ status: 'success', data: { rates: setting?.referralPaymentRates || [] } });
  });

  public updateRates = catchAsync(async (req: Request, res: Response) => {
    const rates = req.body?.rates;
    if (!Array.isArray(rates)) throw new AppError('rates must be an array', 400);
    const clean = rates.map((r: any) => ({
      accountType: r.accountType,
      amount: Number(r.amount) || 0,
      currency: String(r.currency || 'NGN').toUpperCase(),
      trigger: r.trigger || 'verification',
      isActive: r.isActive !== false,
    }));
    const settings = await Setting.findOneAndUpdate(
      {},
      { $set: { referralPaymentRates: clean } },
      { returnDocument: 'after', upsert: true, runValidators: true }
    );
    res.status(200).json({ status: 'success', data: { rates: settings?.referralPaymentRates || clean } });
  });

  // ------------------------- Admin: Export -------------------------

  public exportReferrals = catchAsync(async (req: Request, res: Response) => {
    const { format } = req.query as any;
    const referrals = await Referral.find()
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
    const rows = referrals.map((r: any) => [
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

export default new ReferralController();
