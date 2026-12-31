import { Request, Response } from 'express';
import mongoose from 'mongoose';
import paymentService, { PaymentProvider } from '../services/payment.service';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';
import Order, { OrderStatus } from '../models/order.model';
import Restaurant from '../models/restaurant.model';
import { UserRole } from '../models/user.model';
import Setting from '../models/setting.model';
import paystackModule from '../services/payments/paystack.module';
import stripeModule from '../services/payments/stripe.module';
import monnifyModule from '../services/payments/monnify.module';
import bachsModule from '../services/payments/bachs.module';
import { resolveRequestLocation } from '../utils/locationResolver';
import logger from '../utils/logger';

class PaymentController {
  /**
   * Initialize a new Payment (Paystack or Flutterwave)
   */
  public initializePayment = catchAsync(async (req: Request, res: Response) => {
    const { orderId, provider, callbackUrl } = req.body;
    if (!orderId) {
      throw new AppError('orderId is required', 400);
    }

    const paymentData = await paymentService.initializePayment(
      orderId,
      req.user!._id.toString(),
      provider as PaymentProvider,
      callbackUrl
    );

    res.status(200).json({
      status: 'success',
      data: {
        authorizationUrl: paymentData.authorizationUrl,
        accessCode: paymentData.accessCode,
        reference: paymentData.reference,
        provider: paymentData.provider,
      },
    });
  });

  /**
   * Get active payment providers based on location & admin settings
   */
  public getActivePaymentProviders = catchAsync(async (req: Request, res: Response) => {
    const countryCode = String(req.query.countryCode || '').toUpperCase();
    const setting = await Setting.findOne();

    const bachsEnabled = setting?.enableBachs !== false;
    const stripeEnabled = setting?.enableStripe !== false;

    let activeProviders: string[] = [];
    let defaultProvider: string = 'bachs';

    if (countryCode === 'NG') {
      if (bachsEnabled) activeProviders.push('bachs');
      defaultProvider = 'bachs';
    } else {
      if (stripeEnabled) activeProviders.push('stripe');
      defaultProvider = 'stripe';
    }

    if (activeProviders.length === 0) {
      if (bachsEnabled) activeProviders.push('bachs');
      if (stripeEnabled) activeProviders.push('stripe');
      defaultProvider = bachsEnabled ? 'bachs' : 'stripe';
    }

    res.status(200).json({
      status: 'success',
      data: {
        allDisabled: !bachsEnabled && !stripeEnabled,
        forcedProvider: setting?.forceGlobalPaymentProvider || 'none',
        activeProviders,
        defaultProvider,
        providers: {
          bachs: bachsEnabled,
          stripe: stripeEnabled,
          monnify: false,
          paystack: false,
          flutterwave: false,
        },
      },
    });
  });

  /**
   * Verify Payment by Reference (Paystack or Flutterwave)
   */
  public verifyPayment = catchAsync(async (req: Request, res: Response) => {
    let rawRef = Array.isArray(req.params.reference) ? req.params.reference[0] : String(req.params.reference || '');
    if (rawRef.includes(',')) {
      rawRef = rawRef.split(',')[0].trim();
    }
    const refStr = rawRef.trim();
    const provider = (req.query.provider as PaymentProvider) || 'paystack';

    if (!refStr) {
      throw new AppError('Payment reference is required', 400);
    }

    const verificationResult = await paymentService.verifyPayment(refStr, provider);

    res.status(200).json({
      status: 'success',
      data: verificationResult,
    });
  });

  /**
   * Webhook endpoint for Paystack
   */
  public handlePaystackWebhook = catchAsync(async (req: Request, res: Response) => {
    const signature = req.headers['x-paystack-signature'] as string;
    if (!signature) {
      res.status(400).send('Missing Paystack signature header');
      return;
    }

    const payload = (req as any).rawBody || req.body;
    await paymentService.processPaystackWebhook(payload, signature);

    // Paystack expects a 200 OK response immediately
    res.status(200).send('Paystack webhook received successfully');
  });

  /**
   * Webhook endpoint for Flutterwave
   */
  public handleFlutterwaveWebhook = catchAsync(async (req: Request, res: Response) => {
    const signature = (req.headers['verif-hash'] || req.headers['x-flutterwave-signature']) as string;
    if (!signature) {
      res.status(400).send('Missing Flutterwave verif-hash header');
      return;
    }

    await paymentService.processFlutterwaveWebhook(req.body, signature);

    // Flutterwave expects a 200 OK response immediately
    res.status(200).send('Flutterwave webhook received successfully');
  });

  /**
   * Webhook endpoint for Monnify
   */
  public handleMonnifyWebhook = catchAsync(async (req: Request, res: Response) => {
    const signature = req.headers['monnify-signature'] as string;
    if (!signature) {
      res.status(400).send('Missing Monnify signature header');
      return;
    }

    const payload = (req as any).rawBody || req.body;
    await paymentService.processMonnifyWebhook(payload, signature);

    // Monnify expects a 200 OK response immediately
    res.status(200).send('Monnify webhook received successfully');
  });

  /**
   * Webhook endpoint for Bachs.io
   */
  public handleBachsWebhook = catchAsync(async (req: Request, res: Response) => {
    const setting = await Setting.findOne();
    const webhookSecret = (setting?.bachsWebhookSecret || process.env.BACHS_WEBHOOK_SECRET || '').trim();
    const signature = (
      req.headers['x-bachs-signature'] ||
      req.headers['bachs-signature'] ||
      req.headers['x-signature'] ||
      ''
    ) as string;
    const rawBody = (req as any).rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));

    if (webhookSecret) {
      if (!signature || !bachsModule.verifyWebhookSignature(rawBody, signature, webhookSecret)) {
        throw new AppError('Invalid Bachs webhook signature', 400);
      }
    } else if (process.env.NODE_ENV === 'production') {
      throw new AppError('Bachs webhook secret is not configured', 500);
    }

    const payload = req.body;
    logger.info(`[Bachs Webhook] Received verified event payload`);
    await paymentService.processBachsWebhook(payload);
    res.status(200).json({ received: true });
  });

  /**
   * Webhook endpoint for Stripe
   */
  public handleStripeWebhook = catchAsync(async (req: Request, res: Response) => {
    const signature = req.headers['stripe-signature'] as string;
    const rawBody = (req as any).rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
    const setting = await Setting.findOne();
    const webhookSecret = (setting?.stripeWebhookSecret || process.env.STRIPE_WEBHOOK_SECRET || '').trim();

    if (!webhookSecret) {
      throw new AppError('Stripe webhook secret is not configured', 500);
    }
    if (!signature) {
      throw new AppError('Missing Stripe signature header', 400);
    }
    const isValid = stripeModule.verifyWebhookSignature(rawBody, signature, webhookSecret);
    if (!isValid) {
      throw new AppError('Invalid Stripe webhook signature', 400);
    }

    const event = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (event?.type === 'checkout.session.completed') {
      const session = event.data?.object;
      const reference = session?.client_reference_id || session?.id;
      if (reference) {
        await paymentService.verifyPayment(reference, 'stripe');
      }
    }

    res.status(200).json({ received: true });
  });

  /**
   * Admin / System: Payout Delivery Rider
   */
  public payoutRider = catchAsync(async (req: Request, res: Response) => {
    const { riderId, amount, provider } = req.body;
    if (!riderId || !amount) {
      throw new AppError('riderId and amount are required', 400);
    }

    const payoutResult = await paymentService.payoutRider(
      riderId,
      Number(amount),
      provider as PaymentProvider
    );

    res.status(200).json({
      status: 'success',
      message: 'Rider payout completed successfully',
      data: payoutResult,
    });
  });

  /**
   * Admin / System: Payout Restaurant Vendor
   */
  public payoutRestaurant = catchAsync(async (req: Request, res: Response) => {
    const { restaurantId, amount, provider } = req.body;
    if (!restaurantId || !amount) {
      throw new AppError('restaurantId and amount are required', 400);
    }

    const payoutResult = await paymentService.payoutRestaurant(
      restaurantId,
      Number(amount),
      provider as PaymentProvider
    );

    res.status(200).json({
      status: 'success',
      message: 'Restaurant payout completed successfully',
      data: payoutResult,
    });
  });

  /**
   * Fetch payments for a vendor's restaurant
   */
  public getVendorPayments = catchAsync(async (req: Request, res: Response) => {
    const restaurantId = req.user?.restaurantId;
    if (!restaurantId) {
      throw new AppError('User does not belong to any restaurant', 403);
    }

    const orders = await Order.find({ restaurant: restaurantId })
      .sort({ createdAt: -1 })
      .select('_id totalAmount paymentStatus paymentResult createdAt paymentMethod');

    res.status(200).json({
      status: 'success',
      results: orders.length,
      data: orders,
    });
  });

  /**
   * Update payment details manually (e.g. status or reference)
   */
  public updatePaymentDetails = catchAsync(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status, reference } = req.body;

    const order = await Order.findById(id);
    if (!order) {
      throw new AppError('Payment/Order not found', 404);
    }

    // 🛡️ IDOR Protection: Restrict vendors to only their assigned restaurant orders
    const currentUser = (req as any).user;
    if (currentUser && currentUser.role === UserRole.VENDOR) {
      const vendorRestaurantId = currentUser.restaurantId?.toString();
      const orderRestaurantId = order.restaurant?.toString();

      if (!vendorRestaurantId || !orderRestaurantId || vendorRestaurantId !== orderRestaurantId) {
        throw new AppError('Forbidden: You are not authorized to update payments for orders from other outlets', 403);
      }
    }

    if (status) {
      const validStatuses = ['pending', 'completed', 'failed', 'refunded'];
      if (!validStatuses.includes(status)) {
        throw new AppError(`Invalid payment status. Allowed values: ${validStatuses.join(', ')}`, 400);
      }
      order.paymentStatus = status;
    }
    if (reference) {
      const sanitizedRef = String(reference).trim().slice(0, 100);
      if (!order.paymentResult) {
        order.paymentResult = { id: sanitizedRef, status: order.paymentStatus, update_time: new Date().toISOString(), email_address: '' };
      } else {
        order.paymentResult.id = sanitizedRef;
      }
    }

    await order.save();

    res.status(200).json({
      status: 'success',
      data: order,
    });
  });

  /**
   * Get bank verification configuration based on geo-location or user profile
   */
  public getBankVerificationConfig = catchAsync(async (req: Request, res: Response) => {
    const loc = resolveRequestLocation(req);
    const countryCode = (req.query.countryCode as string) || loc.countryCode;
    const config = await paymentService.getBankVerificationConfig(countryCode, req.user);

    res.status(200).json({
      status: 'success',
      data: config,
    });
  });

  /**
   * Fetch list of supported banks by country / region
   */
  public getBanks = catchAsync(async (req: Request, res: Response) => {
    const loc = resolveRequestLocation(req);
    const countryCode = ((req.query.countryCode as string) || loc.countryCode || 'NG').toUpperCase();

    if (countryCode === 'GB' || countryCode === 'UK') {
      const banks = stripeModule.getBanksByCountry('GB');
      return res.status(200).json({ status: 'success', data: banks });
    } else if (countryCode === 'IT') {
      const banks = stripeModule.getBanksByCountry('IT');
      return res.status(200).json({ status: 'success', data: banks });
    } else if (countryCode === 'US') {
      const banks = stripeModule.getBanksByCountry('US');
      return res.status(200).json({ status: 'success', data: banks });
    }

    const country = (req.query.country as string) || (countryCode === 'GH' ? 'ghana' : 'nigeria');
    const provider = String(req.query.provider || '').toLowerCase();
    
    let banks: any[] = [];
    if (provider === 'monnify' || (!req.query.country && countryCode === 'NG')) {
      banks = await monnifyModule.getBanks();
    }
    if (!banks || banks.length === 0) {
      banks = await paystackModule.getBanks(country);
    }

    res.status(200).json({
      status: 'success',
      data: banks,
    });
  });

  /**
   * Resolve and verify bank account details (multi-country: Paystack or Stripe)
   */
  public resolveAccountNumber = catchAsync(async (req: Request, res: Response) => {
    const { accountNumber, bankCode, routingNumber, accountHolderName, sortCode } = req.query;
    if (!accountNumber) {
      throw new AppError('accountNumber query parameter is required', 400);
    }

    const loc = resolveRequestLocation(req);
    const countryCode = (req.query.countryCode as string) || loc.countryCode;

    const result = await paymentService.resolveUnifiedBankAccount({
      accountNumber: String(accountNumber),
      bankCode: bankCode ? String(bankCode) : undefined,
      routingNumber: (routingNumber || sortCode) ? String(routingNumber || sortCode) : undefined,
      accountHolderName: accountHolderName ? String(accountHolderName) : undefined,
      countryCode,
      user: req.user,
    });

    res.status(200).json({
      status: 'success',
      data: result,
    });
  });

  /**
   * Vendor: Setup Bank Details & Paystack Subaccount
   */
  public setupSubaccount = catchAsync(async (req: Request, res: Response) => {
    const restaurantId = req.user?.restaurantId;
    if (!restaurantId) {
      throw new AppError('User does not belong to any restaurant', 403);
    }

    const { bankName, bankCode, accountNumber, accountName } = req.body;
    if (!bankName || !bankCode || !accountNumber || !accountName) {
      throw new AppError('bankName, bankCode, accountNumber, and accountName are required', 400);
    }

    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) {
      throw new AppError('Restaurant not found', 404);
    }

    const loc = resolveRequestLocation(req);
    const countryCode = ((req.body.countryCode || loc.countryCode || 'NG') as string).toUpperCase();
    const isForeign = countryCode !== 'NG' && countryCode !== 'GH';

    let subaccountCode: string | undefined = undefined;
    let monnifySubCode: string | undefined = undefined;
    if (!isForeign) {
      try {
        // Default percentage charge is 0, since we will override with transaction_charge per order
        const subRes = await paystackModule.createSubaccount({
          businessName: restaurant.name,
          bankCode: String(bankCode),
          accountNumber: String(accountNumber),
          percentageCharge: 0,
        });
        subaccountCode = subRes.subaccountCode;
      } catch (err: any) {
        logger.warn(`Paystack subaccount creation skipped/fallback: ${err.message}`);
      }

      try {
        const monnifySub = await monnifyModule.createSubaccount({
          businessName: restaurant.name,
          bankCode: String(bankCode),
          accountNumber: String(accountNumber),
          percentageCharge: 85,
          email: restaurant.businessEmail || (req.user as any)?.email || 'vendor@goeat.com',
        });
        monnifySubCode = monnifySub.subaccountCode;
      } catch (err: any) {
        logger.warn(`Monnify subaccount creation skipped/fallback: ${err.message}`);
      }
    }

    if (subaccountCode) {
      restaurant.paystackSubaccountCode = subaccountCode;
    }
    if (monnifySubCode) {
      restaurant.monnifySubaccountCode = monnifySubCode;
    }

    restaurant.bankDetails = {
      bankName,
      bankCode: bankCode || req.body.sortCode || (countryCode === 'IT' ? 'IBAN' : 'INTERNATIONAL'),
      accountNumber,
      accountName,
      isVerified: true,
    };

    await restaurant.save();

    res.status(200).json({
      status: 'success',
      message: 'Bank details configured successfully',
      data: {
        paystackSubaccountCode: subaccountCode,
        bankDetails: restaurant.bankDetails,
      },
    });
  });

  /**
   * Universal Payment Callback HTML Page
   * Served when Paystack / Flutterwave / Stripe redirects the WebView after payment.
   */
  public handlePaymentCallback = catchAsync(async (req: Request, res: Response) => {
    let rawRef = (req.query.reference || req.query.trxref || req.query.tx_ref || req.query.session_id || '') as any;
    if (Array.isArray(rawRef)) rawRef = rawRef[0];
    const refStr = String(rawRef || '').trim();
    const reference = refStr.includes(',') ? refStr.split(',')[0].trim() : refStr;

    const provider = String(req.query.provider || 'paystack');
    const customRedirect = (req.query.redirect_url || req.query.redirectUrl || req.query.return_url || '') as string;

    const rawStatus = String(req.query.status || '').toLowerCase().trim();
    const isCancelled =
      rawStatus === 'cancelled' ||
      rawStatus === 'cancel' ||
      rawStatus === 'canceled' ||
      req.query.cancel === 'true';
    const isFailed = rawStatus === 'failed' || rawStatus === 'error';

    let orderId = '';
    let isVerified = false;

    // 1. Verify transaction with gateway immediately ONLY if not cancelled/failed
    if (reference && !isCancelled && !isFailed) {
      try {
        const verifyRes = await paymentService.verifyPayment(reference, provider as any);
        const orderList = verifyRes?.orders || (verifyRes?.order ? [verifyRes.order] : []);
        if (orderList.length > 0) {
          orderId = orderList[0]._id?.toString?.() || '';
          isVerified = true;
        } else {
          isVerified = true;
        }
      } catch (verifyErr: any) {
        logger.warn(`Payment callback auto-verification notice: ${verifyErr.message}`);
        try {
          const matchedOrder = await Order.findOne({
            $or: [
              { 'paymentResult.id': reference },
              { _id: reference.includes('_') ? reference.split('_')[1] : reference },
            ],
          });
          if (matchedOrder) {
            orderId = matchedOrder._id.toString();
            isVerified = matchedOrder.paymentStatus === 'completed';
          }
        } catch {}
      }
    } else if (isCancelled) {
      // For cancelled transactions, attempt to resolve the orderId without marking paid
      if (reference) {
        try {
          const matchedOrder = await Order.findOne({
            $or: [
              { 'paymentResult.id': reference },
              { _id: reference.includes('_') ? reference.split('_')[1] : reference },
            ],
          });
          if (matchedOrder) {
            orderId = matchedOrder._id.toString();
          }
        } catch {}
      }
    }

    if (!orderId && customRedirect) {
      try {
        const parsed = new URL(customRedirect);
        const qOrderId = parsed.searchParams.get('orderId');
        if (qOrderId) orderId = qOrderId;
      } catch {}
    }

    if (orderId && orderId.includes(',')) {
      orderId = orderId.split(',')[0].trim();
    }

    // 2. Resolve target Web App Redirect URL (default https://goeatone.com)
    let targetBaseUrl = 'https://goeatone.com';
    const referer = String(req.headers.referer || req.headers.origin || '').toLowerCase();

    if (customRedirect) {
      try {
        const parsed = new URL(customRedirect);
        if (
          parsed.hostname.includes('goeatone.com') ||
          parsed.hostname.includes('localhost')
        ) {
          targetBaseUrl = parsed.origin;
        }
      } catch {
        if (customRedirect.startsWith('http://') || customRedirect.startsWith('https://')) {
          targetBaseUrl = customRedirect.replace(/\/$/, '');
        }
      }
    } else if (referer.includes('goeatone.com')) {
      targetBaseUrl = 'https://goeatone.com';
    } else if (referer.includes('localhost')) {
      targetBaseUrl = 'http://localhost:3000';
    }

    const cleanBase = targetBaseUrl.replace(/\/$/, '');

    // 3. Handle Cancelled or Failed Payments cleanly
    if (isCancelled || isFailed) {
      // Immediately cancel any pending unconfirmed orders in database so they never appear as placed
      if (orderId) {
        try {
          const targetIds = orderId.includes(',')
            ? orderId.split(',').map((id: string) => id.trim()).filter((id: string) => mongoose.Types.ObjectId.isValid(id))
            : [orderId].filter((id: string) => mongoose.Types.ObjectId.isValid(id));

          if (targetIds.length > 0 && reference) {
            // Only cancel unpaid PAYMENT_PENDING orders (never paid or cash PENDING orders)
            await Order.updateMany(
              {
                _id: { $in: targetIds },
                status: OrderStatus.PAYMENT_PENDING,
                paymentStatus: { $ne: 'completed' },
              },
              {
                status: OrderStatus.CANCELLED,
                paymentStatus: 'failed',
                cancelReason: isCancelled
                  ? 'Payment cancelled by customer at payment gateway'
                  : 'Payment transaction failed',
              }
            );
            logger.info(`Cancelled unpaid PAYMENT_PENDING orders in DB upon gateway abort: ${targetIds.join(', ')}`);
          }
        } catch (updateErr: any) {
          logger.warn(`Failed to update cancelled orders in callback: ${updateErr.message}`);
        }
      }

      const cancelStatus = isCancelled ? 'cancelled' : 'failed';
      const cancelQueryParams = `status=${cancelStatus}&provider=${encodeURIComponent(provider)}${
        orderId ? `&orderId=${encodeURIComponent(orderId)}` : ''
      }${reference ? `&reference=${encodeURIComponent(reference)}` : ''}`;

      const targetRedirectUrl = `${cleanBase}/checkout?${cancelQueryParams}`;

      const cancelHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <meta http-equiv="refresh" content="2;url=${targetRedirectUrl}">
  <title>Payment ${isCancelled ? 'Cancelled' : 'Failed'} - GoEatOne</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #FDFCF9;
      color: #111827;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .card {
      background: #FFFFFF;
      border: 1px solid #E5E7EB;
      border-radius: 28px;
      padding: 44px 32px;
      width: 100%;
      max-width: 440px;
      box-shadow: 0 20px 45px -10px rgba(0, 0, 0, 0.07);
    }
    .icon-badge {
      width: 68px;
      height: 68px;
      border-radius: 34px;
      background: ${isCancelled ? '#FEF3C7' : '#FEE2E2'};
      border: 2px solid ${isCancelled ? '#FDE68A' : '#FECACA'};
      color: ${isCancelled ? '#D97706' : '#DC2626'};
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 30px;
      font-weight: 800;
      margin-bottom: 20px;
    }
    h1 {
      font-size: 22px;
      margin: 0 0 10px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #111827;
    }
    p {
      margin: 0 0 18px;
      font-size: 14px;
      color: #4B5563;
      line-height: 1.55;
    }
    .btn {
      display: block;
      width: 100%;
      padding: 15px 20px;
      background: #111827;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 14px;
      text-decoration: none;
      border-radius: 14px;
      margin-top: 10px;
      transition: background 0.2s ease;
    }
    .btn:hover {
      background: #000000;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon-badge">${isCancelled ? '↺' : '✕'}</div>
    <h1>Payment ${isCancelled ? 'Cancelled' : 'Unsuccessful'}</h1>
    <p>
      ${
        isCancelled
          ? 'You cancelled the payment or returned back. Your account has not been charged.'
          : 'The payment could not be completed.'
      }<br>Redirecting you back to your cart to try again or choose another payment method...
    </p>
    <a href="${targetRedirectUrl}" class="btn">Return to Checkout &rarr;</a>
  </div>
</body>
</html>`;

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(cancelHtml);
    }

    // 4. Success Flow
    const queryParams = `status=success&reference=${encodeURIComponent(reference)}${
      orderId ? `&orderId=${encodeURIComponent(orderId)}` : ''
    }&provider=${encodeURIComponent(provider)}`;

    const targetRedirectUrl = `${cleanBase}/checkout?${queryParams}`;
    const goeatoneRedirectUrl = `https://goeatone.com/checkout?${queryParams}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <meta http-equiv="refresh" content="2;url=${targetRedirectUrl}">
  <title>Payment Completed - Go-Eat</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #FDFCF9;
      color: #111827;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .card {
      background: #FFFFFF;
      border: 1px solid #E5E7EB;
      border-radius: 28px;
      padding: 44px 32px;
      width: 100%;
      max-width: 440px;
      box-shadow: 0 20px 45px -10px rgba(0, 0, 0, 0.07);
    }
    .icon-badge {
      width: 68px;
      height: 68px;
      border-radius: 34px;
      background: #ECFDF5;
      border: 2px solid #A7F3D0;
      color: #059669;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 32px;
      font-weight: 800;
      margin-bottom: 20px;
      box-shadow: 0 8px 20px rgba(16, 185, 129, 0.15);
    }
    h1 {
      font-size: 22px;
      margin: 0 0 10px;
      font-weight: 800;
      letter-spacing: -0.5px;
      color: #111827;
    }
    p {
      margin: 0 0 18px;
      font-size: 14px;
      color: #4B5563;
      line-height: 1.55;
    }
    .ref-chip {
      display: inline-block;
      background: #F3F4F6;
      border: 1px solid #E5E7EB;
      padding: 7px 16px;
      border-radius: 12px;
      font-family: monospace;
      font-size: 12px;
      color: #0F7644;
      font-weight: 700;
      margin-bottom: 24px;
      word-break: break-all;
    }
    .progress-bar-container {
      width: 100%;
      height: 5px;
      background: #E5E7EB;
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 24px;
    }
    .progress-bar {
      width: 100%;
      height: 100%;
      background: #0F7644;
      border-radius: 999px;
      animation: fillProgress 1.5s ease-in-out infinite;
    }
    @keyframes fillProgress {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(100%); }
    }
    .btn-return {
      display: block;
      width: 100%;
      background: #0F7644;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 14px;
      padding: 14px 20px;
      border-radius: 16px;
      text-decoration: none;
      transition: background 0.2s, transform 0.1s;
      margin-bottom: 16px;
      box-shadow: 0 4px 14px rgba(15, 118, 68, 0.25);
    }
    .btn-return:hover {
      background: #0B5B34;
    }
    .btn-return:active {
      transform: scale(0.98);
    }
    .alt-links {
      font-size: 12px;
      color: #6B7280;
      margin-top: 10px;
    }
    .alt-links a {
      color: #0F7644;
      text-decoration: none;
      font-weight: 600;
      margin: 0 4px;
    }
    .alt-links a:hover {
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon-badge">✓</div>
    <h1>Payment Completed</h1>
    <p>Your payment has been successfully processed by ${provider.toUpperCase()}. Redirecting you back to Go-Eat to confirm your order...</p>
    
    ${reference ? `<div class="ref-chip">Ref: ${reference}</div>` : ''}

    <div class="progress-bar-container">
      <div class="progress-bar"></div>
    </div>

    <a href="${targetRedirectUrl}" class="btn-return">
      Return to Go-Eat Web App →
    </a>

    <div class="alt-links">
      <span>Web Link:</span><br>
      <a href="${goeatoneRedirectUrl}">goeatone.com</a>
    </div>
  </div>

  <script>
    // Automatic redirection
    const redirectUrl = "${targetRedirectUrl}";
    const orderId = "${orderId}";

    // Deep link attempt for mobile app webviews
    if (orderId && /mobile|android|iphone/i.test(navigator.userAgent)) {
      try {
        window.location.href = "goeat://order-tracking/" + orderId;
      } catch (e) {}
    }

    // Web browser redirection
    setTimeout(function() {
      window.location.replace(redirectUrl);
    }, 1200);
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html');
    res.status(200).send(html);
  });
}

export default new PaymentController();
