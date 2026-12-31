"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const zod_1 = require("zod");
const order_service_1 = __importDefault(require("../services/order.service"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const order_model_1 = require("../models/order.model");
const user_model_1 = __importDefault(require("../models/user.model"));
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const email_service_1 = __importDefault(require("../services/email.service"));
const regionalFees_1 = require("../utils/regionalFees");
const orderSchema = zod_1.z.object({
    restaurant: zod_1.z.string(),
    items: zod_1.z.array(zod_1.z.object({
        foodItem: zod_1.z.string(),
        name: zod_1.z.string().optional().default('Food Item'),
        price: zod_1.z.number().optional().default(0),
        quantity: zod_1.z.number().min(1).optional().default(1),
        image: zod_1.z.string().optional(),
        selectedAddons: zod_1.z.any().optional(),
    })),
    totalAmount: zod_1.z.number().optional().default(0),
    deliveryFee: zod_1.z.number().optional().default(0),
    deliveryAddress: zod_1.z.object({
        street: zod_1.z.string().optional(),
        city: zod_1.z.string().optional(),
        state: zod_1.z.string().optional(),
        zipCode: zod_1.z.string().optional(),
        coordinates: zod_1.z.tuple([zod_1.z.number(), zod_1.z.number()]).optional(),
        address: zod_1.z.string().optional(),
        building: zod_1.z.string().optional(),
        landmark: zod_1.z.string().optional(),
    }),
    paymentMethod: zod_1.z.nativeEnum(order_model_1.PaymentMethod).optional().default(order_model_1.PaymentMethod.CARD),
    deliveryMode: zod_1.z.string().optional(),
    deliveryTime: zod_1.z.string().optional(),
    deliveryNotes: zod_1.z.string().optional(),
});
function maskContactPhone(phone) {
    if (!phone)
        return phone;
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length < 4)
        return '••••';
    return `•••• ${digits.slice(-3)}`;
}
class OrderController {
    constructor() {
        this.placeOrder = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const body = req.body || {};
            const rawAddress = body.deliveryAddress || {};
            const normalizedAddress = {
                street: rawAddress.street || rawAddress.address || 'Address',
                city: rawAddress.city || '',
                state: rawAddress.state || '',
                zipCode: rawAddress.zipCode || '',
                coordinates: rawAddress.coordinates,
                address: rawAddress.address || rawAddress.street || '',
                building: rawAddress.building || '',
                landmark: rawAddress.landmark || '',
            };
            const normalizedItems = (body.items || []).map((item) => ({
                foodItem: item.foodItem || item._id,
                name: item.name || 'Food Item',
                price: Number(item.price) || 0,
                quantity: Number(item.quantity) || 1,
                image: item.image || item.foodItem?.image || '',
                selectedAddons: item.selectedAddons || [],
            }));
            const normalizedBody = {
                ...body,
                items: normalizedItems,
                totalAmount: Number(body.totalAmount) || 0,
                deliveryFee: Number(body.deliveryFee) || 0,
                deliveryAddress: normalizedAddress,
                paymentMethod: body.paymentMethod || order_model_1.PaymentMethod.CARD,
            };
            const validatedData = orderSchema.safeParse(normalizedBody);
            if (!validatedData.success) {
                throw new appError_1.default(validatedData.error.issues.map(i => i.message).join(', '), 400);
            }
            if (!req.user.name) {
                req.user.name = 'Customer';
            }
            if (!req.user.email) {
                req.user.email = `${req.user.phoneNumber || 'customer'}@goeat.com`;
            }
            const order = await order_service_1.default.placeOrder({
                ...normalizedBody,
                customer: req.user._id,
            });
            await order.populate('items.foodItem');
            // Send emails immediately only for CASH orders.
            // For CARD orders, emails are sent after successful payment verification.
            if (order.paymentMethod === order_model_1.PaymentMethod.CASH) {
                if (req.user.email && !req.user.email.includes('customer@goeat.com')) {
                    email_service_1.default.sendTemplateEmail(req.user.email, 'ORDER_CONFIRMED', `Order Confirmed: #${order._id.toString().slice(-6).toUpperCase()}`, {
                        orderId: order._id,
                        customerName: req.user.name,
                        total: order.totalAmount,
                        items: order.items
                    }).catch((err) => console.error('Failed to send order email:', err));
                }
                const restaurant = await restaurant_model_1.default.findById(order.restaurant).populate('owner');
                const vendorEmail = restaurant?.businessEmail || restaurant?.owner?.email;
                if (vendorEmail) {
                    email_service_1.default.sendTemplateEmail(vendorEmail, 'VENDOR_ORDER_RECEIVED', `New Order Received: #${order._id.toString().slice(-6).toUpperCase()}`, {
                        orderId: order._id,
                        outletName: restaurant?.name || 'Partner',
                        customerName: req.user.name || 'Customer',
                        total: order.totalAmount,
                        items: order.items,
                    }, 'partners').catch((err) => console.error('Failed to send vendor order email:', err));
                }
            }
            res.status(201).json({
                status: 'success',
                data: { order },
            });
        });
        this.updateStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { status, cancelReason, estimatedPrepTime } = req.body;
            if (!Object.values(order_model_1.OrderStatus).includes(status)) {
                throw new appError_1.default('Invalid order status', 400);
            }
            if (req.user.role === 'vendor' &&
                (status === order_model_1.OrderStatus.ACCEPTED || status === order_model_1.OrderStatus.PREPARING)) {
                let vendorRestaurant = await restaurant_model_1.default.findOne({ owner: req.user._id }).select('isVerified complianceStatus');
                if (!vendorRestaurant && req.user.restaurantId) {
                    vendorRestaurant = await restaurant_model_1.default.findById(req.user.restaurantId).select('isVerified complianceStatus');
                }
                if (vendorRestaurant &&
                    vendorRestaurant.isVerified !== true &&
                    vendorRestaurant.complianceStatus !== 'approved') {
                    throw new appError_1.default('You cannot accept orders until your verification documents have been submitted and approved.', 403);
                }
            }
            const order = await order_service_1.default.updateOrderStatus(id, status, req.user._id, req.user.role, cancelReason, estimatedPrepTime ? Number(estimatedPrepTime) : undefined);
            res.status(200).json({
                status: 'success',
                data: { order },
            });
        });
        this.acceptDelivery = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params; // Order ID
            const riderId = req.user._id;
            if (req.user.role === 'rider' && req.user.riderVerificationStatus !== 'approved') {
                throw new appError_1.default('You cannot accept deliveries until your verification documents have been approved by Admin.', 403);
            }
            const order = await order_service_1.default.assignRider(id, riderId);
            res.status(200).json({
                status: 'success',
                data: { order },
            });
        });
        this.getAvailableJobs = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const lat = req.query.lat ? parseFloat(req.query.lat) : undefined;
            const lng = req.query.lng ? parseFloat(req.query.lng) : undefined;
            const riderId = req.user?._id?.toString();
            const orders = await order_service_1.default.getAvailableDeliveryJobs(lat, lng, riderId, req.user);
            const privacyFirst = await order_service_1.default.isPrivacyFirstDeliveryEnabled();
            const safeOrders = privacyFirst
                ? orders.map((order) => order_service_1.default.maskOrderForRiderOffer(order))
                : orders;
            res.status(200).json({
                status: 'success',
                results: safeOrders.length,
                data: { orders: safeOrders },
            });
        });
        this.declineDelivery = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const riderId = req.user._id;
            await order_service_1.default.declineDeliveryJob(id, riderId);
            res.status(200).json({
                status: 'success',
                message: 'Job declined successfully',
            });
        });
        this.getMyOrders = (0, catchAsync_1.catchAsync)(async (req, res) => {
            let orders = [];
            if (req.user.role === 'customer') {
                orders = await order_service_1.default.getCustomerOrders(req.user._id);
                orders = orders.map((ord) => {
                    const obj = typeof ord?.toObject === 'function' ? ord.toObject() : { ...ord };
                    if (obj.rider && typeof obj.rider === 'object') {
                        obj.rider.phoneNumber = maskContactPhone(obj.rider.phoneNumber);
                        obj.rider.phone = maskContactPhone(obj.rider.phone);
                        delete obj.rider.email;
                    }
                    return obj;
                });
            }
            else if (req.user.role === 'vendor') {
                const restaurant = await restaurant_model_1.default.findOne({ owner: req.user._id });
                if (!restaurant) {
                    throw new appError_1.default('No restaurant found for this vendor', 404);
                }
                orders = await order_service_1.default.getRestaurantOrders(restaurant._id.toString());
                orders = orders.map((ord) => {
                    const obj = ord.toObject ? ord.toObject() : { ...ord };
                    delete obj.deliveryPin;
                    if (obj.orderType !== 'pickup') {
                        delete obj.deliveryAddress;
                    }
                    if (obj.customer && typeof obj.customer === 'object') {
                        delete obj.customer.phoneNumber;
                        delete obj.customer.phone;
                        delete obj.customer.email;
                    }
                    return obj;
                });
            }
            else if (req.user.role === 'rider') {
                orders = await order_service_1.default.getRiderOrders(req.user._id);
                orders = orders.map((ord) => {
                    const obj = typeof ord?.toObject === 'function' ? ord.toObject() : { ...ord };
                    order_service_1.default.maskHomeChefKitchenForRider(obj);
                    delete obj.collectionPin;
                    if (obj.customer && typeof obj.customer === 'object') {
                        obj.customer.phoneNumber = maskContactPhone(obj.customer.phoneNumber);
                        obj.customer.phone = maskContactPhone(obj.customer.phone);
                        delete obj.customer.email;
                    }
                    if (obj.restaurant && typeof obj.restaurant === 'object') {
                        obj.restaurant.businessPhone = maskContactPhone(obj.restaurant.businessPhone);
                        obj.restaurant.phone = maskContactPhone(obj.restaurant.phone);
                        obj.restaurant.phoneNumber = maskContactPhone(obj.restaurant.phoneNumber);
                    }
                    return obj;
                });
            }
            res.status(200).json({
                status: 'success',
                results: orders?.length,
                data: { orders },
            });
        });
        this.getOrderById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const order = await order_service_1.default.getOrderById(id);
            if (!order) {
                throw new appError_1.default('Order not found', 404);
            }
            // Strict IDOR protection: verify caller is admin/staff or a direct party on this order
            const reqUserId = req.user._id.toString();
            const isPrivileged = req.user.role === 'admin' || req.user.role === 'staff';
            const orderCustomerId = order.customer?._id?.toString() || order.customer?.toString();
            const orderRiderId = order.rider?._id?.toString() || order.rider?.toString();
            const orderRestaurantOwnerId = order.restaurant?.owner?._id?.toString() || order.restaurant?.owner?.toString();
            const orderRestaurantId = order.restaurant?._id?.toString() || order.restaurant?.toString();
            const matchesVendor = req.user.role === 'vendor' &&
                (orderRestaurantOwnerId === reqUserId ||
                    (req.user.restaurantId && req.user.restaurantId.toString() === orderRestaurantId));
            if (!isPrivileged &&
                orderCustomerId !== reqUserId &&
                orderRiderId !== reqUserId &&
                !matchesVendor) {
                throw new appError_1.default('You do not have permission to access this order', 403);
            }
            const orderObj = order.toObject ? order.toObject() : { ...order };
            if (req.user.role === 'vendor') {
                delete orderObj.deliveryPin;
                if (orderObj.orderType !== 'pickup') {
                    delete orderObj.deliveryAddress;
                }
                if (orderObj.customer && typeof orderObj.customer === 'object') {
                    delete orderObj.customer.phoneNumber;
                    delete orderObj.customer.phone;
                    delete orderObj.customer.email;
                }
            }
            if (req.user.role === 'rider') {
                order_service_1.default.maskHomeChefKitchenForRider(orderObj);
                delete orderObj.deliveryPin;
                delete orderObj.collectionPin;
                if (orderObj.customer && typeof orderObj.customer === 'object') {
                    orderObj.customer.phoneNumber = maskContactPhone(orderObj.customer.phoneNumber);
                    orderObj.customer.phone = maskContactPhone(orderObj.customer.phone);
                    delete orderObj.customer.email;
                }
                if (orderObj.restaurant && typeof orderObj.restaurant === 'object') {
                    orderObj.restaurant.businessPhone = maskContactPhone(orderObj.restaurant.businessPhone);
                    orderObj.restaurant.phone = maskContactPhone(orderObj.restaurant.phone);
                    orderObj.restaurant.phoneNumber = maskContactPhone(orderObj.restaurant.phoneNumber);
                }
            }
            if (req.user.role === 'customer' && orderObj.rider && typeof orderObj.rider === 'object') {
                orderObj.rider.phoneNumber = maskContactPhone(orderObj.rider.phoneNumber);
                orderObj.rider.phone = maskContactPhone(orderObj.rider.phone);
                delete orderObj.rider.email;
            }
            res.status(200).json({
                status: 'success',
                data: { order: orderObj },
            });
        });
        /**
         * Quick reorder from history
         */
        this.reorder = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { orderId, id } = req.params;
            const targetId = orderId || id;
            const newOrder = await order_service_1.default.reorder(targetId, req.user._id);
            res.status(201).json({
                status: 'success',
                data: { order: newOrder },
            });
        });
        /**
         * Verify delivery PIN from customer and mark order as delivered
         */
        this.verifyDeliveryPin = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const pinSchema = zod_1.z.object({
                pin: zod_1.z.string().min(4, 'Delivery PIN must be at least 4 digits').max(6, 'Delivery PIN is maximum 6 digits'),
            });
            const validated = pinSchema.safeParse(req.body);
            if (!validated.success) {
                throw new appError_1.default(validated.error.issues.map((i) => i.message).join(', '), 400);
            }
            const order = await order_service_1.default.verifyDeliveryPin(id, validated.data.pin, req.user._id.toString(), req.user.role);
            res.status(200).json({
                status: 'success',
                message: 'Delivery verified successfully',
                data: { order },
            });
        });
        /**
         * Verify Home Chef collection PIN (courier enters the PIN shown by the chef at pickup)
         */
        this.verifyCollectionPin = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const pin = String(req.body?.pin || '').trim();
            if (pin.length < 4 || pin.length > 6) {
                throw new appError_1.default('Collection PIN must be 4 to 6 digits', 400);
            }
            const order = await order_service_1.default.verifyCollectionPin(id, pin, req.user._id.toString(), req.user.role);
            res.status(200).json({ status: 'success', message: 'Collection PIN verified successfully', data: { order } });
        });
        /**
         * Calculate dynamic checkout fees (delivery fee, service fee, small order fee)
         */
        this.quoteFees = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { outlets, deliveryCoordinates, deliveryAddressText, isPickup, deliveryMode } = req.body;
            if (!outlets || !Array.isArray(outlets) || outlets.length === 0) {
                throw new appError_1.default('Outlets array is required for fee quotation', 400);
            }
            const customerId = req.user?._id?.toString() || (req.body.customerId ? String(req.body.customerId) : undefined);
            const quote = await order_service_1.default.quoteCheckoutFees({
                outlets,
                deliveryCoordinates,
                deliveryAddressText,
                isPickup: Boolean(isPickup),
                customerId,
                deliveryMode,
            });
            res.status(200).json({
                status: 'success',
                data: quote,
            });
        });
        /**
         * Place multi-outlet checkout order(s) (Batched Pickup vs Split Delivery)
         */
        this.placeMultiOutletOrder = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const body = req.body || {};
            const { subOrders, deliveryAddress, paymentMethod, deliveryMode, deliveryTime, deliveryNotes, tipAmount, orderType, promoCode, deliveryOption } = body;
            if (!subOrders || !Array.isArray(subOrders) || subOrders.length === 0) {
                throw new appError_1.default('subOrders array is required for multi-outlet checkout', 400);
            }
            const result = await order_service_1.default.processMultiOutletCheckout({
                customerId: req.user._id,
                subOrders,
                deliveryAddress,
                paymentMethod: paymentMethod || order_model_1.PaymentMethod.CARD,
                deliveryMode,
                deliveryTime,
                deliveryNotes,
                tipAmount: Number(tipAmount) || 0,
                orderType,
                promoCode,
                deliveryOption,
            });
            res.status(201).json({
                status: 'success',
                data: result,
            });
        });
        /**
         * Get public platform fee configuration scoped strictly by country/market (NG, UK, IT)
         */
        this.getPublicFees = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const setting = await setting_model_1.default.findOne();
            const marketInput = String(req.query.countryCode || req.query.country || req.query.market || 'NG');
            const regional = (0, regionalFees_1.resolveRegionalFees)(setting, marketInput);
            res.status(200).json({
                status: 'success',
                data: {
                    market: regional.market,
                    currency: regional.currency,
                    deliveryBaseFee: regional.deliveryBaseFee,
                    deliveryFeePerKm: regional.deliveryFeePerKm,
                    deliveryFeeCalculationMode: regional.deliveryFeeCalculationMode,
                    fixedDeliveryFee: regional.fixedDeliveryFee,
                    serviceFee: regional.serviceFee,
                    smallOrderFee: regional.smallOrderFee,
                    smallOrderFeeThreshold: regional.smallOrderFeeThreshold,
                    minOrderAmount: regional.minOrderAmount,
                    batchPickupThresholdKm: setting?.batchPickupThresholdKm ?? 3.0,
                    multiOutletExtraStopFee: regional.multiOutletExtraStopFee,
                    maxDeliveryDistance: setting?.maxDeliveryDistance ?? 15,
                    firstBiteEnabled: (setting?.firstBiteEnabled === true) || (String(process.env.FIRST_BITE_FREE_ORDER_ENABLED || '').trim().toLowerCase().replace(/['"]/g, '') === 'true'),
                    firstBiteCampaignTitle: setting?.firstBiteCampaignTitle || 'Your First Bite is on Us',
                    firstBiteDescription: setting?.firstBiteDescription || 'Enjoy your first meal on us as a welcome gift from Go-Eat!',
                    firstBiteIsTotallyFree: setting?.firstBiteIsTotallyFree !== false,
                    firstBiteMaxFreeAmount: regional.firstBiteMaxFreeAmount,
                    enableFreeDeliveryTiers: setting?.enableFreeDeliveryTiers ?? false,
                    freeDeliveryTiers: regional.freeDeliveryTiers,
                    enableExpressDelivery: setting?.enableExpressDelivery ?? true,
                    expressDeliverySurcharge: regional.expressDeliverySurcharge,
                },
            });
        });
        /**
         * Get cancellation transparency preview for an active order
         */
        this.getCancellationPreview = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id, orderId } = req.params;
            const targetId = orderId || id;
            const preview = await order_service_1.default.getCancellationPreview(targetId, req.user._id);
            res.status(200).json({
                status: 'success',
                data: preview,
            });
        });
        /**
         * Report an issue on a delivered order (missing, wrong, damaged, quality) within 24h
         */
        this.reportOrderIssue = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id, orderId } = req.params;
            const targetId = orderId || id;
            const { reason, itemIds, notes, customReason, photoUrls } = req.body;
            const result = await order_service_1.default.reportOrderIssue(targetId, req.user._id, {
                reason,
                itemIds,
                notes,
                customReason,
                photoUrls,
            });
            res.status(200).json({
                status: 'success',
                data: result,
            });
        });
        /**
         * Update traffic delay status on an active order (Rider action)
         */
        this.updateTrafficStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id, orderId } = req.params;
            const targetId = orderId || id;
            const { isInTraffic, additionalMinutes } = req.body;
            const result = await order_service_1.default.updateTrafficStatus(targetId, req.user._id, !!isInTraffic, typeof additionalMinutes === 'number' ? additionalMinutes : 10);
            res.status(200).json({
                status: 'success',
                data: result,
            });
        });
        /**
         * Reset First Bite free order promotion for authenticated customer (allows easy re-testing)
         */
        this.resetFirstBite = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const userId = req.user._id;
            await user_model_1.default.findByIdAndUpdate(userId, { hasUsedFirstBiteFreeOrder: false });
            res.status(200).json({
                status: 'success',
                message: 'First Bite promotion has been reset for your account. You can now test it again!',
            });
        });
    }
}
exports.default = new OrderController();
