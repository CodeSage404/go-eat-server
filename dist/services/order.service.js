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
const mongoose_1 = __importDefault(require("mongoose"));
const order_model_1 = __importStar(require("../models/order.model"));
const restaurant_model_1 = __importStar(require("../models/restaurant.model"));
const foodItem_model_1 = __importDefault(require("../models/foodItem.model"));
const promo_model_1 = __importDefault(require("../models/promo.model"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const user_model_1 = __importStar(require("../models/user.model"));
const riderOnboarding_model_1 = __importDefault(require("../models/riderOnboarding.model"));
const io_1 = require("../io");
const notification_service_1 = __importDefault(require("./notification.service"));
const settlement_service_1 = __importDefault(require("./settlement.service"));
const payment_service_1 = __importDefault(require("./payment.service"));
const email_service_1 = __importDefault(require("./email.service"));
const logger_1 = __importDefault(require("../utils/logger"));
const userNotification_model_1 = require("../models/userNotification.model");
const maps_service_1 = __importDefault(require("./maps.service"));
const stuart_service_1 = __importDefault(require("./stuart.service"));
const appError_1 = __importDefault(require("../utils/appError"));
const constants_1 = require("../types/constants");
const referral_service_1 = __importDefault(require("./referral.service"));
const regionalFees_1 = require("../utils/regionalFees");
const STUART_DISPATCH_LOCK_MS = 5 * 60 * 1000;
const RIDER_DISPATCH_LOCK_MS = 2 * 60 * 1000;
class OrderService {
    /**
     * Place a new order
     */
    async placeOrder(data, options) {
        const restaurant = await restaurant_model_1.default.findById(data.restaurant);
        if (!restaurant) {
            throw new appError_1.default('Restaurant not found', 404);
        }
        if (restaurant.status !== restaurant_model_1.RestaurantStatus.ACTIVE || restaurant.isVerified === false) {
            throw new appError_1.default(`${restaurant.name} is coming soon and is not currently accepting orders. Checkout will be enabled once the outlet is verified by admin.`, 400);
        }
        const isPickup = data.orderType === 'pickup';
        // 1. Resolve and Validate Coordinates
        const restCoords = restaurant.location?.coordinates;
        if (!restCoords || restCoords.length < 2) {
            throw new appError_1.default('Restaurant location coordinates are not configured.', 400);
        }
        const rawAddress = data.deliveryAddress || {};
        let customerCoords = rawAddress.coordinates;
        const isInvalidCoords = !customerCoords || customerCoords.length < 2 || (customerCoords[0] === 0 && customerCoords[1] === 0);
        if (isInvalidCoords && !isPickup) {
            // Attempt server-side geocoding from text address if coordinates are missing
            const addressString = rawAddress.address || rawAddress.street || '';
            if (addressString.trim()) {
                const geocoded = await maps_service_1.default.geocodeAddress(addressString);
                if (geocoded && geocoded.length >= 2) {
                    customerCoords = [geocoded[0], geocoded[1]];
                }
            }
        }
        data.deliveryAddress = {
            street: rawAddress.street || rawAddress.address || (isPickup ? 'Self-Pickup' : 'Default Delivery Location'),
            building: rawAddress.building || '',
            landmark: rawAddress.landmark || '',
            address: rawAddress.address || rawAddress.street || (isPickup ? 'Self-Pickup' : 'Default Delivery Location'),
            city: rawAddress.city || '',
            state: rawAddress.state || '',
            zipCode: rawAddress.zipCode || '',
            coordinates: customerCoords && customerCoords.length >= 2 ? customerCoords : [0, 0],
        };
        if (!isPickup && (!customerCoords || customerCoords.length < 2 || (customerCoords[0] === 0 && customerCoords[1] === 0))) {
            throw new appError_1.default('Valid delivery location coordinates are required. Please select your address on the map.', 400);
        }
        // 2. Fetch platform settings for country-isolated fees & thresholds (NG / UK / IT)
        const setting = await setting_model_1.default.findOne();
        const orderMarket = (0, regionalFees_1.resolveFeeMarketFromRestaurant)(restaurant);
        const regional = (0, regionalFees_1.resolveRegionalFees)(setting, orderMarket);
        const roundMoney = (val) => orderMarket === 'NG' ? Math.round(val) : Math.round(val * 100) / 100;
        const maxRadius = restaurant.deliveryRadius || setting?.maxDeliveryDistance || 15;
        const baseFee = regional.deliveryBaseFee;
        const feePerKm = regional.deliveryFeePerKm;
        const serviceFee = regional.serviceFee;
        // 3. Server-side validation of items & price recalculation against FoodItem collection
        if (!data.items || data.items.length === 0) {
            throw new appError_1.default('Order must contain at least one item', 400);
        }
        const itemIds = data.items.map(item => item.foodItem?._id || item.foodItem);
        const dbFoodItems = await foodItem_model_1.default.find({ _id: { $in: itemIds } });
        const foodMap = new Map(dbFoodItems.map(f => [f._id.toString(), f]));
        let computedFoodSubtotal = 0;
        const validatedItems = [];
        for (const item of data.items) {
            const foodIdStr = item.foodItem?._id ? item.foodItem._id.toString() : item.foodItem?.toString();
            const food = foodMap.get(foodIdStr);
            if (!food) {
                throw new appError_1.default(`Food item not found or unavailable: ${item.name || foodIdStr}`, 404);
            }
            const foodRestId = food.restaurant?._id ? food.restaurant._id.toString() : food.restaurant?.toString();
            const targetRestId = restaurant._id.toString();
            if (foodRestId !== targetRestId) {
                throw new appError_1.default(`Item "${food.name}" does not belong to ${restaurant.name}`, 400);
            }
            if (!food.isAvailable) {
                throw new appError_1.default(`Item "${food.name}" is currently sold out or unavailable`, 400);
            }
            const qty = Math.max(1, Number(item.quantity) || 1);
            let verifiedPrice = Number(food.price);
            let activeSalePrice = undefined;
            if (food.salePrice !== undefined && food.salePrice !== null && food.salePrice > 0 && food.salePrice < food.price) {
                const now = new Date();
                const startOk = !food.saleStartDate || new Date(food.saleStartDate) <= now;
                const endOk = !food.saleEndDate || new Date(food.saleEndDate) >= now;
                if (startOk && endOk) {
                    verifiedPrice = Number(food.salePrice);
                    activeSalePrice = Number(food.salePrice);
                }
            }
            // Validate selected addons/options strictly against DB FoodItem definitions (prevent negative/forged prices)
            const dbOptionPrices = new Map();
            if (Array.isArray(food.comboOptions)) {
                for (const opt of food.comboOptions) {
                    if (opt?.name)
                        dbOptionPrices.set(opt.name.trim().toLowerCase(), Math.max(0, Number(opt.price) || 0));
                    if (opt?._id)
                        dbOptionPrices.set(String(opt._id), Math.max(0, Number(opt.price) || 0));
                }
            }
            if (Array.isArray(food.optionGroups)) {
                for (const grp of food.optionGroups) {
                    for (const opt of grp?.options || []) {
                        if (opt?.name)
                            dbOptionPrices.set(opt.name.trim().toLowerCase(), Math.max(0, Number(opt.price) || 0));
                        if (opt?._id)
                            dbOptionPrices.set(String(opt._id), Math.max(0, Number(opt.price) || 0));
                    }
                }
            }
            const rawAddons = Array.isArray(item.selectedAddons) ? item.selectedAddons : [];
            const sanitizedAddons = rawAddons.map((addon) => {
                if (!addon || typeof addon !== 'object')
                    return addon;
                const idKey = addon._id ? String(addon._id) : '';
                const nameKey = addon.name ? String(addon.name).trim().toLowerCase() : '';
                let verifiedAddonPrice;
                if (idKey && dbOptionPrices.has(idKey)) {
                    verifiedAddonPrice = dbOptionPrices.get(idKey);
                }
                else if (nameKey && dbOptionPrices.has(nameKey)) {
                    verifiedAddonPrice = dbOptionPrices.get(nameKey);
                }
                else {
                    const submitted = Number(addon.price);
                    if (!Number.isFinite(submitted) || submitted < 0) {
                        throw new appError_1.default(`Invalid negative addon price for "${addon.name || 'option'}"`, 400);
                    }
                    verifiedAddonPrice = submitted;
                }
                return { ...addon, price: verifiedAddonPrice };
            });
            const addonsTotal = sanitizedAddons.reduce((acc, addon) => acc + Math.max(0, Number(addon?.price) || 0), 0);
            const verifiedUnitPrice = Math.max(0, verifiedPrice + addonsTotal);
            computedFoodSubtotal += verifiedUnitPrice * qty;
            validatedItems.push({
                foodItem: food._id,
                name: food.name,
                price: verifiedUnitPrice,
                originalPrice: Number(food.price),
                salePrice: activeSalePrice,
                quantity: qty,
                image: food.image || item.image || '',
                selectedAddons: sanitizedAddons,
                selectedRemovals: item.selectedRemovals || [],
                notes: item.notes || '',
            });
        }
        data.items = validatedItems;
        data.grossAmount = computedFoodSubtotal;
        let finalDistKm = 0;
        const prepTimeInSeconds = 20 * 60;
        let totalTimeInSeconds = prepTimeInSeconds;
        const preserveFees = Boolean(options?.preservePrecomputedFees);
        if (preserveFees) {
            data.deliveryFee = Math.max(0, Number(data.deliveryFee) || 0);
            data.serviceFee = Math.max(0, Number(data.serviceFee) || 0);
            data.smallOrderFee = Math.max(0, Number(data.smallOrderFee) || 0);
            finalDistKm = Number(data.distanceKm) || 0;
        }
        else if (!isPickup && customerCoords) {
            // Calculate travel distance and duration
            const travelData = await maps_service_1.default.getDistanceAndTime([restCoords[0], restCoords[1]], [customerCoords[0], customerCoords[1]]);
            const haversineDistKm = this.calculateHaversineDistanceKm(restCoords[1], restCoords[0], customerCoords[1], customerCoords[0]);
            const travelDistKm = travelData.distanceValue ? (travelData.distanceValue / 1000) : haversineDistKm;
            finalDistKm = Number((travelDistKm || haversineDistKm).toFixed(2));
            // Guard: Check if delivery exceeds restaurant delivery radius (temporarily bypassed for review/testing)
            /*
            if (finalDistKm > maxRadius) {
              throw new AppError(
                `Delivery address is outside the maximum delivery radius for ${restaurant.name} (${finalDistKm.toFixed(1)} km > ${maxRadius} km max). Please select an outlet closer to your location.`,
                400
              );
            }
            */
            totalTimeInSeconds = (travelData.durationValue || Math.round(finalDistKm * 3 * 60)) + prepTimeInSeconds;
            // Delivery fee calculation: fixed vs dynamic distance (capped to max delivery distance to prevent fee spikes)
            const isFixedMode = regional.deliveryFeeCalculationMode === 'fixed';
            const fixedFee = regional.fixedDeliveryFee;
            const maxDistanceCap = Number(setting?.maxDeliveryDistance) || 25;
            const effectiveDistKm = Math.min(finalDistKm, maxDistanceCap);
            const calculatedFee = isFixedMode
                ? roundMoney(fixedFee)
                : roundMoney(baseFee + (effectiveDistKm * feePerKm));
            // Absolute safety cap on single-outlet delivery fee
            const maxDeliveryFeeCap = roundMoney(baseFee + (maxDistanceCap * feePerKm));
            let computedDeliveryFee = Math.min(calculatedFee, maxDeliveryFeeCap);
            // 1. Restaurant-Sponsored Free Delivery Campaign
            if (restaurant.hasFreeDelivery) {
                const minOrder = Number(restaurant.freeDeliveryMinOrder) || 0;
                if (minOrder === 0 || computedFoodSubtotal >= minOrder) {
                    data.isRestaurantSponsoredDelivery = true;
                    const coverage = restaurant.freeDeliverySubsidyCoverage || 'full';
                    const subsidy = coverage === 'full' ? computedDeliveryFee : Math.min(computedDeliveryFee, Number(restaurant.freeDeliveryFixedSubsidy) || 0);
                    data.deliverySubsidyAmount = subsidy;
                    computedDeliveryFee = Math.max(0, computedDeliveryFee - subsidy);
                }
            }
            // 2. Free-Delivery Distance & Basket Threshold Tier Structure (Country-Isolated Platform Tiers)
            if (!data.isRestaurantSponsoredDelivery && setting?.enableFreeDeliveryTiers !== false) {
                const tiers = (regional.freeDeliveryTiers && regional.freeDeliveryTiers.length > 0)
                    ? [...regional.freeDeliveryTiers].sort((a, b) => a.maxDistanceKm - b.maxDistanceKm)
                    : [];
                const applicableTier = tiers.find((t) => effectiveDistKm <= t.maxDistanceKm);
                if (applicableTier && computedFoodSubtotal >= applicableTier.minBasketAmount) {
                    data.isFreeDeliveryTierApplied = true;
                    data.freeDeliveryTierDistanceKm = applicableTier.maxDistanceKm;
                    data.freeDeliveryTierMinBasket = applicableTier.minBasketAmount;
                    computedDeliveryFee = 0;
                }
            }
            // 3. Express / Priority Delivery Surcharge
            const isExpressMode = Boolean(data.deliveryMode === 'Express' || data.deliveryMode === 'Priority');
            if (isExpressMode && setting?.enableExpressDelivery !== false) {
                const expressSurcharge = Number(regional.expressDeliverySurcharge) || 0;
                data.isExpressDelivery = true;
                data.expressDeliveryFee = expressSurcharge;
                computedDeliveryFee = roundMoney(computedDeliveryFee + expressSurcharge);
            }
            data.deliveryFee = computedDeliveryFee;
            data.distanceKm = finalDistKm;
        }
        else if (!isPickup) {
            const isFixedMode = regional.deliveryFeeCalculationMode === 'fixed';
            const fixedFee = regional.fixedDeliveryFee;
            data.deliveryFee = isFixedMode ? roundMoney(fixedFee) : roundMoney(baseFee);
            data.distanceKm = 0;
        }
        else {
            data.deliveryFee = 0;
            data.distanceKm = 0;
        }
        if (!preserveFees) {
            data.serviceFee = serviceFee;
            // Small-order fee (basket below the country-configured threshold)
            const smallOrderThreshold = Number(regional.smallOrderFeeThreshold) || 0;
            const smallOrderFeeSetting = Number(regional.smallOrderFee) || 0;
            const appliedSmallOrderFee = !isPickup && smallOrderThreshold > 0 && computedFoodSubtotal < smallOrderThreshold
                ? smallOrderFeeSetting
                : 0;
            data.smallOrderFee = appliedSmallOrderFee;
        }
        // Store the applicable tax snapshot for accounting and reporting
        {
            const cc = String(restaurant.countryCode || restaurant.address?.countryCode || '').toUpperCase() ||
                (restaurant.baseCurrency === 'GBP' ? 'GB' : restaurant.baseCurrency === 'EUR' ? 'IT' : 'NG');
            const taxEntry = (setting?.taxRates || []).find((t) => t.isActive !== false && String(t.countryCode).toUpperCase() === cc);
            const taxRate = Number(taxEntry?.rate) || 0;
            data.taxRate = taxRate;
            data.taxLabel = taxEntry?.label || 'VAT';
            data.taxAmount = Math.round(computedFoodSubtotal * taxRate * 100) / 100;
        }
        // Home Chef privacy-first delivery options
        if (restaurant.isHomeChef) {
            data.isHomeChefOrder = true;
            if (!isPickup) {
                const profile = restaurant.homeChefProfile || {};
                const opts = profile.deliveryOptions || {};
                const self = opts.selfDelivery || {};
                const selfExpired = Boolean(self.insuranceExpiryDate && new Date(self.insuranceExpiryDate).getTime() < Date.now());
                const selfUsable = Boolean(self.enabled) && !selfExpired;
                const gateEnabled = Boolean(opts.gateCollection?.enabled);
                const designatedEnabled = Boolean(opts.designatedCollection?.enabled && opts.designatedCollection?.address);
                let option = String(data.deliveryOption || '');
                if (!option || option === 'standard') {
                    option = designatedEnabled ? 'designated_collection' : gateEnabled ? 'gate_collection' : selfUsable ? 'chef_self' : 'standard';
                }
                if (option === 'chef_self') {
                    if (!selfUsable) {
                        throw new appError_1.default('Chef self-delivery is not available for this kitchen right now.', 400);
                    }
                    if (Number(self.minOrderAmount) > 0 && computedFoodSubtotal < Number(self.minOrderAmount)) {
                        throw new appError_1.default(`Chef self-delivery requires a minimum order of ${self.minOrderAmount}.`, 400);
                    }
                    if (Number(self.radiusKm) > 0 && finalDistKm > Number(self.radiusKm)) {
                        throw new appError_1.default('Your address is outside this chef’s self-delivery radius. Please choose another delivery option.', 400);
                    }
                }
                else if (option === 'gate_collection') {
                    if (!gateEnabled) {
                        throw new appError_1.default('Gate collection is not available for this kitchen.', 400);
                    }
                }
                else if (option === 'designated_collection') {
                    if (!designatedEnabled) {
                        throw new appError_1.default('Designated collection is not available for this kitchen.', 400);
                    }
                    data.collectionPoint = {
                        label: opts.designatedCollection.pointLabel || 'Designated collection point',
                        address: opts.designatedCollection.address,
                        instructions: opts.designatedCollection.instructions || '',
                        coordinates: opts.designatedCollection.coordinates,
                    };
                }
                data.deliveryOption = option || 'standard';
                if (!data.collectionPin) {
                    data.collectionPin = Math.floor(1000 + Math.random() * 9000).toString();
                }
            }
        }
        else if (!data.deliveryOption) {
            data.deliveryOption = 'standard';
        }
        // Promotional voucher — validated and applied server-side so the amount charged
        // always matches the amount shown at checkout.
        let voucherDiscount = 0;
        let appliedPromoId = null;
        const promoCode = String(data.promoCode || '').trim().toUpperCase();
        if (promoCode) {
            const promo = await promo_model_1.default.findOne({ code: promoCode, isActive: true });
            if (!promo)
                throw new appError_1.default('Invalid or inactive promo code', 400);
            if (promo.expiryDate < new Date())
                throw new appError_1.default('This promo code has expired', 400);
            if (promo.usageLimit && promo.usedCount >= promo.usageLimit) {
                throw new appError_1.default('This promo code has reached its usage limit', 400);
            }
            if (computedFoodSubtotal < (promo.minOrderAmount || 0)) {
                throw new appError_1.default(`Minimum order amount of ${promo.minOrderAmount} required for this promo code`, 400);
            }
            if (promo.restaurant && promo.restaurant.toString() !== restaurant._id.toString()) {
                throw new appError_1.default('This promo code is not valid for this restaurant', 400);
            }
            voucherDiscount = (promo.discountPercentage / 100) * computedFoodSubtotal;
            if (promo.maxDiscountAmount && voucherDiscount > promo.maxDiscountAmount) {
                voucherDiscount = promo.maxDiscountAmount;
            }
            voucherDiscount = Math.round(Math.min(voucherDiscount, computedFoodSubtotal) * 100) / 100;
            data.discountAmount = voucherDiscount;
            data.promoCode = promoCode;
            appliedPromoId = promo._id;
        }
        const safeTipAmount = Math.max(0, Number(data.tipAmount) || 0);
        data.tipAmount = safeTipAmount;
        const standardTotal = computedFoodSubtotal + (data.deliveryFee || 0) + (data.serviceFee || 0) + (data.smallOrderFee || 0) + safeTipAmount;
        // ============================================================
        // "Your First Bite is on Us" Campaign Engine
        // ============================================================
        const envVal = String(process.env.FIRST_BITE_FREE_ORDER_ENABLED || '').trim().toLowerCase().replace(/['"]/g, '');
        const isFirstBiteCampaignLive = (setting?.firstBiteEnabled === true) || envVal === 'true' || envVal === '1' || envVal === 'yes';
        let isFirstBiteOrder = false;
        let firstBiteDiscount = 0;
        if (isFirstBiteCampaignLive && data.customer) {
            const customerUser = await user_model_1.default.findById(data.customer);
            if (customerUser) {
                const isStaffOrTester = customerUser.role === 'admin' || customerUser.role === 'staff';
                const priorFirstBiteOrder = await order_model_1.default.findOne({
                    customer: data.customer,
                    isFirstBiteFreeOrder: true,
                    status: { $nin: [order_model_1.OrderStatus.CANCELLED, order_model_1.OrderStatus.REJECTED] },
                });
                const hasRedeemed = Boolean(customerUser.hasUsedFirstBiteFreeOrder) || Boolean(priorFirstBiteOrder);
                if (!hasRedeemed || isStaffOrTester) {
                    isFirstBiteOrder = true;
                    const isTotallyFree = setting?.firstBiteIsTotallyFree !== false;
                    const maxFreeAmount = regional.firstBiteMaxFreeAmount > 0
                        ? regional.firstBiteMaxFreeAmount
                        : 0;
                    if (isTotallyFree) {
                        // Totally free: Covers entire order (food + delivery + service fees) up to max cap, or full if order <= cap
                        firstBiteDiscount = Math.min(standardTotal, maxFreeAmount);
                    }
                    else {
                        // Food only free: Covers food cost up to max cap, customer still pays delivery/service
                        firstBiteDiscount = Math.min(computedFoodSubtotal, maxFreeAmount);
                    }
                    if (!isStaffOrTester) {
                        customerUser.hasUsedFirstBiteFreeOrder = true;
                        await customerUser.save({ validateBeforeSave: false });
                    }
                }
            }
        }
        data.isFirstBiteFreeOrder = isFirstBiteOrder;
        data.firstBiteDiscount = firstBiteDiscount;
        data.totalAmount = Math.max(0, standardTotal - firstBiteDiscount - voucherDiscount);
        data.estimatedDeliveryTime = new Date(Date.now() + totalTimeInSeconds * 1000);
        // Auto-generate unique 4-digit Delivery Verification PIN if not provided
        if (!data.deliveryPin) {
            data.deliveryPin = Math.floor(1000 + Math.random() * 9000).toString();
        }
        data.deliveryPinVerified = false;
        // Ensure proper initial order & payment status:
        // If order total is 0 (100% free First Bite), mark payment completed and enter PENDING immediately!
        const isTotallyFreeFirstBite = isFirstBiteOrder && data.totalAmount === 0;
        const isCashOrder = String(data.paymentMethod || '').toLowerCase() === 'cash' || isTotallyFreeFirstBite;
        if (isTotallyFreeFirstBite) {
            data.status = order_model_1.OrderStatus.PENDING;
            data.paymentStatus = 'completed';
            data.paymentMethod = order_model_1.PaymentMethod.CARD; // or promo
        }
        else {
            if (!data.status) {
                data.status = isCashOrder ? order_model_1.OrderStatus.PENDING : order_model_1.OrderStatus.PAYMENT_PENDING;
            }
            if (!data.paymentStatus) {
                data.paymentStatus = 'pending';
            }
        }
        // Always set currency strictly from the restaurant's market (UK -> GBP, IT -> EUR, NG -> NGN)
        data.currency = regional.currency;
        // Create the order
        const order = await order_model_1.default.create(data);
        // Atomically increment promo usage count so single-use/capped promos cannot be reused infinitely
        if (appliedPromoId) {
            await promo_model_1.default.findByIdAndUpdate(appliedPromoId, { $inc: { usedCount: 1 } }).catch((err) => logger_1.default.warn(`Failed to increment promo usage count: ${err.message}`));
        }
        const shortId = order._id.toString().slice(-6).toUpperCase();
        // For CASH orders, send notifications and receipts immediately.
        // For CARD / online payment orders, notifications and receipts are deferred until payment verification in payment.service.ts.
        if (isCashOrder) {
            // Notify Restaurant (Vendor) via Push, Socket, and In-app
            if (restaurant && restaurant.owner) {
                await notification_service_1.default.notifyNewOrder(restaurant.owner.toString(), order._id.toString());
            }
            // Notify Customer via Push, Socket, and In-app
            if (order.customer) {
                const custId = order.customer?._id ? order.customer._id.toString() : order.customer.toString();
                await notification_service_1.default.sendNotification(custId, `Order Placed! 🍽️`, `Your order #${shortId} from ${restaurant.name} has been placed successfully and sent to the outlet!`, { orderId: order._id.toString(), status: 'pending', type: 'ORDER_UPDATE' }, userNotification_model_1.NotificationType.ORDER_UPDATE);
                // Send Itemized Receipt Email to Customer
                try {
                    await order.populate('items.foodItem');
                    const customerUser = await user_model_1.default.findById(custId);
                    if (customerUser && customerUser.email && !customerUser.email.includes('customer@goeat.com')) {
                        email_service_1.default.sendTemplateEmail(customerUser.email, 'ORDER_CONFIRMED', `Order Receipt: #${shortId} from ${restaurant.name}`, {
                            orderId: order._id,
                            customerName: customerUser.name || 'Customer',
                            total: order.totalAmount,
                            items: order.items,
                        }).catch((err) => logger_1.default.warn('Failed to send order placed receipt email:', err.message));
                    }
                }
                catch (emailErr) {
                    logger_1.default.warn('Error preparing customer receipt email on placeOrder:', emailErr.message);
                }
            }
        }
        return order;
    }
    /**
     * Update order status and notify relevant parties
     */
    async updateOrderStatus(orderId, status, userId, role, cancelReason, estimatedPrepTime) {
        const order = await order_model_1.default.findById(orderId).populate('customer restaurant rider');
        if (!order) {
            throw new appError_1.default('Order not found', 404);
        }
        // Production-grade permission and status flow validation
        if (role === 'vendor') {
            const restaurantId = order.restaurant?._id
                ? order.restaurant._id.toString()
                : order.restaurant ? order.restaurant.toString() : '';
            const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
            if (!restaurant || (restaurant.owner && restaurant.owner.toString() !== userId.toString())) {
                throw new appError_1.default("You do not have permission to manage this outlet's orders", 403);
            }
            const allowedVendorStatuses = [
                order_model_1.OrderStatus.ACCEPTED,
                order_model_1.OrderStatus.PREPARING,
                order_model_1.OrderStatus.READY,
                order_model_1.OrderStatus.READY_FOR_COLLECTION,
                order_model_1.OrderStatus.CANCELLED,
                order_model_1.OrderStatus.CANCELLED_BY_OUTLET,
            ];
            if (!allowedVendorStatuses.includes(status)) {
                if (status === order_model_1.OrderStatus.DELIVERED ||
                    status === order_model_1.OrderStatus.COMPLETED ||
                    status === order_model_1.OrderStatus.OUT_FOR_DELIVERY ||
                    status === order_model_1.OrderStatus.COURIER_COLLECTED) {
                    throw new appError_1.default('Vendors and partner outlets cannot complete orders or mark them as delivered. Outlets stop at Ready for Pickup.', 400);
                }
                throw new appError_1.default(`Outlets cannot set order status to ${status}`, 400);
            }
        }
        else if (role === 'rider') {
            const assignedRiderId = order.rider?._id
                ? order.rider._id.toString()
                : order.rider ? order.rider.toString() : null;
            if (!assignedRiderId || assignedRiderId !== userId.toString()) {
                throw new appError_1.default('You are not the assigned courier for this order', 403);
            }
            if (status === order_model_1.OrderStatus.DELIVERED &&
                order.deliveryPin &&
                !order.deliveryPinVerified &&
                order.orderType !== 'pickup') {
                throw new appError_1.default('Delivery verification PIN must be verified with the customer to complete this order.', 400);
            }
            const allowedRiderStatuses = [
                order_model_1.OrderStatus.OUT_FOR_DELIVERY,
                order_model_1.OrderStatus.COURIER_COLLECTED,
                order_model_1.OrderStatus.DELIVERED,
                order_model_1.OrderStatus.CANCELLED,
            ];
            if (!allowedRiderStatuses.includes(status)) {
                throw new appError_1.default(`Couriers cannot set order status to ${status}`, 400);
            }
        }
        else if (role === 'customer') {
            const customerId = order.customer?._id
                ? order.customer._id.toString()
                : order.customer ? order.customer.toString() : null;
            if (!customerId || customerId !== userId.toString()) {
                throw new appError_1.default('You are not authorized to manage this order', 403);
            }
            const allowedCustomerStatuses = [order_model_1.OrderStatus.CANCELLED, order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER, order_model_1.OrderStatus.REJECTED];
            if (!allowedCustomerStatuses.includes(status)) {
                throw new appError_1.default(`Customers cannot set order status to ${status}`, 400);
            }
        }
        else if (role !== 'admin') {
            throw new appError_1.default('Unauthorized to update order status', 403);
        }
        // Strict Payment Guard: Block any non-cash order from advancing if payment is not completed
        const isCash = String(order.paymentMethod || '').toLowerCase() === 'cash';
        if (!isCash && order.paymentStatus !== 'completed') {
            const isCancellation = [
                order_model_1.OrderStatus.CANCELLED,
                order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER,
                order_model_1.OrderStatus.CANCELLED_BY_OUTLET,
                order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
                order_model_1.OrderStatus.REJECTED,
            ].includes(status);
            if (!isCancellation) {
                throw new appError_1.default('Cannot accept or update status of an unpaid order. Payment must be completed before food preparation or dispatch.', 400);
            }
        }
        // Capture pre-mutation status for cancellation matrix processing
        const previousStatus = order.status;
        order.status = status;
        if (cancelReason) {
            order.cancelReason = cancelReason;
        }
        if (estimatedPrepTime) {
            order.estimatedPrepTime = estimatedPrepTime;
            order.estimatedDeliveryTime = new Date(Date.now() + estimatedPrepTime * 60 * 1000);
        }
        else if (status === order_model_1.OrderStatus.ACCEPTED || status === order_model_1.OrderStatus.PREPARING) {
            order.estimatedPrepTime = order.estimatedPrepTime || 20;
            order.estimatedDeliveryTime = new Date(Date.now() + order.estimatedPrepTime * 60 * 1000);
        }
        await order.save();
        // If this is a Stuart delivery and the order is cancelled, cancel the Stuart job too
        const cancellationStatuses = [
            order_model_1.OrderStatus.CANCELLED,
            order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER,
            order_model_1.OrderStatus.CANCELLED_BY_OUTLET,
            order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
            order_model_1.OrderStatus.REJECTED,
        ];
        if (cancellationStatuses.includes(status) &&
            order.deliveryProvider === 'stuart' &&
            order.stuartJobId &&
            !['delivered', 'cancelled', 'canceled', 'expired'].includes(String(order.stuartStatus || '').toLowerCase())) {
            const reasonKey = role === 'customer'
                ? 'customer_cancellation_requested'
                : role === 'vendor'
                    ? 'no_supply'
                    : 'other';
            stuart_service_1.default
                .cancelJob(order.stuartJobId, reasonKey, cancelReason || 'Order cancelled on GoEatOne')
                .then(() => logger_1.default.info(`Stuart job ${order.stuartJobId} cancelled for order #${order._id}`))
                .catch((err) => logger_1.default.error(`Failed to cancel Stuart job ${order.stuartJobId} for order #${order._id}: ${err?.response?.data?.message || err.message}`));
        }
        // Extract IDs safely from potentially populated fields
        const customerId = order.customer?._id
            ? order.customer._id.toString()
            : order.customer ? order.customer.toString() : null;
        const restaurantDoc = order.restaurant?._id
            ? order.restaurant
            : order.restaurant ? await restaurant_model_1.default.findById(order.restaurant.toString()) : null;
        const vendorUserId = restaurantDoc?.owner?._id
            ? restaurantDoc.owner._id.toString()
            : restaurantDoc?.owner
                ? restaurantDoc.owner.toString()
                : null;
        const shortId = order._id.toString().substring(0, 6).toUpperCase();
        const outletName = restaurantDoc?.name || 'Outlet';
        const prepTimeText = order.estimatedPrepTime ? `${order.estimatedPrepTime} mins` : '20 mins';
        const effectiveCancelReason = cancelReason || order.cancelReason || '';
        const refundNote = order.refundAmount && order.refundAmount > 0
            ? ` ₦${order.refundAmount.toLocaleString()} has been refunded to your Go-Eat Wallet.`
            : '';
        // Rich status-specific messages for the customer
        const customerMessages = {
            [order_model_1.OrderStatus.ACCEPTED]: `Your order #${shortId} from ${outletName} has been accepted and is being prepared.`,
            [order_model_1.OrderStatus.PREPARING]: `Your meal for order #${shortId} is currently being prepared at ${outletName} (Est. ~${prepTimeText}).`,
            [order_model_1.OrderStatus.COURIER_ASSIGNED]: `A courier has been assigned to your order #${shortId} and is on the way to ${outletName}.`,
            [order_model_1.OrderStatus.READY]: `Your order #${shortId} from ${outletName} is ready and available for pickup!`,
            [order_model_1.OrderStatus.READY_FOR_COLLECTION]: `Your order #${shortId} from ${outletName} is ready and available for pickup!`,
            [order_model_1.OrderStatus.OUT_FOR_DELIVERY]: `Your order #${shortId} has been picked up by the courier and is on the way to your address!`,
            [order_model_1.OrderStatus.DELIVERED]: `Your order #${shortId} from ${outletName} has been delivered. Enjoy your meal!`,
            [order_model_1.OrderStatus.CANCELLED]: effectiveCancelReason
                ? `Your order #${shortId} was cancelled by ${outletName}. Reason: "${effectiveCancelReason}".${refundNote}`
                : `Your order #${shortId} from ${outletName} has been cancelled.${refundNote}`,
        };
        // Rich status-specific titles for customer in-app notifications
        const customerTitles = {
            [order_model_1.OrderStatus.ACCEPTED]: `Order Accepted 🧑‍🍳`,
            [order_model_1.OrderStatus.PREPARING]: `Order Preparing 🍳`,
            [order_model_1.OrderStatus.COURIER_ASSIGNED]: `Courier Assigned 🛵`,
            [order_model_1.OrderStatus.READY]: `Order Ready for Pickup 📦`,
            [order_model_1.OrderStatus.READY_FOR_COLLECTION]: `Order Ready for Pickup 📦`,
            [order_model_1.OrderStatus.OUT_FOR_DELIVERY]: `Order on the Way 🛵`,
            [order_model_1.OrderStatus.DELIVERED]: `Order Delivered 🎉`,
            [order_model_1.OrderStatus.CANCELLED]: `Order Cancelled ❌`,
        };
        // Rich status-specific messages for the vendor/outlet
        const vendorMessages = {
            [order_model_1.OrderStatus.ACCEPTED]: `You accepted order #${shortId}. Estimated prep time set to ${prepTimeText}.`,
            [order_model_1.OrderStatus.PREPARING]: `Order #${shortId} is marked as preparing.`,
            [order_model_1.OrderStatus.READY]: `Order #${shortId} is marked as ready and available for courier pickup.`,
            [order_model_1.OrderStatus.READY_FOR_COLLECTION]: `Order #${shortId} is marked as ready and available for courier pickup.`,
            [order_model_1.OrderStatus.OUT_FOR_DELIVERY]: `Order #${shortId} has been collected by the courier and is on its way to the customer.`,
            [order_model_1.OrderStatus.DELIVERED]: `Order #${shortId} delivered successfully! Earnings credited to your wallet.`,
            [order_model_1.OrderStatus.CANCELLED]: effectiveCancelReason
                ? `Order #${shortId} cancelled. Reason: "${effectiveCancelReason}".`
                : `Order #${shortId} has been cancelled.`,
        };
        // Notify Customer via Notification Service
        if (customerId) {
            await notification_service_1.default.sendNotification(customerId, customerTitles[status] || `Order Update 🛵`, customerMessages[status] || `Your order #${shortId} status is now ${status.replace('_', ' ')}.`, { orderId: order._id.toString(), status, cancelReason: effectiveCancelReason, refundAmount: order.refundAmount, estimatedPrepTime: order.estimatedPrepTime, type: 'ORDER_UPDATE' }, userNotification_model_1.NotificationType.ORDER_UPDATE);
            // Emit Real-Time Socket Event to Customer
            (0, io_1.emitToUser)(customerId, constants_1.SOCKET_EVENTS.ORDER_STATUS_UPDATE, {
                orderId: order._id.toString(),
                status,
                cancelReason: effectiveCancelReason,
                refundAmount: order.refundAmount,
                estimatedPrepTime: order.estimatedPrepTime,
                estimatedDeliveryTime: order.estimatedDeliveryTime,
                deliveryPin: order.deliveryPin,
                deliveryProvider: order.deliveryProvider,
                stuartTrackingUrl: order.stuartTrackingUrl,
            });
            // Also notify customer of real-time wallet refund if applicable
            if (order.refundAmount && order.refundAmount > 0) {
                (0, io_1.emitToUser)(customerId, 'walletBalanceUpdate', {
                    amount: order.refundAmount,
                    reason: 'order_refund',
                    orderId: order._id.toString(),
                });
            }
            if (status === order_model_1.OrderStatus.ACCEPTED || status === order_model_1.OrderStatus.PREPARING) {
                (0, io_1.emitToUser)(customerId, constants_1.SOCKET_EVENTS.ORDER_PREPARING, {
                    orderId: order._id.toString(),
                    status: 'preparing',
                    estimatedPrepTime: order.estimatedPrepTime,
                    estimatedDeliveryTime: order.estimatedDeliveryTime,
                });
                // Send Email to Customer informing them order is accepted & being prepared
                const customerUser = order.customer?.email ? order.customer : await user_model_1.default.findById(customerId);
                if (customerUser && customerUser.email && !customerUser.email.includes('customer@goeat.com')) {
                    email_service_1.default.sendTemplateEmail(customerUser.email, 'ORDER_PREPARING', `Order Accepted & Being Prepared! 🧑‍🍳`, {
                        orderId: order._id,
                        customerName: customerUser.name || 'Customer',
                        estimatedPrepTime: order.estimatedPrepTime || 20,
                    }).catch((err) => logger_1.default.error('Failed to send order preparing email:', err));
                }
            }
            else if (status === order_model_1.OrderStatus.OUT_FOR_DELIVERY) {
                if (order.deliveryPin) {
                    // Send separate dedicated PIN reminder notification
                    notification_service_1.default.notifyOrderDeliveryPin(customerId, order._id.toString(), order.deliveryPin).catch((err) => logger_1.default.warn('Failed to send delivery PIN push notification:', err.message));
                }
                const customerUser = order.customer?.email ? order.customer : await user_model_1.default.findById(customerId);
                if (customerUser && customerUser.email && !customerUser.email.includes('customer@goeat.com')) {
                    let riderUser = order.rider?.name ? order.rider : null;
                    if (!riderUser && order.rider) {
                        riderUser = await user_model_1.default.findById(order.rider).select('name phoneNumber profileImage image');
                    }
                    email_service_1.default.sendTemplateEmail(customerUser.email, 'ORDER_PICKED_UP', `Your Order is on the Way! 🛵 (#${shortId})`, {
                        orderId: order._id,
                        customerName: customerUser.name || 'there',
                        total: order.totalAmount || 0,
                        itemsCount: order.items?.length || 1,
                        deliveryAddress: typeof order.deliveryAddress === 'string' ? order.deliveryAddress : (order.deliveryAddress?.street || 'Delivery Address'),
                        courierName: riderUser?.name || 'Samuel',
                        courierPhone: riderUser?.phoneNumber || '',
                        courierPhoto: riderUser?.profileImage || riderUser?.image || `${(process.env.API_PUBLIC_URL || 'https://api.goeatone.com').replace(/\/$/, '')}/email-assets/logo.png`,
                        estimatedArrival: '15 mins away',
                    }).catch((err) => logger_1.default.error('Failed to send order picked up email:', err));
                }
            }
        }
        // Notify Vendor/Outlet
        if (vendorUserId) {
            await notification_service_1.default.notifyVendorOrderUpdate(vendorUserId, order._id.toString(), status, vendorMessages[status] || `Order #${shortId} status: ${status.replace('_', ' ')}`);
            // Schedule late alert if accepted/preparing
            if (status === order_model_1.OrderStatus.ACCEPTED || status === order_model_1.OrderStatus.PREPARING) {
                this.schedulePrepTimeAlert(order._id.toString(), vendorUserId, order.estimatedPrepTime || 20, shortId);
            }
        }
        // Notify Assigned Courier / Rider via Push & In-app
        const riderId = order.rider?._id
            ? order.rider._id.toString()
            : order.rider ? order.rider.toString() : null;
        if (riderId) {
            const riderTitles = {
                [order_model_1.OrderStatus.READY]: `Order Ready for Pickup! 📦`,
                [order_model_1.OrderStatus.READY_FOR_COLLECTION]: `Order Ready for Pickup! 📦`,
                [order_model_1.OrderStatus.COURIER_COLLECTED]: `Order Collected 🛵`,
                [order_model_1.OrderStatus.OUT_FOR_DELIVERY]: `On Delivery Route 🚀`,
                [order_model_1.OrderStatus.DELIVERED]: `Delivery Completed! 🎉`,
                [order_model_1.OrderStatus.CANCELLED]: `Delivery Cancelled ⚠️`,
                [order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER]: `Delivery Cancelled ⚠️`,
                [order_model_1.OrderStatus.CANCELLED_BY_OUTLET]: `Delivery Cancelled ⚠️`,
            };
            const riderMessages = {
                [order_model_1.OrderStatus.READY]: `Order #${shortId} is packaged and ready for pickup at the outlet!`,
                [order_model_1.OrderStatus.READY_FOR_COLLECTION]: `Order #${shortId} is packaged and ready for pickup at the outlet!`,
                [order_model_1.OrderStatus.COURIER_COLLECTED]: `You've collected order #${shortId}. Head to the customer's delivery destination.`,
                [order_model_1.OrderStatus.OUT_FOR_DELIVERY]: `Order #${shortId} is marked as out for delivery.`,
                [order_model_1.OrderStatus.DELIVERED]: `Great job! Order #${shortId} has been successfully delivered and completed.`,
                [order_model_1.OrderStatus.CANCELLED]: `Order #${shortId} has been cancelled.`,
                [order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER]: `Customer cancelled order #${shortId}.`,
                [order_model_1.OrderStatus.CANCELLED_BY_OUTLET]: `Outlet cancelled order #${shortId}.`,
            };
            if (riderTitles[status] || riderMessages[status]) {
                await notification_service_1.default.sendNotification(riderId, riderTitles[status] || `Order Status Updated`, riderMessages[status] || `Order #${shortId} status changed to ${status.replace('_', ' ')}.`, {
                    orderId: order._id.toString(),
                    status,
                    type: 'ORDER_UPDATE',
                }, userNotification_model_1.NotificationType.ORDER_UPDATE);
            }
            // Emit Real-time Socket Event to Rider (NEVER leak customer deliveryPin to courier)
            (0, io_1.emitToUser)(riderId, constants_1.SOCKET_EVENTS.ORDER_STATUS_UPDATE, {
                orderId: order._id.toString(),
                status,
            });
        }
        // Operational Policy Settlement Triggers
        if (status === order_model_1.OrderStatus.ACCEPTED) {
            await settlement_service_1.default.processOrderAccepted(order);
        }
        else if (status === order_model_1.OrderStatus.DELIVERED || status === order_model_1.OrderStatus.COMPLETED) {
            await settlement_service_1.default.processOrderCompleted(order);
            try {
                const customerId = order.customer?._id ? order.customer._id.toString() : order.customer?.toString();
                if (customerId)
                    await referral_service_1.default.qualifyReferral(customerId, 'first_transaction');
            }
            catch (refErr) {
                logger_1.default.warn('Referral qualification failed:', refErr);
            }
        }
        else if (status === order_model_1.OrderStatus.CANCELLED ||
            status === order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER ||
            status === order_model_1.OrderStatus.CANCELLED_BY_OUTLET ||
            status === order_model_1.OrderStatus.REJECTED) {
            const initiator = role === 'vendor' ? 'outlet' : role === 'rider' ? 'courier' : role === 'customer' ? 'customer' : 'goeat';
            await settlement_service_1.default.processOrderCancellation(order, initiator, cancelReason || 'Order status cancelled', previousStatus);
        }
        // If order is READY, dispatch to Stuart (UK, when enabled) or notify GoEatOne riders
        if (status === order_model_1.OrderStatus.READY || status === order_model_1.OrderStatus.READY_FOR_COLLECTION) {
            this.dispatchReadyOrder(order).catch((err) => logger_1.default.error(`Error dispatching ready order #${order._id}:`, err));
        }
        return order;
    }
    /**
     * True when the outlet is in the United Kingdom.
     */
    isUkOutlet(restaurant) {
        if (!restaurant)
            return false;
        const code = String(restaurant.countryCode || restaurant.address?.countryCode || '').toUpperCase();
        const country = String(restaurant.country || restaurant.address?.country || '').toLowerCase();
        return (Boolean(restaurant.isUk) ||
            code === 'GB' ||
            code === 'UK' ||
            country.includes('united kingdom') ||
            country === 'uk' ||
            country === 'england' ||
            country === 'scotland' ||
            country === 'wales');
    }
    /**
     * Send a ready order to Stuart (UK and Stuart enabled) or to GoEatOne riders.
     * If Stuart fails, the order falls back to GoEatOne riders so it never gets stuck.
     */
    async dispatchReadyOrder(order) {
        try {
            const fresh = await order_model_1.default.findById(order._id);
            if (!fresh)
                return;
            // Idempotency: an order is dispatched only once
            if (fresh.deliveryProvider === 'stuart' || fresh.stuartJobId)
                return;
            const setting = await setting_model_1.default.findOne();
            const restaurantId = fresh.restaurant?._id || fresh.restaurant;
            const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
            const useStuart = Boolean(setting?.enableStuartDelivery) &&
                fresh.orderType !== 'pickup' &&
                this.isUkOutlet(restaurant);
            if (useStuart) {
                // Atomic claim: only one concurrent call can create a Stuart job for this order
                const staleLock = new Date(Date.now() - STUART_DISPATCH_LOCK_MS);
                const claimed = await order_model_1.default.findOneAndUpdate({
                    _id: fresh._id,
                    $and: [
                        { $or: [{ stuartJobId: { $exists: false } }, { stuartJobId: null }] },
                        { $or: [{ deliveryProvider: { $ne: 'stuart' } }, { deliveryProvider: { $exists: false } }] },
                        {
                            $or: [
                                { stuartDispatchLockedAt: { $exists: false } },
                                { stuartDispatchLockedAt: null },
                                { stuartDispatchLockedAt: { $lt: staleLock } },
                            ],
                        },
                    ],
                }, { $set: { stuartDispatchLockedAt: new Date() } }, { returnDocument: 'after' });
                if (!claimed) {
                    logger_1.default.info(`Stuart dispatch already in progress or done for order #${fresh._id}; skipping duplicate dispatch.`);
                    return;
                }
                try {
                    const populated = await order_model_1.default.findById(fresh._id)
                        .populate('restaurant')
                        .populate('customer');
                    if (!populated) {
                        await order_model_1.default.findByIdAndUpdate(fresh._id, { $unset: { stuartDispatchLockedAt: 1 } });
                        return;
                    }
                    await stuart_service_1.default.ensureWebhookSubscription();
                    const result = await stuart_service_1.default.createJobForOrder(populated);
                    await order_model_1.default.findByIdAndUpdate(fresh._id, {
                        $set: {
                            deliveryProvider: 'stuart',
                            stuartJobId: result.jobId,
                            stuartDeliveryId: result.deliveryId,
                            stuartTrackingUrl: result.trackingUrl,
                            stuartStatus: result.status || 'searching',
                            stuartPrice: result.price,
                            stuartDispatchedAt: new Date(),
                        },
                        $unset: { stuartError: 1, stuartDispatchLockedAt: 1 },
                    });
                    logger_1.default.info(`Stuart job ${result.jobId} created for order #${fresh._id}`);
                    return;
                }
                catch (err) {
                    const msg = err?.response?.data?.message ||
                        err?.response?.data?.error ||
                        err?.message ||
                        'Stuart dispatch failed';
                    logger_1.default.error(`Stuart dispatch failed for order #${fresh._id}. Falling back to GoEatOne riders. Reason: ${msg}`);
                    await order_model_1.default.findByIdAndUpdate(fresh._id, {
                        $set: { deliveryProvider: 'goeat', stuartError: String(msg) },
                        $unset: { stuartDispatchLockedAt: 1 },
                    });
                }
            }
            // Re-read before rider dispatch so a Stuart job created in parallel never gets rider dispatch
            const after = await order_model_1.default.findById(fresh._id).select('deliveryProvider stuartJobId');
            if (!after || after.deliveryProvider === 'stuart' || after.stuartJobId)
                return;
            await this.notifyNearbyRiders(after);
        }
        catch (err) {
            logger_1.default.error(`Error dispatching ready order #${order._id}:`, err);
            const after = await order_model_1.default.findById(order._id).select('deliveryProvider stuartJobId').catch(() => null);
            if (after && after.deliveryProvider !== 'stuart' && !after.stuartJobId) {
                await this.notifyNearbyRiders(after).catch(() => undefined);
            }
        }
    }
    /**
     * Apply a Stuart webhook event (v3 topic or v2 delivery status) to a GoEatOne order.
     */
    async applyStuartEvent(orderId, stuartStatus, details = {}) {
        const order = await order_model_1.default.findById(orderId);
        if (!order)
            return null;
        const statusRaw = String(stuartStatus || '').toLowerCase();
        if (!statusRaw)
            return order;
        const terminalStatuses = [
            order_model_1.OrderStatus.DELIVERED,
            order_model_1.OrderStatus.COMPLETED,
            order_model_1.OrderStatus.CANCELLED,
            order_model_1.OrderStatus.CANCELLED_BY_CUSTOMER,
            order_model_1.OrderStatus.CANCELLED_BY_OUTLET,
            order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
            order_model_1.OrderStatus.REJECTED,
        ];
        const update = { stuartStatus: statusRaw };
        const trackingUrl = details?.package?.end_customer_tracking_url ||
            details?.package?.client_tracking_url ||
            details?.package?.tracking_url ||
            details?.tracking_url;
        if (trackingUrl)
            update.stuartTrackingUrl = trackingUrl;
        const packageId = details?.package?.id ?? details?.delivery?.id;
        if (packageId && !order.stuartDeliveryId)
            update.stuartDeliveryId = String(packageId);
        const statusMap = {
            package_created: null,
            courier_reassigning: null,
            courier_arriving: null,
            courier_waiting: null,
            courier_assigned: order_model_1.OrderStatus.COURIER_ASSIGNED,
            package_delivering: order_model_1.OrderStatus.OUT_FOR_DELIVERY,
            package_delivered: order_model_1.OrderStatus.DELIVERED,
            package_canceled: order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
            // v2 / delivery level statuses
            pending: null,
            picking: order_model_1.OrderStatus.COURIER_ASSIGNED,
            almost_picking: order_model_1.OrderStatus.COURIER_ASSIGNED,
            waiting_at_pickup: order_model_1.OrderStatus.COURIER_ASSIGNED,
            delivering: order_model_1.OrderStatus.OUT_FOR_DELIVERY,
            almost_delivering: order_model_1.OrderStatus.OUT_FOR_DELIVERY,
            waiting_at_dropoff: order_model_1.OrderStatus.OUT_FOR_DELIVERY,
            delivered: order_model_1.OrderStatus.DELIVERED,
            cancelled: order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
            canceled: order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
            expired: order_model_1.OrderStatus.CANCELLED_BY_GOEAT,
        };
        const nextStatus = statusMap[statusRaw] ?? null;
        if (!terminalStatuses.includes(order.status)) {
            update.deliveryProvider = 'stuart';
            let cancelReason;
            if (nextStatus === order_model_1.OrderStatus.CANCELLED_BY_GOEAT) {
                cancelReason = String(details?.cancelation?.reason ||
                    details?.cancellation?.reason ||
                    details?.reason ||
                    'Stuart cancelled the delivery');
                update.cancelReason = cancelReason;
                update.cancellationInitiator = 'goeat';
            }
            await order_model_1.default.findByIdAndUpdate(orderId, { $set: update });
            if (nextStatus && nextStatus !== order.status) {
                await this.updateOrderStatus(orderId, nextStatus, 'stuart', 'admin', cancelReason);
            }
        }
        else {
            // Never move a finished/cancelled order back to an active status
            await order_model_1.default.findByIdAndUpdate(orderId, { $set: update });
        }
        return order_model_1.default.findById(orderId);
    }
    /**
     * Find and notify nearby riders about a ready order using geographic proximity matching
     */
    async notifyNearbyRiders(order) {
        let claimed = null;
        try {
            const fresh = await order_model_1.default.findById(order._id).select('deliveryProvider stuartJobId stuartDispatchLockedAt riderDispatchLockedAt declinedRiders');
            if (!fresh)
                return;
            // Stuart deliveries are handled by Stuart couriers, never by GoEatOne riders
            if (fresh.deliveryProvider === 'stuart' || fresh.stuartJobId)
                return;
            const now = Date.now();
            if (fresh.stuartDispatchLockedAt &&
                new Date(fresh.stuartDispatchLockedAt).getTime() > now - STUART_DISPATCH_LOCK_MS) {
                logger_1.default.info(`Skipping rider dispatch for order #${order._id}: Stuart dispatch is in progress.`);
                return;
            }
            // Atomic claim: only one concurrent call may offer this order to riders
            claimed = await order_model_1.default.findOneAndUpdate({
                _id: order._id,
                $and: [
                    { $or: [{ stuartJobId: { $exists: false } }, { stuartJobId: null }] },
                    { $or: [{ deliveryProvider: { $ne: 'stuart' } }, { deliveryProvider: { $exists: false } }] },
                    {
                        $or: [
                            { stuartDispatchLockedAt: { $exists: false } },
                            { stuartDispatchLockedAt: null },
                            { stuartDispatchLockedAt: { $lt: new Date(now - STUART_DISPATCH_LOCK_MS) } },
                        ],
                    },
                    {
                        $or: [
                            { riderDispatchLockedAt: { $exists: false } },
                            { riderDispatchLockedAt: null },
                            { riderDispatchLockedAt: { $lt: new Date(now - RIDER_DISPATCH_LOCK_MS) } },
                        ],
                    },
                ],
            }, { $set: { riderDispatchLockedAt: new Date() } }, { returnDocument: 'after' });
            if (!claimed) {
                logger_1.default.info(`Skipping rider dispatch for order #${order._id}: another dispatch is already running.`);
                return;
            }
            const populatedOrder = await order_model_1.default.findById(order._id)
                .populate('restaurant', 'name address location images phoneContact businessPhone phone phoneNumber rating')
                .populate('customer', 'name phoneNumber email profileImage')
                .populate('items.foodItem', 'name price image');
            const restaurantCoords = populatedOrder?.restaurant?.location?.coordinates;
            let candidateRiders = [];
            // Proximity Dispatch (Radius: 10km max distance)
            if (restaurantCoords && restaurantCoords.length >= 2) {
                const [restLng, restLat] = restaurantCoords;
                try {
                    candidateRiders = await user_model_1.default.find({
                        role: user_model_1.UserRole.RIDER,
                        isOnline: true,
                        status: user_model_1.UserStatus.ACTIVE,
                        riderVerificationStatus: 'approved',
                        location: {
                            $near: {
                                $geometry: {
                                    type: 'Point',
                                    coordinates: [Number(restLng), Number(restLat)],
                                },
                                $maxDistance: 10000, // 10,000 meters = 10km
                            },
                        },
                    });
                }
                catch (geoErr) {
                    logger_1.default.warn('Geospatial $near query error, falling back to Haversine calculation:', geoErr);
                }
            }
            // Fallback: If no riders matched via $near, retrieve online active riders and compute distance
            if (!candidateRiders || candidateRiders.length === 0) {
                const allOnlineRiders = await user_model_1.default.find({
                    role: user_model_1.UserRole.RIDER,
                    isOnline: true,
                    status: user_model_1.UserStatus.ACTIVE,
                    riderVerificationStatus: 'approved',
                });
                if (restaurantCoords && restaurantCoords.length >= 2) {
                    const [restLng, restLat] = restaurantCoords;
                    candidateRiders = allOnlineRiders.filter((r) => {
                        const coords = r.location?.coordinates;
                        if (!coords || coords.length < 2)
                            return true; // Include couriers without cached coordinates
                        const distKm = this.calculateHaversineDistanceKm(restLat, restLng, coords[1], coords[0]);
                        return distKm <= 12; // 12km max delivery radius
                    });
                }
                else {
                    candidateRiders = allOnlineRiders;
                }
            }
            // Filter out couriers who have already declined or timed out on this job offer in the current round
            let uncontactedRiders = candidateRiders;
            if (claimed.declinedRiders && claimed.declinedRiders.length > 0) {
                const declinedSet = new Set(claimed.declinedRiders.map((id) => id.toString()));
                uncontactedRiders = candidateRiders.filter((r) => !declinedSet.has(r._id.toString()));
            }
            // Round-robin cycling: If all eligible riders have seen it and declined/timed out without accepting,
            // reset declinedRiders so the offer cycles back to Rider A, B, etc. until an available rider accepts
            if (uncontactedRiders.length === 0 && candidateRiders.length > 0) {
                logger_1.default.info(`🔄 Proximity Dispatch: All nearby couriers timed out/declined on order #${order._id}. Resetting declined list to cycle back round-robin.`);
                await order_model_1.default.findByIdAndUpdate(order._id, { $set: { declinedRiders: [] } });
                claimed.declinedRiders = [];
            }
            else {
                candidateRiders = uncontactedRiders;
            }
            if (!candidateRiders || candidateRiders.length === 0) {
                logger_1.default.info(`📡 Proximity Dispatch: No online eligible riders found near order #${order._id}`);
                return;
            }
            // Calculate distance for each candidate rider to the restaurant
            const [restLng, restLat] = restaurantCoords && restaurantCoords.length >= 2
                ? restaurantCoords
                : [3.3792, 6.5244];
            const ridersWithDistance = candidateRiders.map((rider) => {
                const coords = rider.location?.coordinates;
                const distKm = coords && coords.length >= 2
                    ? this.calculateHaversineDistanceKm(restLat, restLng, coords[1], coords[0])
                    : 999;
                return { rider, distKm };
            });
            // Check which riders currently have an active delivery in progress
            const candidateRiderIds = candidateRiders.map((r) => r._id);
            const activeDeliveries = await order_model_1.default.find({
                rider: { $in: candidateRiderIds },
                status: {
                    $in: [
                        order_model_1.OrderStatus.COURIER_ASSIGNED,
                        order_model_1.OrderStatus.COURIER_COLLECTED,
                        order_model_1.OrderStatus.OUT_FOR_DELIVERY,
                    ],
                },
            });
            const busyRiderIds = new Set(activeDeliveries
                .filter((o) => Boolean(o.rider))
                .map((o) => (o.rider?._id ? o.rider._id.toString() : o.rider.toString())));
            // Separate into available (not on an active delivery) vs busy
            const availableRiders = ridersWithDistance
                .filter((item) => !busyRiderIds.has(item.rider._id.toString()))
                .sort((a, b) => a.distKm - b.distKm);
            const busyRiders = ridersWithDistance
                .filter((item) => busyRiderIds.has(item.rider._id.toString()))
                .sort((a, b) => a.distKm - b.distKm);
            // Prioritize the closest available rider. If none available, route to closest busy rider
            const selected = availableRiders.length > 0 ? availableRiders[0] : busyRiders[0];
            if (selected) {
                const targetRider = selected.rider;
                const isBusy = busyRiderIds.has(targetRider._id.toString());
                logger_1.default.info(`📡 Proximity Dispatch: Order #${order._id} assigned to closest ${isBusy ? 'busy' : 'available'} courier ${targetRider._id} (${selected.distKm.toFixed(2)}km)`);
                // Send Push & In-app Notification to target rider
                const payout = populatedOrder?.courierEarnings || populatedOrder?.deliveryFee || 0;
                const restName = populatedOrder?.restaurant?.name || 'a nearby outlet';
                await notification_service_1.default.sendNotification(targetRider._id.toString(), 'New Delivery Job Offer! 📦🛵', `New order available from ${restName} (Payout: ₦${payout.toLocaleString()}). Tap to accept within 45s!`, {
                    orderId: order._id.toString(),
                    type: 'RIDER_JOB',
                    payout,
                    restaurantName: restName,
                }, userNotification_model_1.NotificationType.NEW_ORDER);
                // Emit Real-time Socket Event for instantaneous offer modal popup
                let offerPayload = populatedOrder || order;
                try {
                    if (await this.isPrivacyFirstDeliveryEnabled()) {
                        offerPayload = this.maskOrderForRiderOffer(offerPayload);
                    }
                }
                catch {
                    // fall back to sending the order
                }
                (0, io_1.emitToUser)(targetRider._id.toString(), 'NEW_DELIVERY_REQUEST', offerPayload);
            }
        }
        catch (err) {
            logger_1.default.error('Error notifying riders about available order:', err);
        }
        finally {
            if (claimed) {
                await order_model_1.default.findByIdAndUpdate(order._id, { $unset: { riderDispatchLockedAt: 1 } }).catch(() => undefined);
            }
        }
    }
    calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
        const R = 6371;
        const dLat = (lat2 - lat1) * (Math.PI / 180);
        const dLon = (lon2 - lon1) * (Math.PI / 180);
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * (Math.PI / 180)) *
                Math.cos(lat2 * (Math.PI / 180)) *
                Math.sin(dLon / 2) *
                Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }
    /**
     * Schedule late preparation alert notification to the vendor
     */
    schedulePrepTimeAlert(orderId, vendorUserId, prepTimeMinutes, shortId) {
        const delayMs = prepTimeMinutes * 60 * 1000;
        setTimeout(async () => {
            try {
                const checkOrder = await order_model_1.default.findById(orderId);
                if (checkOrder && (checkOrder.status === order_model_1.OrderStatus.ACCEPTED || checkOrder.status === order_model_1.OrderStatus.PREPARING)) {
                    logger_1.default.warn(`⏱️ Prep time expired for order #${shortId}. Sending late alert to vendor ${vendorUserId}.`);
                    await notification_service_1.default.sendNotification(vendorUserId, `Prep Time Alert: Order #${shortId} Running Late! ⏱️`, `Your estimated prep time of ${prepTimeMinutes} mins for order #${shortId} has elapsed. Please finish meal preparation and mark as ready for pickup.`, { orderId, type: 'PREP_TIME_ALERT', status: checkOrder.status }, userNotification_model_1.NotificationType.ORDER_UPDATE);
                }
            }
            catch (err) {
                logger_1.default.error(`Failed to execute prep time alert for order #${shortId}:`, err);
            }
        }, delayMs);
    }
    /**
     * Privacy-first delivery: true unless the admin turns it off.
     */
    async isPrivacyFirstDeliveryEnabled() {
        const setting = await setting_model_1.default.findOne().select('enablePrivacyFirstDelivery');
        return setting?.enablePrivacyFirstDelivery !== false;
    }
    /**
     * Hide the customer's phone, email, exact drop-off address and delivery PIN
     * from couriers until they accept the job.
     */
    maskOrderForRiderOffer(order) {
        const obj = typeof order?.toObject === 'function' ? order.toObject() : { ...(order || {}) };
        if (obj.customer && typeof obj.customer === 'object') {
            obj.customer = {
                _id: obj.customer._id,
                name: obj.customer.name,
                profileImage: obj.customer.profileImage,
            };
        }
        if (obj.deliveryAddress && typeof obj.deliveryAddress === 'object') {
            const addr = obj.deliveryAddress;
            obj.deliveryAddress = {
                street: 'Exact address shared after you accept',
                city: addr.city,
                state: addr.state,
                country: addr.country,
                zipCode: addr.zipCode,
            };
        }
        delete obj.deliveryPin;
        delete obj.pin;
        delete obj.collectionPin;
        if (obj.collectionPoint?.address) {
            this.maskHomeChefKitchenForRider(obj);
        }
        return obj;
    }
    /**
     * Replace the Home Chef kitchen address with the designated collection point for couriers.
     */
    maskHomeChefKitchenForRider(order) {
        const obj = typeof order?.toObject === 'function' ? order.toObject() : order;
        if (!obj || !obj.collectionPoint?.address)
            return obj;
        if (obj.restaurant && typeof obj.restaurant === 'object') {
            obj.restaurant = {
                ...obj.restaurant,
                address: {
                    street: obj.collectionPoint.address,
                    city: obj.restaurant.address?.city || '',
                    state: obj.restaurant.address?.state || '',
                    zipCode: obj.restaurant.address?.zipCode || '',
                    country: obj.restaurant.address?.country || '',
                },
                location: obj.collectionPoint.coordinates && obj.collectionPoint.coordinates.length >= 2
                    ? { type: 'Point', coordinates: obj.collectionPoint.coordinates }
                    : obj.restaurant.location,
            };
        }
        return obj;
    }
    /**
     * Get available delivery jobs for couriers, filtered by location, country & declined list
     */
    async getAvailableDeliveryJobs(riderLat, riderLng, riderId, riderUser) {
        let orders = await order_model_1.default.find({
            status: {
                $in: [
                    order_model_1.OrderStatus.ACCEPTED,
                    order_model_1.OrderStatus.PREPARING,
                    order_model_1.OrderStatus.READY,
                    order_model_1.OrderStatus.READY_FOR_COLLECTION,
                ],
            },
            rider: null,
            deliveryProvider: { $ne: 'stuart' },
            $and: [
                {
                    $or: [
                        { paymentStatus: 'completed' },
                        { paymentMethod: order_model_1.PaymentMethod.CASH },
                    ],
                },
                {
                    $or: [
                        { stuartJobId: { $exists: false } },
                        { stuartJobId: null },
                    ],
                },
                {
                    $or: [
                        { stuartDispatchLockedAt: { $exists: false } },
                        { stuartDispatchLockedAt: null },
                        { stuartDispatchLockedAt: { $lt: new Date(Date.now() - STUART_DISPATCH_LOCK_MS) } },
                    ],
                },
            ],
        })
            .populate('restaurant', 'name address location country countryCode isNigeria isUk isItaly images phoneContact businessPhone phone phoneNumber rating')
            .populate('customer', 'name phoneNumber email profileImage')
            .populate('items.foodItem', 'name price image')
            .sort({ createdAt: -1 });
        // 1. Exclude orders that this rider has previously declined
        if (riderId && orders.length > 0) {
            orders = orders.filter((o) => {
                if (!o.declinedRiders || o.declinedRiders.length === 0)
                    return true;
                return !o.declinedRiders.some((id) => id.toString() === riderId.toString());
            });
        }
        // 2. Country-based filtering
        if (riderUser && orders.length > 0) {
            const isRiderNigeria = riderUser.isNigeria || riderUser.countryCode === 'NG' || String(riderUser.country || '').toLowerCase().includes('nigeria');
            const isRiderUk = riderUser.isUk || riderUser.countryCode === 'GB' || riderUser.countryCode === 'UK' || String(riderUser.country || '').toLowerCase().includes('uk') || String(riderUser.country || '').toLowerCase().includes('united kingdom');
            const isRiderItaly = riderUser.isItaly || riderUser.countryCode === 'IT' || String(riderUser.country || '').toLowerCase().includes('italy');
            orders = orders.filter((o) => {
                const rest = o.restaurant;
                if (!rest)
                    return true;
                const isRestNigeria = rest.isNigeria || rest.countryCode === 'NG' || String(rest.address?.country || rest.country || '').toLowerCase().includes('nigeria') || String(rest.address?.city || rest.address?.street || '').toLowerCase().includes('lagos');
                const isRestUk = rest.isUk || rest.countryCode === 'GB' || rest.countryCode === 'UK' || String(rest.address?.country || rest.country || '').toLowerCase().includes('uk') || String(rest.address?.city || rest.address?.street || '').toLowerCase().includes('london');
                const isRestItaly = rest.isItaly || rest.countryCode === 'IT' || String(rest.address?.country || rest.country || '').toLowerCase().includes('italy');
                if (isRiderNigeria)
                    return isRestNigeria || (!isRestUk && !isRestItaly);
                if (isRiderUk)
                    return isRestUk || (!isRestNigeria && !isRestItaly);
                if (isRiderItaly)
                    return isRestItaly || (!isRestNigeria && !isRestUk);
                return true;
            });
        }
        // 3. Proximity filtering (max 25km search radius)
        if (riderLat !== undefined && riderLng !== undefined && orders.length > 0) {
            const MAX_PICKUP_SEARCH_RADIUS_KM = 25;
            const nearbyOrders = orders.filter((o) => {
                const coords = o.restaurant?.location?.coordinates;
                if (!coords || coords.length < 2)
                    return true;
                const dist = this.calculateHaversineDistanceKm(riderLat, riderLng, coords[1], coords[0]);
                return dist <= MAX_PICKUP_SEARCH_RADIUS_KM;
            });
            return nearbyOrders.sort((a, b) => {
                const coordsA = a.restaurant?.location?.coordinates;
                const coordsB = b.restaurant?.location?.coordinates;
                const distA = coordsA?.length >= 2 ? this.calculateHaversineDistanceKm(riderLat, riderLng, coordsA[1], coordsA[0]) : 9999;
                const distB = coordsB?.length >= 2 ? this.calculateHaversineDistanceKm(riderLat, riderLng, coordsB[1], coordsB[0]) : 9999;
                return distA - distB;
            });
        }
        return orders;
    }
    /**
     * Log rider decline for an incoming job offer and re-dispatch to the next closest online courier
     */
    async declineDeliveryJob(orderId, riderId) {
        const order = await order_model_1.default.findById(orderId);
        if (!order) {
            throw new appError_1.default('Order not found', 404);
        }
        if (!order.declinedRiders) {
            order.declinedRiders = [];
        }
        const riderObjectId = new mongoose_1.default.Types.ObjectId(riderId);
        if (!order.declinedRiders.some((id) => id.toString() === riderId.toString())) {
            order.declinedRiders.push(riderObjectId);
            await order.save();
        }
        // Re-dispatch offer to next eligible nearby rider
        this.notifyNearbyRiders(order).catch((err) => {
            logger_1.default.error(`Failed to re-notify nearby riders after decline on order ${orderId}:`, err);
        });
        return order;
    }
    /**
     * Assign a rider to an order and dispatch push notifications to customer and outlet
     */
    async assignRider(orderId, riderId) {
        // 0. Enforce verification check: Rider must be approved by admin
        const rider = await user_model_1.default.findById(riderId);
        if (!rider || (rider.role === user_model_1.UserRole.RIDER && rider.riderVerificationStatus !== 'approved')) {
            throw new appError_1.default('You cannot accept deliveries until your verification documents have been approved by Admin.', 403);
        }
        // 1. Enforce single active delivery rule: A rider cannot go on more than one delivery at a time
        const existingActiveOrder = await order_model_1.default.findOne({
            rider: riderId,
            status: {
                $in: [
                    order_model_1.OrderStatus.COURIER_ASSIGNED,
                    order_model_1.OrderStatus.COURIER_COLLECTED,
                    order_model_1.OrderStatus.OUT_FOR_DELIVERY,
                ],
            },
        });
        if (existingActiveOrder) {
            throw new appError_1.default('You already have an ongoing delivery in progress. Please complete your current delivery before accepting another.', 400);
        }
        // 2. Stuart orders cannot be accepted by GoEatOne riders
        const existingOrder = await order_model_1.default.findById(orderId).select('deliveryProvider stuartJobId');
        if (existingOrder && (existingOrder.deliveryProvider === 'stuart' || existingOrder.stuartJobId)) {
            throw new appError_1.default('This order is being delivered by Stuart and cannot be assigned to a GoEatOne courier.', 400);
        }
        // 3. Atomic assignment: only accept if order is unassigned
        const order = await order_model_1.default.findOneAndUpdate({
            _id: orderId,
            rider: null,
            deliveryProvider: { $ne: 'stuart' },
            $and: [
                { $or: [{ stuartJobId: { $exists: false } }, { stuartJobId: null }] },
                {
                    $or: [
                        { stuartDispatchLockedAt: { $exists: false } },
                        { stuartDispatchLockedAt: null },
                        { stuartDispatchLockedAt: { $lt: new Date(Date.now() - STUART_DISPATCH_LOCK_MS) } },
                    ],
                },
            ],
            status: {
                $in: [
                    order_model_1.OrderStatus.ACCEPTED,
                    order_model_1.OrderStatus.PREPARING,
                    order_model_1.OrderStatus.READY,
                    order_model_1.OrderStatus.READY_FOR_COLLECTION,
                ],
            },
        }, { rider: riderId, status: order_model_1.OrderStatus.COURIER_ASSIGNED }, { returnDocument: 'after' }).populate('customer restaurant rider');
        if (!order) {
            throw new appError_1.default('This delivery is no longer available or has already been accepted by another courier.', 400);
        }
        // Double-check race condition: if concurrent assignment happened across multiple requests, rollback
        const riderActiveDeliveries = await order_model_1.default.find({
            rider: riderId,
            status: {
                $in: [
                    order_model_1.OrderStatus.COURIER_ASSIGNED,
                    order_model_1.OrderStatus.COURIER_COLLECTED,
                    order_model_1.OrderStatus.OUT_FOR_DELIVERY,
                ],
            },
        });
        const activeBatchKeys = new Set(riderActiveDeliveries.map(o => o.batchGroupId || o._id.toString()));
        if (activeBatchKeys.size > 1) {
            await order_model_1.default.findByIdAndUpdate(orderId, {
                $unset: { rider: 1 },
                status: order_model_1.OrderStatus.READY_FOR_COLLECTION,
            });
            throw new appError_1.default('You already have an ongoing delivery in progress. Please complete your current delivery before accepting another.', 400);
        }
        // 3. Batched Pickup Assignment: if this order is part of a batched multi-outlet group, link sibling orders to the same courier
        if (order.batchGroupId && order.isBatchedDelivery) {
            await order_model_1.default.updateMany({
                batchGroupId: order.batchGroupId,
                rider: null,
                _id: { $ne: order._id },
            }, { rider: riderId, status: order_model_1.OrderStatus.COURIER_ASSIGNED });
        }
        if (order) {
            // Notify all connected couriers that this job has been claimed so Rider Rush alert stops immediately
            try {
                const ioInstance = (0, io_1.getIO)();
                if (ioInstance) {
                    ioInstance.emit('JOB_TAKEN', {
                        orderId: order._id.toString(),
                        assignedRiderId: String(riderId),
                    });
                }
            }
            catch { }
            // Process courier pending earnings
            await settlement_service_1.default.processCourierAssigned(order, riderId);
            const riderUser = order.rider?._id ? order.rider : await user_model_1.default.findById(riderId);
            const riderName = riderUser?.name || 'A delivery rider';
            const shortId = order._id.toString().substring(0, 6).toUpperCase();
            const restaurantDoc = order.restaurant?._id ? order.restaurant : await restaurant_model_1.default.findById(order.restaurant);
            const restaurantName = restaurantDoc?.name || 'the restaurant';
            // 1. Send Push & In-app Notification to Customer
            const customerId = order.customer?._id
                ? order.customer._id.toString()
                : order.customer?.toString?.();
            if (customerId) {
                await notification_service_1.default.sendNotification(customerId, `Courier Assigned 🛵`, `${riderName} has accepted your order #${shortId} and is on their way to ${restaurantName}!`, {
                    orderId: order._id.toString(),
                    status: order_model_1.OrderStatus.COURIER_ASSIGNED,
                    type: 'RIDER_ASSIGNED',
                    rider: order.rider,
                }, userNotification_model_1.NotificationType.ORDER_UPDATE);
                // Emit Real-time Socket to Customer
                const riderObj = order.rider?.toObject ? order.rider.toObject() : order.rider;
                (0, io_1.emitToUser)(customerId, constants_1.SOCKET_EVENTS.RIDER_ASSIGNED, {
                    ...(typeof riderObj === 'object' ? riderObj : {}),
                    deliveryPin: order.deliveryPin,
                });
            }
            // 2. Send Push & In-app Notification to Restaurant Outlet
            if (restaurantDoc && restaurantDoc.owner) {
                const vendorOwnerId = restaurantDoc.owner?._id
                    ? restaurantDoc.owner._id.toString()
                    : restaurantDoc.owner?.toString?.();
                if (vendorOwnerId) {
                    await notification_service_1.default.sendNotification(vendorOwnerId, `Courier Assigned 🛵`, `${riderName} has accepted delivery for order #${shortId} and is en route for pickup.`, {
                        orderId: order._id.toString(),
                        status: order_model_1.OrderStatus.COURIER_ASSIGNED,
                        type: 'RIDER_ASSIGNED',
                        rider: order.rider,
                    }, userNotification_model_1.NotificationType.ORDER_UPDATE);
                    // Emit Real-time Socket to Vendor
                    (0, io_1.emitToUser)(vendorOwnerId, constants_1.SOCKET_EVENTS.RIDER_ASSIGNED, order.rider);
                }
            }
            // 3. Send Push & In-app Notification to Rider
            await notification_service_1.default.sendNotification(riderId, `Delivery Accepted! 🚀`, `You've accepted order #${shortId}. Head to ${restaurantName} to collect the order.`, {
                orderId: order._id.toString(),
                status: order_model_1.OrderStatus.COURIER_ASSIGNED,
                type: 'RIDER_ASSIGNED',
                restaurantName,
                orderShortId: shortId,
            }, userNotification_model_1.NotificationType.ORDER_UPDATE);
            // Emit Real-time Socket to Rider
            (0, io_1.emitToUser)(riderId, 'DELIVERY_ACCEPTED_CONFIRMATION', order);
        }
        return order;
    }
    async getCustomerOrders(customerId) {
        // Auto-cancel any stale payment_pending orders older than 5 minutes for this customer
        try {
            await order_model_1.default.updateMany({
                customer: customerId,
                status: order_model_1.OrderStatus.PAYMENT_PENDING,
                createdAt: { $lt: new Date(Date.now() - 5 * 60 * 1000) },
            }, {
                status: order_model_1.OrderStatus.CANCELLED,
                paymentStatus: 'failed',
                cancellationReason: 'Payment abandoned at checkout by customer',
                cancelledAt: new Date(),
            });
        }
        catch { }
        // Never return unconfirmed/unpaid payment_pending orders as customer orders
        return await order_model_1.default.find({
            customer: customerId,
            status: { $ne: order_model_1.OrderStatus.PAYMENT_PENDING },
        })
            .populate('restaurant', 'name address images image rating estimatedDeliveryTime isSponsored isSelfPickup hasDelivery location cuisine businessPhone phone phoneNumber phoneContact')
            .populate('rider', 'name phoneNumber profileImage vehicleType vehicleSpecs vehicleNumber')
            .populate('items.foodItem', 'name price image')
            .sort({ createdAt: -1 });
    }
    async getOrderById(orderId) {
        if (!orderId)
            return null;
        const targetId = orderId.includes(',') ? orderId.split(',')[0].trim() : orderId.trim();
        let order = null;
        // 1. Direct MongoDB ObjectId lookup
        if (mongoose_1.default.Types.ObjectId.isValid(targetId)) {
            order = await order_model_1.default.findById(targetId).populate('customer restaurant rider items.foodItem');
        }
        // 2. Reference format ORD_<orderObjectId>_<timestamp> or containing an embedded ObjectId
        if (!order && (targetId.startsWith('ORD_') || targetId.includes('_'))) {
            const parts = targetId.split('_');
            const potentialObjectId = parts.find((p) => mongoose_1.default.Types.ObjectId.isValid(p));
            if (potentialObjectId) {
                order = await order_model_1.default.findById(potentialObjectId).populate('customer restaurant rider items.foodItem');
            }
        }
        // 3. Search by paymentResult id, paymentReference, or exact transaction reference
        if (!order) {
            order = await order_model_1.default.findOne({
                $or: [
                    { 'paymentResult.id': targetId },
                    { 'paymentResult.reference': targetId },
                    { paymentReference: targetId },
                    { reference: targetId },
                    { batchGroupId: targetId },
                ],
            }).populate('customer restaurant rider items.foodItem');
        }
        // 4. Fallback search by shortId or tail of ObjectId
        if (!order && targetId.length >= 4 && targetId.length <= 12) {
            const cleanTarget = targetId.replace('#', '').trim();
            const recentOrders = await order_model_1.default.find().sort({ createdAt: -1 }).limit(100).populate('customer restaurant rider items.foodItem');
            order = (recentOrders.find((o) => o._id.toString().toUpperCase().endsWith(cleanTarget.toUpperCase())) || null);
        }
        if (!order)
            return null;
        if (order.rider) {
            try {
                const riderId = order.rider._id || order.rider;
                const riderObj = order.rider.toObject ? order.rider.toObject() : { ...order.rider };
                const onboarding = await riderOnboarding_model_1.default.findOne({ user: riderId }).select('vehicle deliveryMethod');
                // Prioritize rider user's own profile vehicleType, then onboarding vehicle/deliveryMethod, then default motorcycle
                const userVehicleType = riderObj.vehicleType || riderObj.vehicle?.vehicleType;
                const onboardingVehicleType = onboarding?.vehicle?.vehicleType || onboarding?.deliveryMethod;
                const resolvedVehicle = userVehicleType || onboardingVehicleType || 'motorcycle';
                riderObj.vehicleType = resolvedVehicle;
                riderObj.vehicle = {
                    ...(onboarding?.vehicle || {}),
                    vehicleType: resolvedVehicle,
                };
                order.rider = riderObj;
                order.courierVehicle = resolvedVehicle;
            }
            catch (err) {
                logger_1.default.warn('Failed to load rider onboarding vehicle details:', err);
            }
        }
        if (!order.deliveryPin && order.orderType !== 'pickup') {
            const generatedPin = Math.floor(1000 + Math.random() * 9000).toString();
            order.deliveryPin = generatedPin;
            await order_model_1.default.findByIdAndUpdate(order._id, { deliveryPin: generatedPin }).catch(() => { });
        }
        return order;
    }
    async getRestaurantOrders(restaurantId) {
        return await order_model_1.default.find({
            restaurant: restaurantId,
            $or: [
                { paymentStatus: 'completed' },
                { paymentMethod: order_model_1.PaymentMethod.CASH },
            ],
            status: { $ne: order_model_1.OrderStatus.PAYMENT_PENDING },
        })
            .populate('customer', 'name phoneNumber email')
            .populate('rider', 'name phoneNumber profileImage vehicleType vehicleSpecs vehicleNumber')
            .populate('items.foodItem', 'name price image')
            .sort({ createdAt: -1 });
    }
    async getRiderOrders(riderId) {
        return await order_model_1.default.find({ rider: riderId })
            .populate('restaurant', 'name address images image rating estimatedDeliveryTime location businessPhone phone phoneNumber phoneContact')
            .populate('customer', 'name phoneNumber email profileImage')
            .populate('rider', 'name phoneNumber profileImage vehicleType vehicleSpecs vehicleNumber')
            .populate('items.foodItem', 'name price image')
            .sort({ createdAt: -1 });
    }
    async reorder(orderId, customerId) {
        const originalOrder = await order_model_1.default.findById(orderId);
        if (!originalOrder)
            throw new appError_1.default('Original order not found', 404);
        if (originalOrder.customer.toString() !== customerId.toString()) {
            throw new appError_1.default('You are not authorized to reorder this order', 403);
        }
        // Create a new order object with same items and restaurant
        const newOrderData = {
            customer: customerId,
            restaurant: originalOrder.restaurant,
            items: originalOrder.items,
            totalAmount: originalOrder.totalAmount,
            deliveryFee: originalOrder.deliveryFee,
            deliveryAddress: originalOrder.deliveryAddress,
            paymentMethod: originalOrder.paymentMethod,
            status: order_model_1.OrderStatus.PENDING,
        };
        return await this.placeOrder(newOrderData);
    }
    /**
     * Verify delivery PIN and complete order delivery
     */
    async verifyDeliveryPin(orderId, pin, userId, role) {
        const order = await order_model_1.default.findById(orderId).populate('customer restaurant rider');
        if (!order) {
            throw new appError_1.default('Order not found', 404);
        }
        // Role check: Only assigned rider, outlet owner, or admin can verify delivery
        const isSuperAdmin = role === 'admin' || role === 'superadmin';
        const isAssignedRider = order.rider &&
            (order.rider._id?.toString() === userId || (order.rider?.toString?.() === userId));
        let isOutletOwner = false;
        if (role === 'vendor' && order.restaurant) {
            const restaurantId = order.restaurant?._id
                ? order.restaurant._id.toString()
                : order.restaurant?.toString?.();
            const restaurant = restaurantId ? await restaurant_model_1.default.findById(restaurantId) : null;
            if (restaurant && restaurant.owner && restaurant.owner.toString() === userId) {
                isOutletOwner = true;
            }
        }
        if (!isSuperAdmin && !isAssignedRider && !isOutletOwner) {
            throw new appError_1.default('You do not have authorization to confirm delivery for this order', 403);
        }
        if (order.status === order_model_1.OrderStatus.DELIVERED || order.status === order_model_1.OrderStatus.COMPLETED) {
            throw new appError_1.default('This order has already been marked as delivered', 400);
        }
        if (order.status === order_model_1.OrderStatus.CANCELLED || order.status === order_model_1.OrderStatus.REJECTED) {
            throw new appError_1.default('Cannot verify delivery for a cancelled or rejected order', 400);
        }
        // Defend against PIN brute forcing: Max 5 failed attempts per order
        const MAX_PIN_ATTEMPTS = 5;
        const currentAttempts = order.failedPinAttempts || 0;
        if (currentAttempts >= MAX_PIN_ATTEMPTS) {
            throw new appError_1.default('Too many incorrect PIN attempts. For security reasons, this order verification has been locked. Please contact support.', 429);
        }
        // Constant-time PIN verification
        const formattedInputPin = String(pin || '').trim();
        const actualPin = String(order.deliveryPin || '').trim();
        let isPinMatch = false;
        if (actualPin && formattedInputPin) {
            try {
                const inputBuf = Buffer.from(formattedInputPin);
                const actualBuf = Buffer.from(actualPin);
                isPinMatch = (inputBuf.length === actualBuf.length) && crypto_1.default.timingSafeEqual(inputBuf, actualBuf);
            }
            catch {
                isPinMatch = false;
            }
        }
        if (!isPinMatch) {
            await order_model_1.default.findByIdAndUpdate(orderId, { $inc: { failedPinAttempts: 1 } });
            const remainingAttempts = MAX_PIN_ATTEMPTS - (currentAttempts + 1);
            throw new appError_1.default(`Invalid delivery verification PIN. ${remainingAttempts} attempt(s) remaining before order verification is locked.`, 400);
        }
        order.deliveryPinVerified = true;
        order.deliveryPinVerifiedAt = new Date();
        order.failedPinAttempts = 0;
        await order.save();
        // Transition order status to DELIVERED through existing pipeline (notifies customer & triggers settlements)
        const updatedOrder = await this.updateOrderStatus(orderId, order_model_1.OrderStatus.DELIVERED, userId, role);
        return updatedOrder || order;
    }
    /**
     * Verify the Home Chef collection PIN at handover. The rider does not see the PIN;
     * the chef reads it to the rider and the rider enters it here.
     */
    async verifyCollectionPin(orderId, pin, userId, role) {
        const order = await order_model_1.default.findById(orderId);
        if (!order)
            throw new appError_1.default('Order not found', 404);
        if (!order.collectionPin) {
            throw new appError_1.default('This order does not use a collection PIN.', 400);
        }
        const riderId = order.rider?._id ? order.rider._id.toString() : order.rider?.toString();
        if (role !== 'admin' && role !== 'staff' && riderId !== userId?.toString()) {
            throw new appError_1.default('Only the assigned courier can verify this collection PIN.', 403);
        }
        if (order.collectionPinVerified)
            return order;
        const input = String(pin || '').trim();
        const actual = String(order.collectionPin).trim();
        if (!input || input !== actual) {
            throw new appError_1.default('Invalid collection PIN. Please check the PIN shown by the Home Chef.', 400);
        }
        order.collectionPinVerified = true;
        order.collectionPinVerifiedAt = new Date();
        await order.save();
        return order;
    }
    /**
     * Calculate real-time fee quote for single or multi-outlet carts
     */
    async quoteCheckoutFees(params) {
        const { outlets, deliveryCoordinates, deliveryAddressText, isPickup, customerId, deliveryMode } = params;
        const setting = await setting_model_1.default.findOne();
        const batchThresholdKm = setting?.batchPickupThresholdKm ?? 3.0;
        const maxGlobalRadius = setting?.maxDeliveryDistance ?? 15;
        // Fetch details for all outlets FIRST so fees resolve strictly by the outlet's country/currency
        const restaurantDocs = await restaurant_model_1.default.find({ _id: { $in: outlets.map((o) => o.restaurantId) } });
        const restaurantMap = new Map(restaurantDocs.map((r) => [r._id.toString(), r]));
        const primaryRestaurant = restaurantDocs[0];
        const quoteMarket = primaryRestaurant
            ? (0, regionalFees_1.resolveFeeMarketFromRestaurant)(primaryRestaurant)
            : (0, regionalFees_1.normalizeFeeMarket)(deliveryAddressText);
        const regional = (0, regionalFees_1.resolveRegionalFees)(setting, quoteMarket);
        const roundMoney = (val) => quoteMarket === 'NG' ? Math.round(val) : Math.round(val * 100) / 100;
        const isFixedMode = regional.deliveryFeeCalculationMode === 'fixed';
        const fixedFee = regional.fixedDeliveryFee;
        const baseFee = regional.deliveryBaseFee;
        const feePerKm = regional.deliveryFeePerKm;
        const serviceFee = regional.serviceFee;
        const smallOrderFee = regional.smallOrderFee;
        const smallOrderThreshold = regional.smallOrderFeeThreshold;
        const multiOutletExtraStopFee = regional.multiOutletExtraStopFee;
        if (isPickup) {
            return {
                isPickup: true,
                market: regional.market,
                currency: regional.currency,
                deliveryFee: 0,
                serviceFee: 0,
                smallOrderFee: 0,
                smallOrderFeeThreshold: smallOrderThreshold,
                totalFees: 0,
                routingMode: 'PICKUP',
                outlets: outlets.map((o) => ({ ...o, deliveryFee: 0, distanceKm: 0, withinRadius: true })),
            };
        }
        let customerCoords = deliveryCoordinates;
        if ((!customerCoords || customerCoords.length < 2 || (customerCoords[0] === 0 && customerCoords[1] === 0)) && deliveryAddressText) {
            const geocoded = await maps_service_1.default.geocodeAddress(deliveryAddressText);
            if (geocoded && geocoded.length >= 2)
                customerCoords = [geocoded[0], geocoded[1]];
        }
        const hasValidCoords = customerCoords && customerCoords.length >= 2 && !(customerCoords[0] === 0 && customerCoords[1] === 0);
        if (!hasValidCoords && !isFixedMode) {
            throw new appError_1.default('Valid delivery coordinates or address are required to calculate delivery fees.', 400);
        }
        const outletQuotes = [];
        let totalSubtotal = 0;
        for (const outletItem of outlets) {
            totalSubtotal += (outletItem.subtotal || 0);
            const restDoc = restaurantMap.get(outletItem.restaurantId);
            if (!restDoc) {
                throw new appError_1.default(`Restaurant not found: ${outletItem.restaurantId}`, 404);
            }
            if (restDoc.status !== restaurant_model_1.RestaurantStatus.ACTIVE || restDoc.isVerified === false) {
                throw new appError_1.default(`${restDoc.name} is coming soon and is not currently accepting orders. Checkout will be enabled once the outlet is verified by admin.`, 400);
            }
            const restCoords = restDoc.location?.coordinates;
            let haversineDistKm = 0;
            let withinRadius = true;
            const maxRadius = restDoc.deliveryRadius || maxGlobalRadius;
            const outletCurrency = String(restDoc.baseCurrency || '').toUpperCase();
            const curSymbol = outletCurrency === 'GBP' ? '£' : outletCurrency === 'EUR' ? '€' : outletCurrency === 'USD' ? '$' : '₦';
            if (customerCoords && customerCoords.length >= 2 && restCoords && restCoords.length >= 2) {
                haversineDistKm = this.calculateHaversineDistanceKm(restCoords[1], restCoords[0], customerCoords[1], customerCoords[0]);
                withinRadius = haversineDistKm <= maxRadius;
            }
            // Delivery fee computation: either fixed fee or dynamic distance (baseFee + distance * perKm)
            const maxDistanceCap = Number(setting?.maxDeliveryDistance) || 25;
            const effectiveDistKm = Math.min(haversineDistKm, maxDistanceCap);
            const computedFee = isFixedMode
                ? roundMoney(fixedFee)
                : roundMoney(baseFee + (effectiveDistKm * feePerKm));
            const maxDeliveryFeeCap = roundMoney(baseFee + (maxDistanceCap * feePerKm));
            let singleTripFee = Math.min(computedFee, maxDeliveryFeeCap);
            // 1. Restaurant-Sponsored Free Delivery Campaign
            let isRestaurantSponsored = false;
            let restaurantSubsidy = 0;
            if (restDoc.hasFreeDelivery) {
                const minOrder = Number(restDoc.freeDeliveryMinOrder) || 0;
                if (minOrder === 0 || outletItem.subtotal >= minOrder) {
                    isRestaurantSponsored = true;
                    const coverage = restDoc.freeDeliverySubsidyCoverage || 'full';
                    restaurantSubsidy = coverage === 'full' ? singleTripFee : Math.min(singleTripFee, Number(restDoc.freeDeliveryFixedSubsidy) || 0);
                    singleTripFee = Math.max(0, singleTripFee - restaurantSubsidy);
                }
            }
            // 2. Free-Delivery Distance & Basket Threshold Tier Structure (Country-Isolated Platform Tiers)
            let isFreeTierApplied = false;
            let matchedTier = null;
            let freeTierHint = '';
            let freeTierMessage = '';
            if (!isRestaurantSponsored && setting?.enableFreeDeliveryTiers !== false) {
                const tiers = (regional.freeDeliveryTiers && regional.freeDeliveryTiers.length > 0)
                    ? [...regional.freeDeliveryTiers].sort((a, b) => a.maxDistanceKm - b.maxDistanceKm)
                    : [];
                const applicableTier = tiers.find((t) => effectiveDistKm <= t.maxDistanceKm);
                if (applicableTier) {
                    matchedTier = applicableTier;
                    if (outletItem.subtotal >= applicableTier.minBasketAmount) {
                        isFreeTierApplied = true;
                        singleTripFee = 0;
                        freeTierMessage = `Free delivery unlocked! (Orders ≥ ${curSymbol}${applicableTier.minBasketAmount.toLocaleString()} within ${applicableTier.maxDistanceKm}km)`;
                    }
                    else {
                        const needed = applicableTier.minBasketAmount - outletItem.subtotal;
                        freeTierHint = `Add ${curSymbol}${needed.toLocaleString()} more for FREE delivery (within ${applicableTier.maxDistanceKm}km)`;
                    }
                }
            }
            outletQuotes.push({
                restaurantId: outletItem.restaurantId,
                restaurantName: restDoc.name,
                coordinates: restCoords,
                distanceKm: Number(haversineDistKm.toFixed(2)),
                deliveryRadius: maxRadius,
                withinRadius,
                singleTripFee,
                currency: outletCurrency || 'NGN',
                subtotal: outletItem.subtotal,
                isRestaurantSponsored,
                restaurantSubsidy,
                isFreeTierApplied,
                matchedTier,
                freeTierHint,
                freeTierMessage,
            });
        }
        // Single outlet vs Multi-outlet routing determination
        let routingMode = 'SINGLE_OUTLET';
        let totalDeliveryFee = 0;
        let outletDistanceKm = 0;
        if (outletQuotes.length === 1) {
            routingMode = 'SINGLE_OUTLET';
            totalDeliveryFee = outletQuotes[0].singleTripFee;
        }
        else {
            // Pairwise distance between Outlet A and Outlet B
            const restA = outletQuotes[0];
            const restB = outletQuotes[1];
            if (restA.coordinates && restB.coordinates && restA.coordinates.length >= 2 && restB.coordinates.length >= 2) {
                outletDistanceKm = Number(this.calculateHaversineDistanceKm(restA.coordinates[1], restA.coordinates[0], restB.coordinates[1], restB.coordinates[0]).toFixed(2));
            }
            if (outletDistanceKm <= batchThresholdKm) {
                // Approach 1: Single Rider (Batched Pickup)
                routingMode = 'BATCHED_PICKUP';
                const totalBatchedDist = outletDistanceKm + Math.max(restA.distanceKm, restB.distanceKm);
                totalDeliveryFee = isFixedMode
                    ? roundMoney(fixedFee + multiOutletExtraStopFee)
                    : roundMoney(baseFee + (totalBatchedDist * feePerKm) + multiOutletExtraStopFee);
                // If all outlets qualify for free delivery, waive batched delivery fee
                if (outletQuotes.every((o) => o.singleTripFee === 0)) {
                    totalDeliveryFee = 0;
                }
            }
            else {
                // Approach 2: Split Delivery (Multiple Riders)
                routingMode = 'SPLIT_DELIVERY';
                totalDeliveryFee = outletQuotes.reduce((sum, o) => sum + o.singleTripFee, 0);
            }
        }
        // Express / Priority Delivery Surcharge
        const isExpressMode = Boolean(deliveryMode === 'Express' || deliveryMode === 'Priority');
        const expressSurcharge = (isExpressMode && setting?.enableExpressDelivery !== false)
            ? (Number(regional.expressDeliverySurcharge) || 0)
            : 0;
        if (isExpressMode && expressSurcharge > 0) {
            totalDeliveryFee = roundMoney(totalDeliveryFee + expressSurcharge);
        }
        const appliedSmallOrderFee = smallOrderThreshold > 0 && totalSubtotal < smallOrderThreshold ? smallOrderFee : 0;
        const totalFees = roundMoney(totalDeliveryFee + serviceFee + appliedSmallOrderFee);
        const estimatedTotal = roundMoney(totalSubtotal + totalFees);
        // Check First Bite status for quote
        const envVal = String(process.env.FIRST_BITE_FREE_ORDER_ENABLED || '').trim().toLowerCase().replace(/['"]/g, '');
        const isFirstBiteCampaignLive = (setting?.firstBiteEnabled === true) || envVal === 'true' || envVal === '1' || envVal === 'yes';
        let isFirstBiteEligible = false;
        let firstBiteDiscount = 0;
        if (isFirstBiteCampaignLive && customerId) {
            const cust = await user_model_1.default.findById(customerId);
            if (cust) {
                const isStaffOrTester = cust.role === 'admin' || cust.role === 'staff';
                const priorFirstBiteOrder = await order_model_1.default.findOne({
                    customer: customerId,
                    isFirstBiteFreeOrder: true,
                    status: { $nin: [order_model_1.OrderStatus.CANCELLED, order_model_1.OrderStatus.REJECTED] },
                });
                const hasRedeemed = Boolean(cust.hasUsedFirstBiteFreeOrder) || Boolean(priorFirstBiteOrder);
                if (!hasRedeemed || isStaffOrTester) {
                    isFirstBiteEligible = true;
                    const isTotallyFree = setting?.firstBiteIsTotallyFree !== false;
                    const maxCap = regional.firstBiteMaxFreeAmount || 0;
                    if (isTotallyFree) {
                        firstBiteDiscount = Math.min(estimatedTotal, maxCap);
                    }
                    else {
                        firstBiteDiscount = Math.min(totalSubtotal, maxCap);
                    }
                }
            }
        }
        const hasAnyFreeTierApplied = outletQuotes.some((o) => o.isFreeTierApplied);
        const hasAnyRestaurantSponsored = outletQuotes.some((o) => o.isRestaurantSponsored);
        const activeTierHint = outletQuotes.find((o) => o.freeTierHint)?.freeTierHint || '';
        const activeTierMessage = outletQuotes.find((o) => o.freeTierMessage)?.freeTierMessage || '';
        return {
            isPickup: false,
            routingMode,
            outletDistanceKm,
            batchThresholdKm,
            currency: outletQuotes[0]?.currency || 'NGN',
            totalDeliveryFee,
            baseDeliveryFee: isExpressMode ? totalDeliveryFee - expressSurcharge : totalDeliveryFee,
            isExpressDelivery: isExpressMode,
            expressDeliverySurcharge: expressSurcharge,
            isFreeDeliveryTierApplied: hasAnyFreeTierApplied,
            freeDeliveryHint: activeTierHint,
            freeDeliveryMessage: activeTierMessage,
            isRestaurantSponsoredDelivery: hasAnyRestaurantSponsored,
            serviceFee,
            smallOrderFee: appliedSmallOrderFee,
            smallOrderFeeThreshold: smallOrderThreshold,
            totalFees,
            estimatedTotal: Math.max(0, estimatedTotal - firstBiteDiscount),
            originalTotal: estimatedTotal,
            isFirstBiteEligible,
            firstBiteDiscount,
            firstBiteCampaignTitle: setting?.firstBiteCampaignTitle || 'Your First Bite is on Us',
            firstBiteDescription: setting?.firstBiteDescription || 'Enjoy your first meal on us as a welcome gift from Go-Eat!',
            outlets: outletQuotes,
        };
    }
    /**
     * Process a multi-outlet cart checkout with Batched Pickup or Split Delivery routing
     */
    async processMultiOutletCheckout(payload) {
        const { customerId, subOrders, deliveryAddress, paymentMethod, deliveryMode, deliveryTime, deliveryNotes, tipAmount, orderType, promoCode, deliveryOption } = payload;
        if (!subOrders || subOrders.length === 0) {
            throw new appError_1.default('No sub-orders provided for checkout', 400);
        }
        // If single outlet, place normal order
        if (subOrders.length === 1) {
            const singleOrder = await this.placeOrder({
                customer: customerId,
                restaurant: subOrders[0].restaurant,
                items: subOrders[0].items,
                totalAmount: subOrders[0].totalAmount,
                deliveryAddress,
                paymentMethod,
                deliveryMode,
                deliveryTime,
                deliveryNotes,
                tipAmount: tipAmount || 0,
                orderType: orderType || 'delivery',
                promoCode,
                deliveryOption,
            });
            return {
                routingMode: 'SINGLE_OUTLET',
                orders: [singleOrder],
                totalCharged: singleOrder.totalAmount,
                totalDeliveryFee: singleOrder.deliveryFee || 0,
            };
        }
        // Multi-outlet checkout: Quote fees and determine routing mode
        const quote = await this.quoteCheckoutFees({
            outlets: subOrders.map((o) => ({
                restaurantId: o.restaurant,
                subtotal: o.totalAmount,
                itemCount: o.items.length,
            })),
            deliveryCoordinates: deliveryAddress?.coordinates,
            deliveryAddressText: deliveryAddress?.address || deliveryAddress?.street,
            isPickup: orderType === 'pickup',
            customerId,
            deliveryMode,
        });
        const batchGroupId = 'BATCH_' + crypto_1.default.randomBytes(6).toString('hex').toUpperCase();
        const isBatched = quote.routingMode === 'BATCHED_PICKUP';
        const createdOrders = [];
        // Distribute delivery fee among sub-orders:
        // If batched, assign full fee to first sub-order and 0 to subsequent
        for (let i = 0; i < subOrders.length; i++) {
            const sub = subOrders[i];
            const assignedDeliveryFee = isBatched
                ? (i === 0 ? (quote.totalDeliveryFee || 0) : 0)
                : (quote.outlets[i]?.singleTripFee || 0);
            const assignedTip = i === 0 ? (tipAmount || 0) : 0;
            const assignedServiceFee = i === 0 ? quote.serviceFee : 0;
            const orderData = {
                customer: customerId,
                restaurant: sub.restaurant,
                items: sub.items,
                totalAmount: sub.totalAmount + assignedDeliveryFee + assignedTip + assignedServiceFee + (i === 0 ? (quote.smallOrderFee || 0) : 0),
                deliveryFee: assignedDeliveryFee,
                serviceFee: assignedServiceFee,
                smallOrderFee: i === 0 ? quote.smallOrderFee : 0,
                deliveryOption: deliveryOption || 'standard',
                tipAmount: assignedTip,
                distanceKm: quote.outlets[i]?.distanceKm || 0,
                batchGroupId,
                isBatchedDelivery: isBatched,
                batchSequence: i + 1,
                splitDelivery: !isBatched,
                isExpressDelivery: Boolean(quote.isExpressDelivery),
                expressDeliveryFee: quote.isExpressDelivery && i === 0 ? quote.expressDeliverySurcharge : 0,
                isFreeDeliveryTierApplied: Boolean(quote.outlets[i]?.isFreeTierApplied),
                freeDeliveryTierDistanceKm: quote.outlets[i]?.matchedTier?.maxDistanceKm,
                freeDeliveryTierMinBasket: quote.outlets[i]?.matchedTier?.minBasketAmount,
                isRestaurantSponsoredDelivery: Boolean(quote.outlets[i]?.isRestaurantSponsored),
                deliverySubsidyAmount: quote.outlets[i]?.restaurantSubsidy || 0,
                deliveryAddress,
                paymentMethod,
                deliveryMode,
                deliveryTime,
                deliveryNotes,
                orderType: orderType || 'delivery',
                promoCode: i === 0 ? promoCode : undefined,
            };
            const created = await this.placeOrder(orderData, { preservePrecomputedFees: true });
            createdOrders.push(created);
        }
        const totalCharged = createdOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
        return {
            batchGroupId,
            routingMode: quote.routingMode,
            orders: createdOrders,
            totalCharged,
            totalDeliveryFee: quote.totalDeliveryFee || 0,
        };
    }
    /**
     * Get pre-confirmation cancellation transparency preview for an active order
     */
    async getCancellationPreview(orderId, userId) {
        const order = await order_model_1.default.findById(orderId).populate('customer restaurant');
        if (!order) {
            throw new appError_1.default('Order not found', 404);
        }
        const customerId = order.customer?._id
            ? order.customer._id.toString()
            : order.customer ? order.customer.toString() : '';
        if (customerId !== userId.toString()) {
            const requestingUser = await user_model_1.default.findById(userId);
            if (!requestingUser || requestingUser.role !== 'admin') {
                throw new appError_1.default('You are not authorized to view cancellation preview for this order', 403);
            }
        }
        const preview = settlement_service_1.default.calculateCancellationPreview(order);
        return {
            orderId: order._id,
            orderStatus: order.status,
            currency: preview.currency || order.currency || 'NGN',
            totalAmount: order.totalAmount,
            deliveryFee: order.deliveryFee || 0,
            paymentMethod: order.paymentMethod,
            ...preview,
        };
    }
    /**
     * Report an issue for a delivered order within 24 hours to claim a partial refund
     */
    async reportOrderIssue(orderId, userId, data) {
        const order = await order_model_1.default.findById(orderId).populate('customer restaurant');
        if (!order) {
            throw new appError_1.default('Order not found', 404);
        }
        const customerId = order.customer?._id
            ? order.customer._id.toString()
            : order.customer ? order.customer.toString() : '';
        if (customerId !== userId.toString()) {
            const requestingUser = await user_model_1.default.findById(userId);
            if (!requestingUser || requestingUser.role !== 'admin') {
                throw new appError_1.default('You are not authorized to report an issue on this order', 403);
            }
        }
        // 1. Verify order status is DELIVERED or COMPLETED
        if (order.status !== order_model_1.OrderStatus.DELIVERED && order.status !== order_model_1.OrderStatus.COMPLETED) {
            throw new appError_1.default('Issues and partial refunds can only be reported on delivered orders', 400);
        }
        // 2. Verify 24-hour delivery window
        const deliveryTimestamp = order.deliveredAt ? new Date(order.deliveredAt).getTime() : new Date(order.updatedAt || Date.now()).getTime();
        const now = Date.now();
        const twentyFourHoursMs = 24 * 60 * 60 * 1000;
        if (now - deliveryTimestamp > twentyFourHoursMs) {
            throw new appError_1.default('Partial refund claims must be submitted within 24 hours of delivery. Please contact customer support.', 400);
        }
        // 3. Validate reason
        const validReasons = ['missing_item', 'wrong_item', 'damaged_item', 'food_quality', 'other'];
        if (!data.reason || !validReasons.includes(data.reason)) {
            throw new appError_1.default('Invalid issue reason. Must be one of: missing_item, wrong_item, damaged_item, food_quality, other', 400);
        }
        // 4. Validate photo requirements:
        // Physical issues (wrong item, damaged, food quality) require photo evidence.
        // Missing items explicitly do NOT require photo evidence (customers cannot photo missing food).
        const photoEvidence = data.photoUrls || [];
        if (['wrong_item', 'damaged_item', 'food_quality'].includes(data.reason)) {
            if (!photoEvidence || photoEvidence.length === 0) {
                throw new appError_1.default('Photo evidence is required when reporting damaged, incorrect, or food quality issues.', 400);
            }
        }
        // 4b. Verify order was actually paid via non-cash gateway before issuing refunds
        const isPaidNonCash = order.paymentStatus === 'completed' &&
            String(order.paymentMethod || '').toLowerCase() !== 'cash' &&
            !order.isFirstBiteFreeOrder;
        // Track already-refunded item IDs across previous issue reports to prevent repeat refund exploits
        const alreadyRefundedItemKeys = new Set();
        for (const prevIssue of (order.issuesReported || [])) {
            if (prevIssue?.refundStatus === 'rejected')
                continue;
            for (const prevItem of prevIssue?.affectedItems || []) {
                const key = prevItem.foodItem?._id
                    ? prevItem.foodItem._id.toString()
                    : prevItem.foodItem
                        ? prevItem.foodItem.toString()
                        : '';
                if (key)
                    alreadyRefundedItemKeys.add(key);
            }
        }
        // 5. Match affected items and calculate refund claim amount
        const selectedItemIds = data.itemIds || [];
        const matchedItems = [];
        let calculatedRefund = 0;
        if (selectedItemIds.length > 0) {
            for (const ordItem of order.items) {
                const foodIdStr = ordItem.foodItem?._id
                    ? ordItem.foodItem._id.toString()
                    : ordItem.foodItem ? ordItem.foodItem.toString() : '';
                const orderItemId = ordItem._id ? ordItem._id.toString() : '';
                if (selectedItemIds.includes(foodIdStr) || selectedItemIds.includes(orderItemId)) {
                    if (foodIdStr && alreadyRefundedItemKeys.has(foodIdStr)) {
                        throw new appError_1.default(`An issue refund has already been claimed for "${ordItem.name}".`, 400);
                    }
                    const itemTotal = (ordItem.price || 0) * (ordItem.quantity || 1);
                    calculatedRefund += itemTotal;
                    matchedItems.push({
                        foodItem: ordItem.foodItem,
                        name: ordItem.name,
                        quantity: ordItem.quantity,
                        price: ordItem.price,
                    });
                }
            }
        }
        // Cap cumulative refund strictly at remaining refundable order balance
        const remainingRefundable = Math.max(0, (order.totalAmount || 0) - (order.refundAmount || 0));
        calculatedRefund = isPaidNonCash ? Math.min(calculatedRefund, remainingRefundable) : 0;
        const issueRecord = {
            reason: data.reason,
            affectedItems: matchedItems,
            photoEvidence,
            details: data.notes || data.customReason || '',
            refundAmount: calculatedRefund,
            refundStatus: (calculatedRefund > 0 ? 'processed' : 'pending'),
            createdAt: new Date(),
        };
        if (!order.issuesReported) {
            order.issuesReported = [];
        }
        order.issuesReported.push(issueRecord);
        // Process gateway refund directly to original payment method (Stripe / Bachs / Monnify)
        if (calculatedRefund > 0) {
            await payment_service_1.default.processGatewayRefund(order, calculatedRefund, `Customer partial refund for ${data.reason.replace('_', ' ')}: #${order._id.toString().slice(-6).toUpperCase()}`);
            order.refundAmount = (order.refundAmount || 0) + calculatedRefund;
        }
        await order.save();
        const shortId = order._id.toString().substring(0, 6).toUpperCase();
        const orderCurrencyUpper = String(order.currency || order.restaurant?.baseCurrency || '').toUpperCase();
        const restCode = String(order.restaurant?.countryCode || order.restaurant?.address?.countryCode || '').toUpperCase();
        const resolvedCurrency = orderCurrencyUpper === 'EUR' || restCode === 'IT' || order.restaurant?.isItaly
            ? 'EUR'
            : orderCurrencyUpper === 'GBP' || restCode === 'GB' || restCode === 'UK' || order.restaurant?.isUk
                ? 'GBP'
                : 'NGN';
        const isNigeria = resolvedCurrency === 'NGN';
        const currencySymbol = resolvedCurrency === 'EUR' ? '€' : resolvedCurrency === 'GBP' ? '£' : '₦';
        const formattedRefund = isNigeria ? Math.round(calculatedRefund).toLocaleString() : calculatedRefund.toFixed(2);
        // Notify customer
        if (customerId) {
            await notification_service_1.default.sendNotification(customerId, `Issue Report Received 📋`, calculatedRefund > 0
                ? `We processed a partial refund of ${currencySymbol}${formattedRefund} to your original payment method for order #${shortId}.`
                : `Your report for order #${shortId} has been received and our support team will review it.`, { orderId: order._id.toString(), type: 'ORDER_ISSUE_REPORTED', refundAmount: calculatedRefund }, userNotification_model_1.NotificationType.ORDER_UPDATE);
        }
        return {
            success: true,
            message: calculatedRefund > 0
                ? `Refund of ${currencySymbol}${formattedRefund} has been issued to your original payment method.`
                : `Your issue report has been submitted to support.`,
            issue: issueRecord,
            refundAmount: calculatedRefund,
        };
    }
    /**
     * Updates traffic delay status for an active delivery order
     */
    async updateTrafficStatus(orderId, riderId, isInTraffic, additionalMinutes = 10) {
        const order = await order_model_1.default.findById(orderId)
            .populate('customer', 'name phoneNumber email fcmToken')
            .populate('rider', 'name phoneNumber vehicleType');
        if (!order) {
            throw new appError_1.default('Order not found', 404);
        }
        if (order.rider && order.rider._id?.toString() !== riderId.toString()) {
            throw new appError_1.default('Unauthorized: You are not assigned to this delivery', 403);
        }
        order.isInTraffic = isInTraffic;
        order.trafficDelayMinutes = isInTraffic ? additionalMinutes : 0;
        order.trafficReportedAt = new Date();
        let revisedEtaString = '';
        if (order.estimatedDeliveryTime) {
            const currentEta = new Date(order.estimatedDeliveryTime).getTime();
            const adjustmentMs = (isInTraffic ? additionalMinutes : -additionalMinutes) * 60 * 1000;
            const revisedEta = new Date(currentEta + adjustmentMs);
            order.estimatedDeliveryTime = revisedEta;
            revisedEtaString = revisedEta.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
        await order.save();
        const shortId = order._id.toString().slice(-6).toUpperCase();
        const customerId = order.customer?._id
            ? order.customer._id.toString()
            : order.customer?.toString?.();
        if (customerId) {
            const title = isInTraffic ? 'Courier Delayed in Traffic 🚦' : 'Traffic Cleared 🛵';
            const body = isInTraffic
                ? `Your courier is caught in traffic for order #${shortId}. Estimated delivery updated${revisedEtaString ? ` (~${revisedEtaString})` : ''} (+${additionalMinutes}m).`
                : `Traffic has cleared for order #${shortId}! Your courier is moving smoothly towards you.`;
            await notification_service_1.default.sendNotification(customerId, title, body, {
                orderId: order._id.toString(),
                type: 'ORDER_TRAFFIC_ALERT',
                isInTraffic,
                trafficDelayMinutes: isInTraffic ? additionalMinutes : 0,
                estimatedDeliveryTime: order.estimatedDeliveryTime ? order.estimatedDeliveryTime.toISOString() : undefined,
            }, userNotification_model_1.NotificationType.ORDER_UPDATE);
            // Real-time socket event to customer
            (0, io_1.emitToUser)(customerId, 'order_traffic_update', {
                orderId: order._id.toString(),
                isInTraffic,
                trafficDelayMinutes: isInTraffic ? additionalMinutes : 0,
                estimatedDeliveryTime: order.estimatedDeliveryTime,
                message: body,
            });
        }
        return {
            orderId: order._id,
            isInTraffic: order.isInTraffic,
            trafficDelayMinutes: order.trafficDelayMinutes,
            estimatedDeliveryTime: order.estimatedDeliveryTime,
        };
    }
}
exports.default = new OrderService();
