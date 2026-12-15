"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const foodItem_model_1 = __importDefault(require("../models/foodItem.model"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const subscription_model_1 = require("../models/subscription.model");
const appError_1 = __importDefault(require("../utils/appError"));
const logger_1 = __importDefault(require("../utils/logger"));
const email_service_1 = __importDefault(require("./email.service"));
const notification_service_1 = __importDefault(require("./notification.service"));
const DAY_MS = 24 * 60 * 60 * 1000;
class FoundingPartnerService {
    /** Listing allowance for a plan tier. 0 means unlimited. */
    async getPlanListingLimit(planTier) {
        const setting = await setting_model_1.default.findOne();
        if (planTier === 'unlimited')
            return Number(setting?.listingLimitUnlimited ?? 0) || 0;
        if (planTier === 'plus')
            return Number(setting?.listingLimitPlus ?? 5000) || 0;
        return Number(setting?.listingLimitPayg ?? 1000) || 0;
    }
    isFoundingActive(restaurant) {
        if (!restaurant?.isFoundingPartner)
            return false;
        if (!restaurant.foundingPartnerOfferExpiresAt)
            return false;
        return new Date() <= new Date(restaurant.foundingPartnerOfferExpiresAt);
    }
    /** Founding partners get unlimited active listings while the programme runs. */
    async getEffectiveListingLimit(restaurant) {
        if (this.isFoundingActive(restaurant))
            return 0;
        return this.getPlanListingLimit(restaurant?.subscriptionPlan);
    }
    getStatus(restaurant) {
        const startedAt = restaurant?.foundingPartnerStartedAt
            ? new Date(restaurant.foundingPartnerStartedAt)
            : null;
        const expiresAt = restaurant?.foundingPartnerOfferExpiresAt
            ? new Date(restaurant.foundingPartnerOfferExpiresAt)
            : null;
        const now = new Date();
        if (!startedAt || !expiresAt) {
            return {
                isActive: false,
                state: 'not_enrolled',
                startedAt: null,
                expiresAt: null,
                remainingDays: 0,
                totalDays: 0,
                elapsedDays: 0,
            };
        }
        const totalDays = Math.max(0, Math.ceil((expiresAt.getTime() - startedAt.getTime()) / DAY_MS));
        const elapsedDays = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / DAY_MS));
        const remainingDays = Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS));
        const isActive = now <= expiresAt;
        return {
            isActive,
            state: !isActive ? 'expired' : remainingDays <= 14 ? 'expiring_soon' : 'active',
            startedAt,
            expiresAt,
            remainingDays,
            totalDays,
            elapsedDays: Math.min(elapsedDays, totalDays),
        };
    }
    /** Emails and in-app notifications the partner about programme changes. */
    async notifyPartner(restaurant, event, extra) {
        try {
            const owner = restaurant?.owner && restaurant.owner.email ? restaurant.owner : null;
            const recipient = owner?.email || restaurant?.businessEmail || restaurant?.email;
            const status = this.getStatus(restaurant);
            const titles = {
                activated: 'Founding Partners Programme activated 👑',
                extended: 'Founding Partners Programme extended',
                ended: 'Founding Partners Programme ended',
                expired: 'Founding Partners Programme expired',
                expiring_soon: 'Founding Partners Programme ending soon ⏳',
            };
            const messages = {
                activated: `Congratulations! ${restaurant?.name || 'Your outlet'} is now a Founding Partner with 0% commission and unlimited listings.`,
                extended: `Your Founding Partners Programme now runs until ${status.expiresAt ? new Date(status.expiresAt).toLocaleDateString() : 'the new expiry date'}.`,
                ended: `The programme has been ended for ${restaurant?.name || 'your outlet'}. Your listing allowance now follows your plan.`,
                expired: `The programme has ended. ${extra?.hiddenListings ? `${extra.hiddenListings} listing(s) above your plan allowance are now hidden (not deleted).` : 'Your listing allowance now follows your plan.'}`,
                expiring_soon: `Your programme ends in ${status.remainingDays} day(s). Review your listings before your plan allowance applies.`,
            };
            if (recipient) {
                await email_service_1.default.sendFoundingPartnerProgrammeUpdate(recipient, {
                    partnerName: owner?.name || restaurant?.name || 'Partner',
                    restaurantName: restaurant?.name || 'Your outlet',
                    event,
                    expiresAt: status.expiresAt ? new Date(status.expiresAt).toLocaleDateString('en-GB') : undefined,
                    remainingDays: status.remainingDays,
                    hiddenListings: extra?.hiddenListings,
                    planName: (restaurant?.subscriptionPlan || 'payg').toUpperCase(),
                    note: extra?.note,
                });
            }
            if (owner?._id) {
                await notification_service_1.default.sendNotification(owner._id.toString(), titles[event], messages[event], { type: 'founding_partner_update', event, restaurantId: restaurant?._id?.toString() });
            }
        }
        catch (err) {
            logger_1.default.warn(`Founding partner ${event} notification failed: ${err?.message || err}`);
        }
    }
    async syncSubscriptionPromo(restaurantId, active, expiresAt) {
        await subscription_model_1.OutletSubscription.updateOne({ restaurantId }, {
            $set: {
                isFoundingPartnerPromo: active,
                ...(expiresAt ? { foundingPartnerPromoEnd: expiresAt } : {}),
            },
        });
    }
    async activate(restaurantId, admin, options) {
        const restaurant = await restaurant_model_1.default.findById(restaurantId).populate('owner', 'name email');
        if (!restaurant)
            throw new appError_1.default('Restaurant not found', 404);
        if (this.isFoundingActive(restaurant)) {
            throw new appError_1.default('This partner is already enrolled in the Founding Partners Programme.', 400);
        }
        const setting = await setting_model_1.default.findOne();
        const months = Number(options?.months) > 0
            ? Number(options?.months)
            : Number(setting?.foundingPartnerDefaultMonths) || 3;
        const now = new Date();
        const expiry = new Date(now);
        expiry.setMonth(expiry.getMonth() + months);
        restaurant.isFoundingPartner = true;
        restaurant.foundingPartnerStartedAt = now;
        restaurant.foundingPartnerOfferExpiresAt = expiry;
        restaurant.foundingPartnerExpiryNoticeSentAt = undefined;
        restaurant.foundingPartnerHistory = [
            ...(restaurant.foundingPartnerHistory || []),
            {
                action: 'activated',
                at: now,
                by: admin?._id,
                byName: admin?.name || admin?.email,
                months,
                previousExpiry: restaurant.foundingPartnerOfferExpiresAt,
                newExpiry: expiry,
                note: options?.note,
            },
        ];
        await restaurant.save();
        await this.syncSubscriptionPromo(restaurant._id, true, expiry);
        // A founding partner gets unlimited listings — restore anything the previous
        // allowance had hidden (seller-hidden products stay hidden).
        await this.enforceListingAllowance(restaurant._id.toString());
        await this.notifyPartner(restaurant, 'activated', { note: options?.note });
        return { restaurant, status: this.getStatus(restaurant) };
    }
    async extend(restaurantId, admin, options) {
        const restaurant = await restaurant_model_1.default.findById(restaurantId).populate('owner', 'name email');
        if (!restaurant)
            throw new appError_1.default('Restaurant not found', 404);
        const days = Math.max(0, Number(options?.days) || 0);
        const months = Math.max(0, Number(options?.months) || 0);
        if (days === 0 && months === 0) {
            throw new appError_1.default('Provide a number of days or months to extend the programme.', 400);
        }
        const now = new Date();
        const previousExpiry = restaurant.foundingPartnerOfferExpiresAt
            ? new Date(restaurant.foundingPartnerOfferExpiresAt)
            : now;
        // Extending an expired programme restarts it from today.
        const base = previousExpiry > now ? previousExpiry : now;
        const newExpiry = new Date(base);
        if (months > 0)
            newExpiry.setMonth(newExpiry.getMonth() + months);
        if (days > 0)
            newExpiry.setDate(newExpiry.getDate() + days);
        restaurant.isFoundingPartner = true;
        if (!restaurant.foundingPartnerStartedAt)
            restaurant.foundingPartnerStartedAt = now;
        restaurant.foundingPartnerOfferExpiresAt = newExpiry;
        restaurant.foundingPartnerExpiryNoticeSentAt = undefined;
        restaurant.foundingPartnerHistory = [
            ...(restaurant.foundingPartnerHistory || []),
            {
                action: 'extended',
                at: now,
                by: admin?._id,
                byName: admin?.name || admin?.email,
                days: days || undefined,
                months: months || undefined,
                previousExpiry,
                newExpiry,
                note: options?.note,
            },
        ];
        await restaurant.save();
        await this.syncSubscriptionPromo(restaurant._id, true, newExpiry);
        await this.enforceListingAllowance(restaurant._id.toString());
        await this.notifyPartner(restaurant, 'extended', { note: options?.note });
        return { restaurant, status: this.getStatus(restaurant) };
    }
    async end(restaurantId, admin, options) {
        const restaurant = await restaurant_model_1.default.findById(restaurantId).populate('owner', 'name email');
        if (!restaurant)
            throw new appError_1.default('Restaurant not found', 404);
        const now = new Date();
        if (!restaurant.isFoundingPartner && !restaurant.foundingPartnerOfferExpiresAt) {
            throw new appError_1.default('This partner is not enrolled in the Founding Partners Programme.', 400);
        }
        restaurant.isFoundingPartner = false;
        restaurant.foundingPartnerOfferExpiresAt = now;
        restaurant.foundingPartnerHistory = [
            ...(restaurant.foundingPartnerHistory || []),
            {
                action: 'ended',
                at: now,
                by: admin?._id,
                byName: admin?.name || admin?.email,
                previousExpiry: restaurant.foundingPartnerOfferExpiresAt,
                note: options?.note,
            },
        ];
        await restaurant.save();
        await this.syncSubscriptionPromo(restaurant._id, false);
        const allowance = await this.enforceListingAllowance(restaurant._id.toString());
        await this.notifyPartner(restaurant, 'ended', {
            note: options?.note,
            hiddenListings: allowance.hiddenByAllowance,
        });
        return { restaurant, status: this.getStatus(restaurant), allowance };
    }
    /**
     * Applies the seller's listing allowance: excess products are hidden (never deleted),
     * starting with the most recently uploaded products.
     */
    async enforceListingAllowance(restaurantId) {
        const restaurant = await restaurant_model_1.default.findById(restaurantId);
        if (!restaurant)
            throw new appError_1.default('Restaurant not found', 404);
        const planTier = this.isFoundingActive(restaurant)
            ? 'founding-partner'
            : (restaurant.subscriptionPlan || 'payg');
        const allowance = await this.getEffectiveListingLimit(restaurant);
        const [activeCount, hiddenBySeller, hiddenByAllowance] = await Promise.all([
            foodItem_model_1.default.countDocuments({ restaurant: restaurant._id, isListed: { $ne: false } }),
            foodItem_model_1.default.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'seller' }),
            foodItem_model_1.default.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'allowance' }),
        ]);
        if (allowance > 0 && activeCount > allowance) {
            // Keep the oldest listings visible; hide the newest beyond the allowance.
            const visible = await foodItem_model_1.default.find({ restaurant: restaurant._id, isListed: { $ne: false } })
                .sort({ createdAt: 1 })
                .select('_id')
                .lean();
            const excess = visible.slice(allowance).map((item) => item._id);
            if (excess.length > 0) {
                await foodItem_model_1.default.updateMany({ _id: { $in: excess } }, { $set: { isListed: false, listingHiddenReason: 'allowance' } });
            }
        }
        else if (allowance === 0) {
            // Unlimited: restore products that the system hid for allowance reasons only.
            await foodItem_model_1.default.updateMany({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'allowance' }, { $set: { isListed: true, listingHiddenReason: null } });
        }
        const [finalActive, finalSellerHidden, finalAllowanceHidden] = await Promise.all([
            foodItem_model_1.default.countDocuments({ restaurant: restaurant._id, isListed: { $ne: false } }),
            foodItem_model_1.default.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'seller' }),
            foodItem_model_1.default.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'allowance' }),
        ]);
        return {
            planTier,
            allowance,
            activeCount: finalActive,
            hiddenByAllowance: finalAllowanceHidden,
            hiddenBySeller: finalSellerHidden,
            remaining: allowance === 0 ? null : Math.max(0, allowance - finalActive),
            isFoundingPartner: this.isFoundingActive(restaurant),
        };
    }
    async getAllowanceForRestaurant(restaurantId) {
        return this.enforceListingAllowance(restaurantId);
    }
    async setProductVisibility(restaurantId, productId, isListed) {
        return this.setProductsVisibility(restaurantId, [productId], isListed);
    }
    async setProductsVisibility(restaurantId, productIds, isListed) {
        const restaurant = await restaurant_model_1.default.findById(restaurantId);
        if (!restaurant)
            throw new appError_1.default('Restaurant not found', 404);
        const ids = Array.from(new Set((productIds || []).filter(Boolean)));
        if (ids.length === 0)
            throw new appError_1.default('Select at least one product.', 400);
        const products = await foodItem_model_1.default.find({ _id: { $in: ids }, restaurant: restaurant._id }).select('_id');
        if (products.length !== ids.length) {
            throw new appError_1.default('One or more products do not belong to this outlet.', 400);
        }
        if (isListed) {
            const allowance = await this.getEffectiveListingLimit(restaurant);
            if (allowance > 0) {
                const activeCount = await foodItem_model_1.default.countDocuments({
                    restaurant: restaurant._id,
                    isListed: { $ne: false },
                });
                const currentlyHidden = await foodItem_model_1.default.countDocuments({
                    _id: { $in: ids },
                    isListed: false,
                });
                if (activeCount + currentlyHidden > allowance) {
                    throw new appError_1.default(`Your ${restaurant.subscriptionPlan === 'plus' ? 'Business Pro' : restaurant.subscriptionPlan === 'unlimited' ? 'Business Unlimited' : 'Business Free'} plan allows ${allowance.toLocaleString()} active listings. Hide another product first or upgrade your plan.`, 400);
                }
            }
        }
        await foodItem_model_1.default.updateMany({ _id: { $in: ids }, restaurant: restaurant._id }, {
            $set: {
                isListed,
                listingHiddenReason: isListed ? null : 'seller',
            },
        });
        return this.enforceListingAllowance(restaurant._id.toString());
    }
    /**
     * Warns partners whose programme expires within 7 days. Sends once per term;
     * an extension clears the flag so the next term can warn again.
     */
    async sendExpiryWarnings() {
        const now = new Date();
        const warningWindowEnd = new Date(now.getTime() + 7 * DAY_MS);
        const due = await restaurant_model_1.default.find({
            isFoundingPartner: true,
            foundingPartnerOfferExpiresAt: { $gt: now, $lte: warningWindowEnd },
            foundingPartnerExpiryNoticeSentAt: { $exists: false },
        }).populate('owner', 'name email');
        for (const restaurant of due) {
            try {
                await this.notifyPartner(restaurant, 'expiring_soon');
                restaurant.foundingPartnerExpiryNoticeSentAt = now;
                await restaurant.save();
            }
            catch (err) {
                logger_1.default.error(`Failed to send expiry warning for ${restaurant._id}:`, err?.message || err);
            }
        }
        return due.length;
    }
    /**
     * Downgrades every programme that has passed its expiry date and applies the
     * resulting listing allowance. Safe to run repeatedly.
     */
    async expireDueProgrammes() {
        const now = new Date();
        const due = await restaurant_model_1.default.find({
            isFoundingPartner: true,
            foundingPartnerOfferExpiresAt: { $lte: now },
        }).populate('owner', 'name email');
        let downgraded = 0;
        for (const restaurant of due) {
            try {
                restaurant.isFoundingPartner = false;
                if (!restaurant.subscriptionPlan || restaurant.subscriptionPlan === 'unlimited') {
                    // No paid plan on file: move to Business Free.
                    restaurant.subscriptionPlan = 'payg';
                }
                restaurant.foundingPartnerHistory = [
                    ...(restaurant.foundingPartnerHistory || []),
                    {
                        action: 'expired',
                        at: now,
                        previousExpiry: restaurant.foundingPartnerOfferExpiresAt,
                        newExpiry: now,
                        note: 'Automatic expiry: programme lapsed and listing allowance was applied.',
                    },
                ];
                await restaurant.save();
                await this.syncSubscriptionPromo(restaurant._id, false);
                const allowance = await this.enforceListingAllowance(restaurant._id.toString());
                await this.notifyPartner(restaurant, 'expired', {
                    hiddenListings: allowance.hiddenByAllowance,
                });
                downgraded += 1;
                logger_1.default.info(`Founding Partners Programme expired for ${restaurant.name} (${restaurant._id})`);
            }
            catch (err) {
                logger_1.default.error(`Failed to expire Founding Partners Programme for ${restaurant._id}:`, err?.message || err);
            }
        }
        return { processed: due.length, downgraded };
    }
    /** Runs the expiry sweep every hour. */
    startExpiryCron() {
        const run = async () => {
            try {
                await this.sendExpiryWarnings();
                await this.expireDueProgrammes();
            }
            catch (err) {
                logger_1.default.error('Founding Partners expiry sweep failed:', err?.message || err);
            }
        };
        setTimeout(run, 60 * 1000);
        setInterval(run, 60 * 60 * 1000);
    }
}
exports.default = new FoundingPartnerService();
