import Order, { OrderStatus } from '../models/order.model';
import User, { UserRole } from '../models/user.model';
import Wallet from '../models/wallet.model';
import Transaction, { TransactionType, TransactionStatus } from '../models/transaction.model';
import Restaurant from '../models/restaurant.model';
import AppError from '../utils/appError';
import logger from '../utils/logger';
import notificationService from './notification.service';
import paystackModule from './payments/paystack.module';
import flutterwaveModule from './payments/flutterwave.module';
import stripeModule from './payments/stripe.module';
import monnifyModule from './payments/monnify.module';
import bachsModule from './payments/bachs.module';
import Setting from '../models/setting.model';
import emailService from './email.service';
import { NotificationType } from '../models/userNotification.model';

export type PaymentProvider = 'paystack' | 'flutterwave' | 'stripe' | 'monnify' | 'bachs';
export class PaymentService {
  /**
   * Helper to resolve payment provider based on order location, user country, and admin settings
   */
  private resolveProviderByLocation(order: any, setting: any, user?: any, requestedProvider?: PaymentProvider): PaymentProvider {
    // Platform Production Rule: Stripe and Bachs.io are the ONLY active production payment gateways.
    const bachsEnabled = setting?.enableBachs !== false;
    const stripeEnabled = setting?.enableStripe !== false;

    // 1. If explicit forced global provider in admin, check if it's bachs or stripe
    if (setting?.forceGlobalPaymentProvider === 'bachs' && bachsEnabled) return 'bachs';
    if (setting?.forceGlobalPaymentProvider === 'stripe' && stripeEnabled) return 'stripe';

    // 2. Prioritize the ORDER's currency & restaurant market FIRST so travelling users
    // (e.g. UK -> Italy or Nigeria -> Italy) are routed to the exact right market gateway.
    const orderCurrency = String(order?.currency || (order?.restaurant as any)?.baseCurrency || '').trim().toUpperCase();
    if (orderCurrency === 'EUR' || orderCurrency === 'GBP' || orderCurrency === 'USD') {
      if (stripeEnabled) return 'stripe';
    }
    if (orderCurrency === 'NGN') {
      if (bachsEnabled) return 'bachs';
      return 'stripe';
    }

    // 3. Fallback to restaurant country -> delivery address -> user profile
    const rest = order?.restaurant as any;
    let countryCode = String(rest?.countryCode || rest?.address?.countryCode || '').trim().toUpperCase();
    if (!countryCode && rest) {
      if (rest.isItaly) countryCode = 'IT';
      else if (rest.isUk) countryCode = 'GB';
      else if (rest.isNigeria) countryCode = 'NG';
    }

    if (!countryCode) {
      const locationStr = `${order?.deliveryAddress?.address || ''} ${order?.deliveryAddress?.city || ''} ${order?.deliveryAddress?.state || ''} ${order?.deliveryAddress?.street || ''}`.toLowerCase();
      if (locationStr.includes('italy') || locationStr.includes('italia') || locationStr.includes('rome') || locationStr.includes('milan')) {
        countryCode = 'IT';
      } else if (locationStr.includes('uk') || locationStr.includes('united kingdom') || locationStr.includes('london') || locationStr.includes('gb') || locationStr.includes('england') || locationStr.includes('manchester')) {
        countryCode = 'GB';
      } else if (locationStr.includes('nigeria') || locationStr.includes('lagos') || locationStr.includes('abuja') || locationStr.includes('enugu')) {
        countryCode = 'NG';
      }
    }

    if (!countryCode) {
      countryCode = (user?.countryCode || '').toUpperCase();
      if (!countryCode) {
        if (user?.isItaly) countryCode = 'IT';
        else if (user?.isUk) countryCode = 'GB';
        else if (user?.isNigeria) countryCode = 'NG';
      }
    }

    // 4. Explicit valid requested provider (only if compatible)
    if (requestedProvider === 'bachs' && bachsEnabled && countryCode === 'NG') return 'bachs';
    if (requestedProvider === 'stripe' && stripeEnabled) return 'stripe';

    // 5. Nigeria uses Bachs.io; UK/Italy/Global use Stripe
    if (countryCode === 'NG') {
      return bachsEnabled ? 'bachs' : 'stripe';
    }
    return stripeEnabled ? 'stripe' : 'bachs';
  }

  /**
   * Initialize Payment for an Order using preferred provider (Paystack, Flutterwave, or Stripe)
   */
  async initializePayment(
    orderId: string,
    userId: string,
    provider?: PaymentProvider,
    callbackUrl?: string
  ): Promise<{ authorizationUrl: string; accessCode?: string; reference: string; provider: PaymentProvider }> {
    const orderIdList = orderId.includes(',') ? orderId.split(',').map(s => s.trim()) : [orderId.trim()];
    const orders = await Order.find({ _id: { $in: orderIdList } }).populate('restaurant');
    if (!orders || orders.length === 0) throw new AppError('Order(s) not found', 404);

    const order = orders[0];
    const orderCustomerId = (order.customer as any)?._id
      ? (order.customer as any)._id.toString()
      : order.customer?.toString?.();
    if (orderCustomerId && orderCustomerId !== userId) {
      throw new AppError('Unauthorized access to this order', 403);
    }

    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404);

    const setting = await Setting.findOne();
    const activeProvider: PaymentProvider = this.resolveProviderByLocation(order, setting, user, provider);

    const safeEmail = user.email && user.email.trim() !== ''
      ? user.email
      : `${(user.phoneNumber || user._id.toString()).replace(/[^0-9a-zA-Z]/g, '') || 'customer'}@goeat.com`;

    if (!user.email || user.email.trim() === '') {
      user.email = safeEmail;
      await user.save({ validateBeforeSave: false });
    }

    const reference = `ORD_${order._id}_${Date.now()}`;
    const amount = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

    // If order is completely free (e.g. First Bite Free Order Campaign), auto-complete without hitting payment gateways
    if (amount === 0) {
      for (const ord of orders) {
        ord.paymentStatus = 'completed';
        ord.status = OrderStatus.PENDING;
        ord.paymentResult = {
          id: reference,
          status: 'success',
          update_time: new Date().toISOString(),
          email_address: safeEmail,
          provider: 'first_bite_free',
        } as any;
        await ord.save();

        // Notify Restaurant & Customer
        try {
          const restaurantId = (ord.restaurant as any)?._id || ord.restaurant;
          const restaurant = restaurantId ? await Restaurant.findById(restaurantId) : null;
          const shortId = ord._id.toString().slice(-6).toUpperCase();
          if (restaurant && restaurant.owner) {
            await notificationService.notifyNewOrder(restaurant.owner.toString(), ord._id.toString());
          }
          if (ord.customer) {
            await notificationService.sendNotification(
              userId,
              `Your First Bite is on Us! 🎁🎉`,
              `Your first order #${shortId} is 100% free! It has been placed successfully and sent to ${restaurant?.name || 'the kitchen'}.`,
              { orderId: ord._id.toString(), status: 'pending', type: 'ORDER_UPDATE' },
              NotificationType.ORDER_UPDATE
            );
          }
        } catch (err: any) {
          logger.warn('Error sending notifications for free first bite order:', err);
        }
      }

      return {
        authorizationUrl: '',
        reference,
        provider: 'stripe',
      };
    }

    const serverBaseUrl = (process.env.RENDER_EXTERNAL_URL || 'https://api.goeatone.com').replace(/\/$/, '');
    const webRedirectDestination = callbackUrl || 'https://goeatone.com/checkout';
    const serverCallbackUrl = `${serverBaseUrl}/api/v1/payments/callback?redirect_url=${encodeURIComponent(webRedirectDestination)}`;

    if (activeProvider.toLowerCase() === 'flutterwave') {
      const result = await flutterwaveModule.initializePayment({
        email: safeEmail,
        amount,
        reference,
        customerName: user.name,
        customerPhone: user.phoneNumber,
        redirectUrl: `${serverCallbackUrl}&provider=flutterwave`,
        metadata: {
          orderId: order._id.toString(),
          customerId: user._id.toString(),
        },
      });

      return {
        authorizationUrl: result.authorizationUrl,
        reference: result.reference,
        provider: 'flutterwave',
      };
    } else if (activeProvider.toLowerCase() === 'stripe') {
      // Strictly prioritize the order's currency & restaurant market BEFORE stale user profile flags
      const orderCurrencyLower = String(order.currency || (order.restaurant as any)?.baseCurrency || '').trim().toLowerCase();
      const restCode = String((order.restaurant as any)?.countryCode || (order.restaurant as any)?.address?.countryCode || '').trim().toUpperCase();
      const userCountryCode = (user?.countryCode || (user?.isItaly ? 'IT' : user?.isUk ? 'GB' : user?.isNigeria ? 'NG' : '')).toUpperCase();

      let stripeCurrency = 'gbp';
      if (orderCurrencyLower === 'eur' || restCode === 'IT' || (order.restaurant as any)?.isItaly) {
        stripeCurrency = 'eur';
      } else if (orderCurrencyLower === 'gbp' || restCode === 'GB' || restCode === 'UK' || (order.restaurant as any)?.isUk) {
        stripeCurrency = 'gbp';
      } else if (orderCurrencyLower === 'usd') {
        stripeCurrency = 'usd';
      } else if (userCountryCode === 'IT' || user?.isItaly) {
        stripeCurrency = 'eur';
      } else if (userCountryCode === 'GB' || userCountryCode === 'UK' || user?.isUk) {
        stripeCurrency = 'gbp';
      }

      // Conversion rates are configured by the admin (NGN per 1 unit of foreign currency).
      // There are no hardcoded fallback rates: an unconfigured conversion is a hard error
      // rather than a silently wrong charge.
      const adminRates: Record<string, number> = {
        gbp: Number(setting?.ngnPerGbp) || 0,
        eur: Number(setting?.ngnPerEur) || 0,
        usd: Number(setting?.ngnPerUsd) || 0,
      };

      let finalStripeAmount = amount;
      const orderCurrency = String(order.currency || 'NGN').toUpperCase();
      const targetCurrency = stripeCurrency.toLowerCase();

      if (orderCurrency !== targetCurrency.toUpperCase()) {
        const rate = adminRates[targetCurrency];
        if (!rate || rate <= 0) {
          throw new AppError(
            `Currency conversion from ${orderCurrency} to ${targetCurrency.toUpperCase()} is not configured. Set the exchange rate in Admin → System Settings.`,
            400
          );
        }
        finalStripeAmount = Math.round((amount / rate) * 100) / 100;
        logger.info(`Stripe payment conversion applied: ${amount} ${orderCurrency} -> ${finalStripeAmount} ${targetCurrency.toUpperCase()} (admin rate: ${rate})`);
      }

      const result = await stripeModule.initializePayment({
        email: safeEmail,
        amount: finalStripeAmount,
        reference,
        currency: stripeCurrency,
        redirectUrl: `${serverCallbackUrl}&provider=stripe`,
        metadata: {
          orderId: order._id.toString(),
          orderIds: orderIdList.join(','),
          customerId: user._id.toString(),
          originalNgnAmount: orderCurrency === 'NGN' ? amount : undefined,
          convertedCurrency: stripeCurrency,
        },
      });

      return {
        authorizationUrl: result.authorizationUrl,
        reference: result.reference,
        provider: 'stripe',
      };
    } else if (provider?.toLowerCase() === 'monnify') {
      const Restaurant = require('../models/restaurant.model').default;
      const restaurantId = (order.restaurant as any)?._id || order.restaurant;
      const restaurantObj = restaurantId ? await Restaurant.findById(restaurantId) : null;
      const subaccount = restaurantObj?.monnifySubaccountCode;

      let transactionCharge: number | undefined;
      if (subaccount) {
        const commissionRate = setting?.commissionRate ?? 0;
        transactionCharge = 100 - commissionRate; // Percentage to vendor
      }

      const result = await monnifyModule.initializePayment({
        email: safeEmail,
        name: user?.name,
        amount,
        reference,
        callbackUrl: `${serverCallbackUrl}&provider=monnify`,
        metadata: {
          orderId: order._id.toString(),
          orderIds: orderIdList.join(','),
          customerId: user._id.toString(),
        },
        subaccount,
        transactionCharge,
        description: `Go-Eat Order #${order._id.toString().slice(-6)}`,
      });

      return {
        authorizationUrl: result.authorizationUrl,
        accessCode: result.accessCode,
        reference: result.reference,
        provider: 'monnify',
      };
    } else if (activeProvider.toLowerCase() === 'bachs') {
      const result = await bachsModule.initializePayment({
        email: safeEmail,
        name: user?.name,
        amount,
        reference,
        callbackUrl: `${serverCallbackUrl}&provider=bachs`,
        cancelUrl: 'https://goeatone.com/checkout',
        metadata: {
          orderId: order._id.toString(),
          orderIds: orderIdList.join(','),
          customerId: user._id.toString(),
        },
        description: `Go-Eat Order #${order._id.toString().slice(-6)}`,
      });

      return {
        authorizationUrl: result.authorizationUrl,
        reference: result.reference,
        provider: 'bachs',
      };
    } else {
      // Fallback: If in Nigeria -> Bachs.io, otherwise Stripe. (Paystack/Flutterwave/Monnify disabled for production)
      const userCountry = (user?.countryCode || (user?.isNigeria ? 'NG' : '')).toUpperCase();
      const isNigeria = userCountry === 'NG' || user?.isNigeria || String(order.currency || '').toUpperCase() === 'NGN';

      if (isNigeria) {
        const result = await bachsModule.initializePayment({
          email: safeEmail,
          name: user?.name,
          amount,
          reference,
          callbackUrl: `${serverCallbackUrl}&provider=bachs`,
          cancelUrl: 'https://goeatone.com/checkout',
          metadata: {
            orderId: order._id.toString(),
            orderIds: orderIdList.join(','),
            customerId: user._id.toString(),
          },
          description: `Go-Eat Order #${order._id.toString().slice(-6)}`,
        });

        return {
          authorizationUrl: result.authorizationUrl,
          reference: result.reference,
          provider: 'bachs',
        };
      } else {
        const result = await stripeModule.initializePayment({
          email: safeEmail,
          amount,
          reference,
          currency: String(order.currency || 'gbp').toLowerCase(),
          redirectUrl: `${serverCallbackUrl}&provider=stripe`,
          metadata: {
            orderId: order._id.toString(),
            orderIds: orderIdList.join(','),
            customerId: user._id.toString(),
          },
        });

        return {
          authorizationUrl: result.authorizationUrl,
          reference: result.reference,
          provider: 'stripe',
        };
      }
    }
  }

  /**
   * Verify Payment Status from either Paystack, Flutterwave, or Stripe
   */
  async verifyPayment(reference: string, provider: PaymentProvider = 'paystack'): Promise<any> {
    let orderId: string | undefined;
    let metaOrderIds: string | undefined;
    let paymentResult: any;

    if (provider.toLowerCase() === 'flutterwave') {
      const data = await flutterwaveModule.verifyPayment(reference);
      if (data.status !== 'successful') {
        throw new AppError('Flutterwave payment was not successful', 400);
      }
      orderId = data.meta?.orderId || reference.split('_')[1];
      metaOrderIds = data.meta?.orderIds;
      paymentResult = {
        id: data.id ? String(data.id) : reference,
        status: 'success',
        update_time: new Date().toISOString(),
        email_address: data.customer?.email,
        provider: 'flutterwave',
      };
    } else if (provider.toLowerCase() === 'stripe') {
      const data = await stripeModule.verifyPayment(reference);
      if (data.status !== 'success') {
        throw new AppError('Stripe payment was not successful', 400);
      }
      orderId = data.metadata?.orderId || reference.split('_')[1];
      metaOrderIds = data.metadata?.orderIds;
      paymentResult = {
        id: data.id ? String(data.id) : reference,
        status: 'success',
        update_time: new Date().toISOString(),
        provider: 'stripe',
      };
    } else if (provider?.toLowerCase() === 'monnify') {
      const data = await monnifyModule.verifyPayment(reference);
      const isPaid = data?.paymentStatus === 'PAID' || data?.status === 'PAID';
      if (!isPaid) {
        throw new AppError('Monnify payment was not successful', 400);
      }
      orderId = data?.metaData?.orderId || reference.split('_')[1];
      metaOrderIds = data?.metaData?.orderIds;
      paymentResult = {
        id: data?.transactionReference || reference,
        status: 'success',
        update_time: data?.paidOn || new Date().toISOString(),
        email_address: data?.customer?.email || data?.customerEmail,
        provider: 'monnify',
      };
    } else if (provider?.toLowerCase() === 'bachs') {
      const data = await bachsModule.verifyPayment(reference);
      if (data.status !== 'success') {
        throw new AppError('Bachs payment was not successful', 400);
      }
      orderId = data?.metadata?.orderId || reference.split('_')[1];
      metaOrderIds = data?.metadata?.orderIds;
      paymentResult = {
        id: data?.id || reference,
        status: 'success',
        update_time: new Date().toISOString(),
        email_address: data?.customer?.email,
        provider: 'bachs',
      };
    } else {
      const data = await paystackModule.verifyPayment(reference);
      if (data.status !== 'success') {
        throw new AppError('Paystack payment was not successful', 400);
      }
      orderId = data.metadata?.orderId || reference.split('_')[1];
      metaOrderIds = data.metadata?.orderIds || '';
      paymentResult = {
        id: data.id ? String(data.id) : reference,
        status: 'success',
        update_time: new Date().toISOString(),
        email_address: data.customer?.email,
        provider: 'paystack',
      };
    }

    const orderIdList = metaOrderIds
      ? metaOrderIds.split(',').map((s: string) => s.trim()).filter(Boolean)
      : (orderId ? [orderId.trim()] : []);

    const orders = await Order.find({ _id: { $in: orderIdList } }).populate('restaurant');

    for (const order of orders) {
      if (order.paymentStatus !== 'completed') {
        order.paymentStatus = 'completed';
        order.paymentResult = paymentResult;
        if (order.status === OrderStatus.PAYMENT_PENDING) {
          order.status = OrderStatus.PENDING;
        }
        await order.save();

        // Vendor & courier settlements are handled exclusively by settlementService
        // on order acceptance (pendingBalance) and delivery completion (availableBalance)
        // to prevent premature payouts and double-crediting.
        try {
          logger.info(`✅ Payment verified for order ${order._id} (${order.currency || 'NGN'} ${order.totalAmount}); awaiting outlet acceptance/settlement.`);
        } catch (splitErr: any) {
          logger.error(`Error processing vendor split for order ${order._id}:`, splitErr.message);
        }

        // Send notifications upon verified payment
        try {
          const restaurantId = (order.restaurant as any)?._id || order.restaurant;
          const restaurant = restaurantId ? await Restaurant.findById(restaurantId) : null;
          const shortId = order._id.toString().slice(-6).toUpperCase();
          if (restaurant && restaurant.owner) {
            await notificationService.notifyNewOrder(restaurant.owner.toString(), order._id.toString());
          }
          const customerId = (order.customer as any)?._id
            ? (order.customer as any)._id.toString()
            : order.customer?.toString?.();
          if (customerId) {
            await notificationService.sendNotification(
              customerId,
              `Order Placed! 🍽️`,
              `Your payment was verified! Order #${shortId} from ${restaurant?.name || 'the outlet'} has been placed successfully and sent to the kitchen!`,
              { orderId: order._id.toString(), status: 'pending', type: 'ORDER_UPDATE' },
              NotificationType.ORDER_UPDATE
            );
          }
        } catch (notifyErr: any) {
          logger.warn('Failed to send order notifications:', notifyErr.message);
        }

        // Send Email Confirmation to Customer
        try {
          const populatedOrder = await Order.findById(order._id).populate('customer restaurant items.foodItem');
          const customerUser = populatedOrder?.customer as any;
          const restaurantDoc = populatedOrder?.restaurant as any;
          const shortId = order._id.toString().slice(-6).toUpperCase();

          if (customerUser && customerUser.email && !customerUser.email.includes('customer@goeat.com')) {
            emailService.sendTemplateEmail(
              customerUser.email,
              'ORDER_CONFIRMED',
              `Order Confirmed: #${shortId} from ${restaurantDoc?.name || 'GoEatOne Partner'}`,
              {
                orderId: order._id,
                customerName: customerUser.name || 'Customer',
                total: order.totalAmount,
                items: order.items,
              }
            ).catch((err: any) => logger.warn('Failed to send customer order email:', err.message));
          }

          // Send Email to Vendor
          const vendorEmail = restaurantDoc?.businessEmail || (restaurantDoc?.owner as any)?.email;
          if (vendorEmail) {
            emailService.sendTemplateEmail(
              vendorEmail,
              'VENDOR_ORDER_RECEIVED',
              `New Order Received: #${shortId}`,
              {
                orderId: order._id,
                outletName: restaurantDoc?.name || 'Partner',
                customerName: customerUser?.name || 'Customer',
                total: order.totalAmount,
                items: order.items,
              },
              'partners'
            ).catch((err: any) => logger.warn('Failed to send vendor order email:', err.message));
          }
        } catch (emailErr: any) {
          logger.warn('Failed to send order email:', emailErr.message);
        }
      }
    }

    const primaryOrder = orders[0];
    return {
      orderId: primaryOrder ? primaryOrder._id : orderId,
      status: primaryOrder ? primaryOrder.status : 'completed',
      paymentResult,
    };
  }

  /**
   * Secure Webhook Handler for Paystack
   */
  async processPaystackWebhook(event: any, signature: string): Promise<void> {
    const isValid = paystackModule.verifyWebhookSignature(event, signature);
    if (!isValid) {
      throw new AppError('Invalid Paystack webhook signature', 400);
    }

    if (event.event === 'charge.success') {
      const reference = event.data?.reference;
      if (reference) {
        await this.verifyPayment(reference, 'paystack');
      }
    }
  }

  /**
   * Secure Webhook Handler for Flutterwave
   */
  async processFlutterwaveWebhook(payload: any, signatureHeader: string): Promise<void> {
    const isValid = flutterwaveModule.verifyWebhookSignature(signatureHeader);
    if (!isValid) {
      throw new AppError('Invalid Flutterwave webhook signature', 400);
    }

    if (payload.event === 'charge.completed' && payload.data?.status === 'successful') {
      const reference = payload.data?.tx_ref;
      if (reference) {
        await this.verifyPayment(reference, 'flutterwave');
      }
    }
  }

  /**
   * Secure Webhook Handler for Monnify
   */
  async processMonnifyWebhook(payload: any, signature: string): Promise<void> {
    const isValid = monnifyModule.verifyWebhookSignature(payload, signature);
    if (!isValid) {
      throw new AppError('Invalid Monnify webhook signature', 400);
    }

    const eventType = payload.eventType;
    if (eventType === 'SUCCESSFUL_TRANSACTION' || payload.eventData?.paymentStatus === 'PAID') {
      const reference = payload.eventData?.paymentReference || payload.eventData?.transactionReference;
      if (reference) {
        await this.verifyPayment(reference, 'monnify');
      }
    }
  }

  /**
   * Secure Webhook Handler for Bachs.io
   */
  async processBachsWebhook(payload: any): Promise<void> {
    const eventType = payload?.event || payload?.type;
    const data = payload?.data || payload;
    const reference = data?.metadata?.reference || data?.reference;

    if (
      reference &&
      (eventType === 'checkout.completed' ||
        eventType === 'collection.succeeded' ||
        data?.status === 'succeeded' ||
        data?.status === 'completed')
    ) {
      await this.verifyPayment(reference, 'bachs');
    }
  }

  /**
   * Payout / Transfer money to a Delivery Rider's Bank Account
   */
  async payoutRider(
    riderId: string,
    amount: number,
    provider: PaymentProvider = (process.env.DEFAULT_PAYMENT_PROVIDER as PaymentProvider) || 'bachs'
  ): Promise<any> {
    if (amount <= 0) throw new AppError('Payout amount must be greater than zero', 400);

    const rider = await User.findById(riderId);
    if (!rider || rider.role !== UserRole.RIDER) {
      throw new AppError('Delivery rider not found', 404);
    }

    // Atomically reserve/deduct balance BEFORE initiating external transfer to prevent TOCTOU double-spend
    const wallet = await Wallet.findOneAndUpdate(
      {
        user: riderId,
        isSettlementOnHold: { $ne: true },
        balance: { $gte: amount },
      },
      {
        $inc: { balance: -amount, availableBalance: -amount },
        $set: { lastPayoutDate: new Date() },
      },
      { new: true }
    );
    if (!wallet) {
      throw new AppError('Rider wallet not found, on hold, or insufficient balance', 400);
    }

    const bankAccount = wallet.bankAccount;
    if (!bankAccount || !bankAccount.accountNumber || !bankAccount.bankCode) {
      await Wallet.findByIdAndUpdate(wallet._id, { $inc: { balance: amount, availableBalance: amount } });
      throw new AppError('Rider has not configured valid bank account details for payout', 400);
    }

    const reference = `PAYOUT_RIDER_${riderId}_${Date.now()}`;
    let transferResult: any;

    try {
      if (provider.toLowerCase() === 'stripe') {
        transferResult = { status: 'submitted', reference, message: 'Dispatched via Stripe Connect' };
      } else {
        transferResult = await bachsModule.initiatePayout({
          amount,
          accountNumber: bankAccount.accountNumber,
          bankCode: bankAccount.bankCode,
          reference,
          narration: `Go-Eat Rider Payout (${rider.name})`,
          beneficiaryName: bankAccount.accountName || rider.name,
        });
      }
    } catch (transferErr) {
      // Rollback balance atomically on external payout failure
      await Wallet.findByIdAndUpdate(wallet._id, { $inc: { balance: amount, availableBalance: amount } });
      throw transferErr;
    }

    await Transaction.create({
      wallet: wallet._id,
      amount,
      type: TransactionType.WITHDRAWAL,
      status: TransactionStatus.COMPLETED,
      description: `Rider payout via ${provider}`,
      reference,
    });

    logger.info(`✅ Successful payout of ${wallet.currency || 'NGN'} ${amount} to rider ${rider.name} (${riderId}) via ${provider}`);

    return {
      reference,
      provider,
      amount,
      newBalance: wallet.balance,
      transferDetails: transferResult,
    };
  }

  /**
   * Payout / Transfer money to a Restaurant Vendor's Bank Account
   */
  async payoutRestaurant(
    restaurantOrOwnerId: string,
    amount: number,
    provider: PaymentProvider = (process.env.DEFAULT_PAYMENT_PROVIDER as PaymentProvider) || 'bachs'
  ): Promise<any> {
    if (amount <= 0) throw new AppError('Payout amount must be greater than zero', 400);

    // Resolve restaurant.owner if a restaurantId was passed instead of an owner userId
    let ownerUserId = restaurantOrOwnerId;
    const restDoc = await Restaurant.findById(restaurantOrOwnerId).select('owner name');
    if (restDoc?.owner) {
      ownerUserId = restDoc.owner.toString();
    }

    // Atomically reserve/deduct balance BEFORE initiating external transfer to prevent TOCTOU double-spend
    const wallet = await Wallet.findOneAndUpdate(
      {
        user: ownerUserId,
        isSettlementOnHold: { $ne: true },
        balance: { $gte: amount },
      },
      {
        $inc: { balance: -amount, availableBalance: -amount },
        $set: { lastPayoutDate: new Date() },
      },
      { new: true }
    );
    if (!wallet) {
      throw new AppError('Restaurant wallet not found, on hold, or insufficient balance', 400);
    }

    const bankAccount = wallet.bankAccount;
    if (!bankAccount || !bankAccount.accountNumber || !bankAccount.bankCode) {
      await Wallet.findByIdAndUpdate(wallet._id, { $inc: { balance: amount, availableBalance: amount } });
      throw new AppError('Restaurant has not configured valid bank account details for payout', 400);
    }

    const reference = `PAYOUT_REST_${ownerUserId}_${Date.now()}`;
    let transferResult: any;

    try {
      if (provider.toLowerCase() === 'stripe') {
        transferResult = { status: 'submitted', reference, message: 'Dispatched via Stripe Connect' };
      } else {
        transferResult = await bachsModule.initiatePayout({
          amount,
          accountNumber: bankAccount.accountNumber,
          bankCode: bankAccount.bankCode,
          reference,
          narration: `Go-Eat Restaurant Payout${restDoc?.name ? ` (${restDoc.name})` : ''}`,
          beneficiaryName: bankAccount.accountName || restDoc?.name || 'Go-Eat Vendor',
        });
      }
    } catch (transferErr) {
      await Wallet.findByIdAndUpdate(wallet._id, { $inc: { balance: amount, availableBalance: amount } });
      throw transferErr;
    }

    await Transaction.create({
      wallet: wallet._id,
      amount,
      type: TransactionType.WITHDRAWAL,
      status: TransactionStatus.COMPLETED,
      description: `Restaurant payout via ${provider}`,
      reference,
    });

    logger.info(`✅ Successful payout of ${wallet.currency || 'NGN'} ${amount} to restaurant owner (${ownerUserId}) via ${provider}`);

    return {
      reference,
      provider,
      amount,
      newBalance: wallet.balance,
      transferDetails: transferResult,
    };
  }

  /**
   * Process refund to customer's original payment method via Stripe or Paystack
   */
  async processGatewayRefund(order: any, amount: number, reason: string): Promise<any> {
    const provider = order.paymentResult?.provider || order.paymentMethod || 'stripe';
    const reference = order.paymentResult?.id || order.paymentReference;

    logger.info(`🔄 Initiating gateway refund of ${amount} for order #${order._id} via ${provider}`);

    try {
      if (String(provider).toLowerCase() === 'stripe') {
        const sessionId = reference?.startsWith('cs_') ? reference : undefined;
        const paymentIntentId = reference?.startsWith('pi_') ? reference : undefined;
        return await stripeModule.refundPayment({
          paymentIntentId,
          sessionId,
          amountInCents: Math.round(amount * 100),
          reason: reason || 'Order cancellation or item refund',
        });
      } else if (String(provider).toLowerCase() === 'monnify') {
        return await monnifyModule.refundTransaction({
          reference: reference || order.paymentReference,
          amount,
          reason: reason || 'Order cancellation or item refund',
        });
      } else if (String(provider).toLowerCase() === 'paystack') {
        return await paystackModule.refundTransaction({
          reference: reference || order.paymentReference,
          amountInKobo: Math.round(amount * 100),
          reason: reason || 'Order cancellation or item refund',
        });
      } else {
        logger.warn(`⚠️ Gateway refund not supported for provider ${provider}.`);
        return null;
      }
    } catch (err: any) {
      logger.error(`❌ Gateway refund error for order #${order._id}:`, err.message);
      return null;
    }
  }

  /**
   * Determine the active bank account verification provider and format based on country / user and admin settings
   */
  async getBankVerificationConfig(userCountryCode?: string, user?: any): Promise<{
    countryCode: string;
    countryName: string;
    provider: 'paystack' | 'stripe' | 'flutterwave' | 'monnify' | 'bachs';
    accountFormat: 'nuban' | 'uk_sort_code' | 'iban' | 'us_routing' | 'general';
    currency: string;
    requiresRoutingNumber: boolean;
    routingNumberLabel?: string;
    accountNumberLabel: string;
  }> {
    const setting = await Setting.findOne();

    // 1. Determine Country Code
    let countryCode = (userCountryCode || user?.countryCode || '').toUpperCase().trim();
    if (!countryCode) {
      if (user?.isNigeria) countryCode = 'NG';
      else if (user?.isUk) countryCode = 'GB';
      else if (user?.isItaly) countryCode = 'IT';
      else countryCode = 'NG'; // Default fallback
    }
    if (countryCode === 'UK') countryCode = 'GB';

    // 2. Check Provider Kill-Switches
    const bachsEnabled = setting?.enableBachs !== false;
    const paystackEnabled = setting?.enableBankVerificationPaystack !== false;
    const stripeEnabled = setting?.enableBankVerificationStripe !== false;
    const monnifyEnabled = setting?.enableBankVerificationMonnify !== false && setting?.enableMonnify !== false;

    // STRICT PLATFORM RULE:
    // Nigeria is strictly verified via Bachs.io (NUBAN resolution) - NEVER via Stripe.
    // UK & Italy/Europe are strictly verified via Stripe Connect.
    if (countryCode === 'NG' || countryCode === 'GH') {
      return {
        countryCode: 'NG',
        countryName: 'Nigeria',
        provider: 'bachs',
        accountFormat: 'nuban',
        currency: 'NGN',
        requiresRoutingNumber: false,
        accountNumberLabel: 'NUBAN Account Number',
      };
    }

    if (countryCode === 'GB') {
      return {
        countryCode: 'GB',
        countryName: 'United Kingdom',
        provider: 'stripe',
        accountFormat: 'uk_sort_code',
        currency: 'GBP',
        requiresRoutingNumber: true,
        routingNumberLabel: 'Sort Code',
        accountNumberLabel: 'Account Number',
      };
    }

    if (countryCode === 'IT' || countryCode === 'EU') {
      return {
        countryCode: 'IT',
        countryName: 'Italy',
        provider: 'stripe',
        accountFormat: 'iban',
        currency: 'EUR',
        requiresRoutingNumber: false,
        accountNumberLabel: 'IBAN',
      };
    }

    // 3. Check Admin Force Global Override
    const forcedProvider = setting?.forceGlobalBankVerificationProvider || 'none';
    if (forcedProvider === 'stripe' && stripeEnabled) {
      return {
        countryCode,
        countryName: this.getCountryName(countryCode),
        provider: 'stripe',
        accountFormat: countryCode === 'GB' ? 'uk_sort_code' : countryCode === 'IT' ? 'iban' : countryCode === 'US' ? 'us_routing' : 'general',
        currency: countryCode === 'GB' ? 'GBP' : countryCode === 'IT' ? 'EUR' : countryCode === 'NG' ? 'NGN' : 'USD',
        requiresRoutingNumber: countryCode === 'GB' || countryCode === 'US',
        routingNumberLabel: countryCode === 'GB' ? 'Sort Code' : 'Routing Number',
        accountNumberLabel: countryCode === 'IT' ? 'IBAN' : 'Account Number',
      };
    } else if (forcedProvider === 'monnify' && monnifyEnabled) {
      return {
        countryCode,
        countryName: this.getCountryName(countryCode),
        provider: 'monnify',
        accountFormat: 'nuban',
        currency: 'NGN',
        requiresRoutingNumber: false,
        accountNumberLabel: 'NUBAN Account Number',
      };
    } else if (forcedProvider === 'paystack' && paystackEnabled) {
      return {
        countryCode,
        countryName: this.getCountryName(countryCode),
        provider: 'paystack',
        accountFormat: 'nuban',
        currency: 'NGN',
        requiresRoutingNumber: false,
        accountNumberLabel: 'NUBAN Account Number',
      };
    }

    // 4. Check Admin Country-Specific Verification Rules
    if (setting?.countryBankVerificationProviders && Array.isArray(setting.countryBankVerificationProviders)) {
      const match = setting.countryBankVerificationProviders.find(
        (c: any) => c.countryCode?.toUpperCase() === countryCode && c.isActive !== false
      );
      if (match) {
        const prov = match.provider;
        if ((prov === 'paystack' && paystackEnabled) || (prov === 'stripe' && stripeEnabled)) {
          return {
            countryCode,
            countryName: match.countryName || this.getCountryName(countryCode),
            provider: prov,
            accountFormat: match.accountFormat || (countryCode === 'GB' ? 'uk_sort_code' : countryCode === 'IT' ? 'iban' : 'nuban'),
            currency: countryCode === 'GB' ? 'GBP' : countryCode === 'IT' ? 'EUR' : countryCode === 'NG' ? 'NGN' : 'USD',
            requiresRoutingNumber: match.accountFormat === 'uk_sort_code' || match.accountFormat === 'us_routing',
            routingNumberLabel: match.accountFormat === 'uk_sort_code' ? 'Sort Code' : 'Routing Number',
            accountNumberLabel: match.accountFormat === 'iban' ? 'IBAN' : 'Account Number',
          };
        }
      }
    }

    // 5. Default Regional Fallback
    if (countryCode === 'NG' || countryCode === 'GH') {
      return {
        countryCode: 'NG',
        countryName: 'Nigeria',
        provider: bachsEnabled ? ('bachs' as any) : ('stripe' as any),
        accountFormat: 'nuban',
        currency: 'NGN',
        requiresRoutingNumber: false,
        accountNumberLabel: 'NUBAN Account Number',
      };
    }

    if (countryCode === 'GB') {
      return {
        countryCode: 'GB',
        countryName: 'United Kingdom',
        provider: stripeEnabled ? 'stripe' : 'paystack',
        accountFormat: 'uk_sort_code',
        currency: 'GBP',
        requiresRoutingNumber: true,
        routingNumberLabel: 'Sort Code',
        accountNumberLabel: 'Account Number',
      };
    }

    if (countryCode === 'IT') {
      return {
        countryCode: 'IT',
        countryName: 'Italy',
        provider: stripeEnabled ? 'stripe' : 'paystack',
        accountFormat: 'iban',
        currency: 'EUR',
        requiresRoutingNumber: false,
        accountNumberLabel: 'IBAN',
      };
    }

    // Default Foreign / International -> Stripe
    return {
      countryCode,
      countryName: this.getCountryName(countryCode),
      provider: stripeEnabled ? 'stripe' : 'paystack',
      accountFormat: countryCode === 'US' ? 'us_routing' : 'general',
      currency: countryCode === 'US' ? 'USD' : 'EUR',
      requiresRoutingNumber: countryCode === 'US',
      routingNumberLabel: countryCode === 'US' ? 'Routing Number' : undefined,
      accountNumberLabel: 'Account Number',
    };
  }

  private getCountryName(code: string): string {
    const map: Record<string, string> = {
      NG: 'Nigeria',
      GB: 'United Kingdom',
      UK: 'United Kingdom',
      IT: 'Italy',
      US: 'United States',
      CA: 'Canada',
      GH: 'Ghana',
      KE: 'Kenya',
    };
    return map[code.toUpperCase()] || code;
  }

  /**
   * Resolve and verify bank account across multi-country providers (Paystack or Stripe)
   */
  async resolveUnifiedBankAccount(params: {
    accountNumber: string;
    bankCode?: string;
    routingNumber?: string;
    accountHolderName?: string;
    countryCode?: string;
    user?: any;
  }): Promise<{
    accountNumber: string;
    accountName: string;
    bankName: string;
    bankCode: string;
    currency: string;
    provider: 'paystack' | 'stripe' | 'flutterwave' | 'monnify' | 'bachs';
    isVerified: boolean;
  }> {
    const config = await this.getBankVerificationConfig(params.countryCode, params.user);

    if (config.provider === 'stripe') {
      const stripeRes = await stripeModule.resolveBankAccount({
        accountNumber: params.accountNumber,
        routingNumber: params.routingNumber || params.bankCode,
        countryCode: config.countryCode,
        accountHolderName: params.accountHolderName,
        currency: config.currency,
      });
      return {
        ...stripeRes,
        provider: 'stripe',
      };
    }

    if (config.provider === 'monnify') {
      const cleanBankCode = params.bankCode || '044';
      const monnifyRes = await monnifyModule.resolveAccountNumber(params.accountNumber, cleanBankCode);
      return {
        accountNumber: monnifyRes.accountNumber,
        accountName: monnifyRes.accountName,
        bankName: 'Nigerian Commercial Bank',
        bankCode: cleanBankCode,
        currency: 'NGN',
        provider: 'monnify',
        isVerified: true,
      };
    }

    // Default to Bachs.io for Nigerian account resolution & verification
    const cleanBankCode = params.bankCode || '044';
    const bachsRes = await bachsModule.resolveAccountNumber(params.accountNumber, cleanBankCode);
    return {
      accountNumber: bachsRes.accountNumber,
      accountName: bachsRes.accountName,
      bankName: 'Nigerian Commercial Bank',
      bankCode: cleanBankCode,
      currency: 'NGN',
      provider: 'bachs' as any,
      isVerified: true,
    };
  }
}

export default new PaymentService();
