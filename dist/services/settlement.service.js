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
const order_model_1 = require("../models/order.model");
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const wallet_model_1 = __importDefault(require("../models/wallet.model"));
const transaction_model_1 = __importStar(require("../models/transaction.model"));
const userNotification_model_1 = require("../models/userNotification.model");
const io_1 = require("../io");
const notification_service_1 = __importDefault(require("./notification.service"));
const logger_1 = __importDefault(require("../utils/logger"));
const payment_service_1 = __importDefault(require("./payment.service"));
const subscription_service_1 = require("./subscription.service");
class SettlementService {
    resolveOrderCurrencyMeta(order) {
        const orderCurrencyUpper = String(order.currency || '').trim().toUpperCase();
        if (orderCurrencyUpper === 'EUR')
            return { currency: 'EUR', symbol: '€', isNigeria: false };
        if (orderCurrencyUpper === 'GBP')
            return { currency: 'GBP', symbol: '£', isNigeria: false };
        if (orderCurrencyUpper === 'USD')
            return { currency: 'USD', symbol: '$', isNigeria: false };
        if (orderCurrencyUpper === 'NGN')
            return { currency: 'NGN', symbol: '₦', isNigeria: true };
        const rest = order.restaurant;
        const restBase = String(rest?.baseCurrency || '').trim().toUpperCase();
        if (restBase === 'EUR')
            return { currency: 'EUR', symbol: '€', isNigeria: false };
        if (restBase === 'GBP')
            return { currency: 'GBP', symbol: '£', isNigeria: false };
        if (restBase === 'USD')
            return { currency: 'USD', symbol: '$', isNigeria: false };
        if (restBase === 'NGN')
            return { currency: 'NGN', symbol: '₦', isNigeria: true };
        const restCode = String(rest?.countryCode || rest?.address?.countryCode || '').trim().toUpperCase();
        if (restCode === 'IT' || rest?.isItaly)
            return { currency: 'EUR', symbol: '€', isNigeria: false };
        if (restCode === 'GB' || restCode === 'UK' || rest?.isUk)
            return { currency: 'GBP', symbol: '£', isNigeria: false };
        return { currency: 'NGN', symbol: '₦', isNigeria: true };
    }
    /**
     * Calculate Outlet Net Settlement
     * Net Settlement = Gross Order Value - (Gross Order Value * Admin-Configured Commission Rate)
     */
    calculateOutletSettlement(order) {
        // For First Bite Free orders, the platform subsidizes the food cost, so gross food value is preserved
        const foodSubtotal = (order.items || []).reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
        const grossAmount = (order.isFirstBiteFreeOrder && foodSubtotal > 0)
            ? foodSubtotal
            : (order.grossAmount && order.grossAmount > 0 ? order.grossAmount : (order.totalAmount || 0));
        // Default commission is 0 unless explicitly configured by admin via subscription/platform settings
        const commissionRate = order.isFirstBiteFreeOrder ? 0 : (order.commissionRate ?? 0);
        const commissionAmount = Math.round(grossAmount * commissionRate * 100) / 100;
        const outletNetSettlement = Math.max(0, Math.round((grossAmount - commissionAmount) * 100) / 100);
        const courierEarnings = (order.courierEarnings && order.courierEarnings > 0)
            ? order.courierEarnings
            : ((order.deliveryFee || 0) + (order.tipAmount || 0));
        return {
            grossAmount,
            commissionRate,
            commissionAmount,
            outletNetSettlement,
            courierEarnings,
        };
    }
    /**
     * When an outlet accepts an order:
     * Calculate financial breakdown and log expected proceeds in outlet's pending balance.
     */
    async processOrderAccepted(order) {
        try {
            const breakdown = this.calculateOutletSettlement(order);
            const restaurantId = order.restaurant?._id || order.restaurant;
            // Dynamically calculate commission from active subscription plan (PAYG, Plus, Unlimited, Founding Partner)
            if (!order.isFirstBiteFreeOrder && restaurantId) {
                try {
                    const subCalc = await subscription_service_1.SubscriptionService.calculateOrderCommission(restaurantId, breakdown.grossAmount, 0, breakdown.commissionRate);
                    breakdown.commissionRate = subCalc.effectiveCommissionRate;
                    breakdown.commissionAmount = Math.round(subCalc.totalCommissionCharged * 100) / 100;
                    breakdown.outletNetSettlement = Math.max(0, Math.round((breakdown.grossAmount - breakdown.commissionAmount) * 100) / 100);
                }
                catch (subErr) {
                    logger_1.default.warn('Subscription commission calculation fallback to standard rate:', subErr);
                }
            }
            order.grossAmount = breakdown.grossAmount;
            order.commissionRate = breakdown.commissionRate;
            order.commissionAmount = breakdown.commissionAmount;
            order.outletNetSettlement = breakdown.outletNetSettlement;
            order.courierEarnings = breakdown.courierEarnings;
            await order.save();
            const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
            if (restaurant && restaurant.owner) {
                let wallet = await wallet_model_1.default.findOne({ user: restaurant.owner });
                if (!wallet) {
                    wallet = await wallet_model_1.default.create({ user: restaurant.owner });
                }
                wallet.pendingBalance += breakdown.outletNetSettlement;
                await wallet.save();
                logger_1.default.info(`💰 Logged pending settlement of ${breakdown.outletNetSettlement} for outlet owner ${restaurant.owner}`);
            }
        }
        catch (err) {
            logger_1.default.error('❌ Error processing order accepted settlement:', err);
        }
    }
    /**
     * When a courier accepts/is assigned to an order:
     * Log estimated courier earnings in courier's pending balance.
     */
    async processCourierAssigned(order, riderId) {
        try {
            const earnings = (order.deliveryFee || 0) + (order.tipAmount || 0);
            let wallet = await wallet_model_1.default.findOne({ user: riderId });
            if (!wallet) {
                wallet = await wallet_model_1.default.create({ user: riderId });
            }
            wallet.pendingBalance += earnings;
            await wallet.save();
            logger_1.default.info(`🚴 Logged pending delivery earnings of ${earnings} for rider ${riderId}`);
        }
        catch (err) {
            logger_1.default.error('❌ Error processing courier assigned settlement:', err);
        }
    }
    /**
     * When an order is completed/delivered:
     * Transfer outlet net settlement from pending balance to available balance (deducting 15% commission).
     * Transfer courier earnings from pending balance to available balance.
     */
    async processOrderCompleted(order) {
        try {
            const breakdown = this.calculateOutletSettlement(order);
            const restaurantId = order.restaurant?._id || order.restaurant;
            const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
            const shortId = order._id.toString().substring(0, 6).toUpperCase();
            // 1. Process Outlet Settlement
            const existingOutletTx = await transaction_model_1.default.findOne({
                reference: order._id.toString(),
                type: transaction_model_1.TransactionType.SETTLEMENT,
            });
            if (!existingOutletTx && restaurant && restaurant.owner) {
                let wallet = await wallet_model_1.default.findOne({ user: restaurant.owner });
                if (!wallet) {
                    wallet = await wallet_model_1.default.create({ user: restaurant.owner });
                }
                // Deduct from pending and add to available balance
                wallet.pendingBalance = Math.max(0, wallet.pendingBalance - breakdown.outletNetSettlement);
                wallet.balance += breakdown.outletNetSettlement;
                wallet.availableBalance += breakdown.outletNetSettlement;
                await wallet.save();
                // Create transaction records
                const currencyMeta = this.resolveOrderCurrencyMeta(order);
                const txDesc = order.isFirstBiteFreeOrder
                    ? `Net settlement for completed order #${shortId} (Platform Subsidized "First Bite" Free Order: ${currencyMeta.symbol}${breakdown.outletNetSettlement})`
                    : `Net settlement for completed order #${shortId} (Gross: ${breakdown.grossAmount}, Commission ${Math.round(breakdown.commissionRate * 100)}%: -${breakdown.commissionAmount})`;
                await transaction_model_1.default.create({
                    wallet: wallet._id,
                    amount: breakdown.outletNetSettlement,
                    type: transaction_model_1.TransactionType.SETTLEMENT,
                    status: transaction_model_1.TransactionStatus.COMPLETED,
                    description: txDesc,
                    reference: order._id.toString(),
                });
                const ownerId = restaurant.owner.toString();
                (0, io_1.emitToUser)(ownerId, 'walletBalanceUpdate', {
                    amount: breakdown.outletNetSettlement,
                    balance: wallet.balance,
                    availableBalance: wallet.availableBalance,
                    orderId: order._id.toString(),
                });
                // Record food sales into restaurant's subscription cycle counter
                if (restaurantId && breakdown.grossAmount > 0) {
                    try {
                        await subscription_service_1.SubscriptionService.recordOrderCompletion(restaurantId, breakdown.grossAmount);
                    }
                    catch (subErr) {
                        logger_1.default.warn('Failed to record subscription cycle sales accumulation:', subErr);
                    }
                }
            }
            // 2. Process Courier Settlement
            if (order.rider) {
                const riderId = order.rider?._id
                    ? order.rider._id.toString()
                    : order.rider?.toString?.() || String(order.rider);
                const existingCourierTx = await transaction_model_1.default.findOne({
                    reference: order._id.toString(),
                    type: transaction_model_1.TransactionType.EARNING,
                });
                if (!existingCourierTx) {
                    let wallet = await wallet_model_1.default.findOne({ user: riderId });
                    if (!wallet) {
                        wallet = await wallet_model_1.default.create({ user: riderId });
                    }
                    const earnings = breakdown.courierEarnings;
                    wallet.pendingBalance = Math.max(0, wallet.pendingBalance - earnings);
                    wallet.balance += earnings;
                    wallet.availableBalance += earnings;
                    await wallet.save();
                    await transaction_model_1.default.create({
                        wallet: wallet._id,
                        amount: earnings,
                        type: transaction_model_1.TransactionType.EARNING,
                        status: transaction_model_1.TransactionStatus.COMPLETED,
                        description: `Delivery fee for completed order #${shortId}`,
                        reference: order._id.toString(),
                    });
                    logger_1.default.info(`💰 Credited rider ${riderId} with ${earnings} for order #${shortId}. New balance: ${wallet.balance}`);
                    // Emit real-time wallet update to courier
                    (0, io_1.emitToUser)(riderId, 'walletBalanceUpdate', {
                        amount: earnings,
                        balance: wallet.balance,
                        availableBalance: wallet.availableBalance,
                        orderId: order._id.toString(),
                    });
                    // Send in-app and push notification to courier
                    const courierCurrency = this.resolveOrderCurrencyMeta(order);
                    await notification_service_1.default.sendNotification(riderId, 'Earnings Credited! 💰', `${courierCurrency.symbol}${earnings.toLocaleString()} has been credited to your Go-Eat wallet for delivering order #${shortId}.`, {
                        orderId: order._id.toString(),
                        type: 'WALLET_CREDIT',
                        amount: earnings,
                    }, userNotification_model_1.NotificationType.WALLET).catch((e) => logger_1.default.warn('Failed to send wallet credit notification to rider:', e.message));
                }
            }
            if (order.status !== order_model_1.OrderStatus.COMPLETED && order.status !== order_model_1.OrderStatus.DELIVERED) {
                order.status = order_model_1.OrderStatus.COMPLETED;
                await order.save();
            }
        }
        catch (err) {
            logger_1.default.error('❌ Error processing order completion settlement:', err);
        }
    }
    /**
     * Cancellation Responsibility Matrix Processor
     * Resolves financial liability, refunds, and courier compensation based on pre-cancellation order stage & initiator.
     */
    async processOrderCancellation(order, initiator, reason, previousStatus) {
        let refundAmount = 0;
        let courierCompensation = 0;
        order.cancellationInitiator = initiator;
        order.cancelReason = reason;
        // Use previousStatus to accurately evaluate the stage reached before cancellation was requested
        const effectiveStatus = previousStatus || order.status;
        const breakdown = this.calculateOutletSettlement(order);
        // 1. Outlet Rejects / Cancels Before Acceptance
        if (effectiveStatus === order_model_1.OrderStatus.PENDING ||
            effectiveStatus === order_model_1.OrderStatus.PAYMENT_PENDING ||
            effectiveStatus === order_model_1.OrderStatus.SENT_TO_OUTLET) {
            refundAmount = order.totalAmount; // Full refund to customer
            order.status = order_model_1.OrderStatus.REJECTED;
        }
        // 2. Outlet Cancels After Acceptance / Preparation
        else if (initiator === 'outlet') {
            refundAmount = order.totalAmount; // Full refund to customer from outlet failure
            order.status = order_model_1.OrderStatus.CANCELLED_BY_OUTLET;
            // Reverse pending balance for outlet if accepted
            const restaurantId = order.restaurant?._id || order.restaurant;
            const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
            if (restaurant && restaurant.owner) {
                const wallet = await wallet_model_1.default.findOne({ user: restaurant.owner });
                if (wallet && breakdown.outletNetSettlement > 0) {
                    wallet.pendingBalance = Math.max(0, wallet.pendingBalance - breakdown.outletNetSettlement);
                    await wallet.save();
                }
            }
            // If courier was already assigned/dispatched, courier gets compensation
            if (order.rider) {
                courierCompensation = Math.round((order.deliveryFee || 0) * 0.8); // 80% compensation for dispatched courier
                const riderId = order.rider?._id
                    ? order.rider._id.toString()
                    : order.rider?.toString?.() || String(order.rider);
                let riderWallet = await wallet_model_1.default.findOne({ user: riderId });
                if (!riderWallet)
                    riderWallet = await wallet_model_1.default.create({ user: riderId });
                riderWallet.balance += courierCompensation;
                riderWallet.availableBalance += courierCompensation;
                await riderWallet.save();
                await transaction_model_1.default.create({
                    wallet: riderWallet._id,
                    amount: courierCompensation,
                    type: transaction_model_1.TransactionType.CANCELLATION_COMPENSATION,
                    status: transaction_model_1.TransactionStatus.COMPLETED,
                    description: `Courier cancellation compensation for order #${order._id.toString().substring(0, 6).toUpperCase()}`,
                    reference: order._id.toString(),
                });
            }
        }
        // 3. Customer Cancels
        else if (initiator === 'customer') {
            order.status = order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER;
            if (effectiveStatus === order_model_1.OrderStatus.ACCEPTED) {
                refundAmount = order.totalAmount; // Full refund if prep hasn't materially commenced
                const restaurantId = order.restaurant?._id || order.restaurant;
                const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
                if (restaurant && restaurant.owner) {
                    const wallet = await wallet_model_1.default.findOne({ user: restaurant.owner });
                    if (wallet && breakdown.outletNetSettlement > 0) {
                        wallet.pendingBalance = Math.max(0, wallet.pendingBalance - breakdown.outletNetSettlement);
                        await wallet.save();
                    }
                }
            }
            else if (effectiveStatus === order_model_1.OrderStatus.PREPARING ||
                effectiveStatus === order_model_1.OrderStatus.READY ||
                effectiveStatus === order_model_1.OrderStatus.READY_FOR_COLLECTION) {
                // Preparation started: Customer receives partial refund; outlet cost protected
                refundAmount = Math.round(order.totalAmount * 0.5); // 50% partial refund
                const restaurantId = order.restaurant?._id || order.restaurant;
                const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
                if (restaurant && restaurant.owner) {
                    let wallet = await wallet_model_1.default.findOne({ user: restaurant.owner });
                    if (wallet) {
                        wallet.pendingBalance = Math.max(0, wallet.pendingBalance - breakdown.outletNetSettlement);
                        wallet.balance += breakdown.outletNetSettlement;
                        wallet.availableBalance += breakdown.outletNetSettlement;
                        await wallet.save();
                    }
                }
            }
        }
        else {
            order.status = order_model_1.OrderStatus.CANCELLED_BY_GOEAT;
            refundAmount = order.totalAmount;
        }
        // Always clear courier pending earnings if rider was assigned and not compensated
        if (order.rider && courierCompensation === 0) {
            const riderId = order.rider?._id
                ? order.rider._id.toString()
                : order.rider?.toString?.() || String(order.rider);
            const riderWallet = await wallet_model_1.default.findOne({ user: riderId });
            if (riderWallet && breakdown.courierEarnings > 0) {
                riderWallet.pendingBalance = Math.max(0, riderWallet.pendingBalance - breakdown.courierEarnings);
                await riderWallet.save();
            }
        }
        // Only refund orders that were actually paid via non-cash gateway and have not already been refunded
        const isEligibleForRefund = order.paymentStatus === 'completed' &&
            String(order.paymentMethod || '').toLowerCase() !== 'cash' &&
            !order.isFirstBiteFreeOrder &&
            refundAmount > 0;
        if (!isEligibleForRefund) {
            refundAmount = 0;
        }
        order.refundAmount = refundAmount;
        // Issue SINGLE refund (never both gateway AND wallet):
        // 1. Prefer direct payment gateway refund back to original card/bank.
        // 2. Fall back to in-app wallet credit ONLY if gateway refund is unavailable/fails.
        if (isEligibleForRefund && order.customer) {
            const existingRefundTx = await transaction_model_1.default.findOne({
                reference: order._id.toString(),
                type: transaction_model_1.TransactionType.REFUND,
            });
            if (!existingRefundTx) {
                let refundedViaGateway = false;
                const hasGatewayRef = Boolean(order.paymentResult?.id || order.paymentReference);
                if (hasGatewayRef) {
                    try {
                        await payment_service_1.default.processGatewayRefund(order, refundAmount, reason || 'Order cancelled');
                        refundedViaGateway = true;
                        order.paymentStatus = 'refunded';
                        logger_1.default.info(`✅ Processed gateway refund of ${order.currency || 'NGN'} ${refundAmount} for order ${order._id}`);
                    }
                    catch (gwErr) {
                        logger_1.default.error('❌ Payment gateway refund failed, falling back to in-app wallet refund:', gwErr.message);
                    }
                }
                if (!refundedViaGateway) {
                    try {
                        const customerId = order.customer?._id
                            ? order.customer._id.toString()
                            : order.customer?.toString?.() || String(order.customer);
                        const currencyMeta = this.resolveOrderCurrencyMeta(order);
                        let customerWallet = await wallet_model_1.default.findOne({ user: customerId });
                        if (!customerWallet) {
                            customerWallet = await wallet_model_1.default.create({ user: customerId, currency: currencyMeta.currency });
                        }
                        customerWallet.balance += refundAmount;
                        customerWallet.availableBalance += refundAmount;
                        await customerWallet.save();
                        await transaction_model_1.default.create({
                            wallet: customerWallet._id,
                            amount: refundAmount,
                            type: transaction_model_1.TransactionType.REFUND,
                            status: transaction_model_1.TransactionStatus.COMPLETED,
                            description: `Refund for cancelled order #${order._id.toString().substring(0, 6).toUpperCase()}${reason ? `: ${reason}` : ''}`,
                            reference: order._id.toString(),
                        });
                        order.paymentStatus = 'refunded';
                        logger_1.default.info(`✅ Processed wallet refund of ${currencyMeta.currency} ${refundAmount} to customer ${customerId} for order ${order._id}`);
                    }
                    catch (refundErr) {
                        logger_1.default.error('❌ Error crediting customer wallet during cancellation refund:', refundErr);
                    }
                }
            }
        }
        await order.save();
        return { refundAmount, courierCompensation };
    }
    /**
     * Transparently calculates cancellation eligibility and refund breakdown for an active order
     */
    calculateCancellationPreview(order) {
        const status = order.status;
        const isPaid = order.paymentStatus === 'completed';
        const total = order.totalAmount || 0;
        const currencyMeta = this.resolveOrderCurrencyMeta(order);
        const isNigeria = currencyMeta.isNigeria;
        const currencySymbol = currencyMeta.symbol;
        const currency = currencyMeta.currency;
        const formatAmount = (amt) => {
            return isNigeria ? Math.round(amt).toLocaleString() : amt.toFixed(2);
        };
        // 1. Orders out for delivery or completed
        if (status === order_model_1.OrderStatus.OUT_FOR_DELIVERY ||
            status === order_model_1.OrderStatus.COURIER_COLLECTED ||
            status === order_model_1.OrderStatus.DELIVERED ||
            status === order_model_1.OrderStatus.COMPLETED) {
            return {
                eligible: false,
                refundAmount: 0,
                refundType: 'none',
                message: 'This order is no longer eligible for cancellation.',
                canContactSupport: true,
                currency,
                currencySymbol,
            };
        }
        // 2. Already cancelled
        if (status === order_model_1.OrderStatus.CANCELLED ||
            status === order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER ||
            status === order_model_1.OrderStatus.CANCELLED_BY_OUTLET ||
            status === order_model_1.OrderStatus.CANCELLED_BY_GOEAT ||
            status === order_model_1.OrderStatus.REJECTED) {
            return {
                eligible: false,
                refundAmount: 0,
                refundType: 'none',
                message: 'This order has already been cancelled.',
                canContactSupport: false,
                currency,
                currencySymbol,
            };
        }
        // 3. Before prep: 100% full refund
        if (status === order_model_1.OrderStatus.PENDING ||
            status === order_model_1.OrderStatus.PAYMENT_PENDING ||
            status === order_model_1.OrderStatus.SENT_TO_OUTLET ||
            status === order_model_1.OrderStatus.ACCEPTED) {
            return {
                eligible: true,
                refundAmount: isPaid ? total : 0,
                refundType: isPaid ? 'full' : 'none',
                message: isPaid
                    ? `Full refund of ${currencySymbol}${formatAmount(total)} will be returned to your original payment method.`
                    : 'Order will be cancelled without charge.',
                canContactSupport: false,
                currency,
                currencySymbol,
            };
        }
        // 4. In prep / ready: 50% partial refund
        if (status === order_model_1.OrderStatus.PREPARING ||
            status === order_model_1.OrderStatus.READY ||
            status === order_model_1.OrderStatus.READY_FOR_COLLECTION) {
            const partialAmount = Math.round(total * 0.5 * 100) / 100;
            return {
                eligible: true,
                refundAmount: isPaid ? partialAmount : 0,
                refundType: isPaid ? 'partial' : 'none',
                message: isPaid
                    ? `Partial refund: ${currencySymbol}${formatAmount(partialAmount)} (covers kitchen food preparation costs).`
                    : 'Order will be cancelled.',
                canContactSupport: true,
                currency,
                currencySymbol,
            };
        }
        return {
            eligible: false,
            refundAmount: 0,
            refundType: 'none',
            message: 'This order is no longer eligible for cancellation.',
            canContactSupport: true,
            currency,
            currencySymbol,
        };
    }
}
exports.default = new SettlementService();
