import Restaurant from '../models/restaurant.model';
import FoodItem from '../models/foodItem.model';
import Setting from '../models/setting.model';
import { OutletSubscription } from '../models/subscription.model';
import AppError from '../utils/appError';
import logger from '../utils/logger';
import emailService from './email.service';
import notificationService from './notification.service';

const DAY_MS = 24 * 60 * 60 * 1000;

export type FoundingPartnerState = 'not_enrolled' | 'active' | 'expiring_soon' | 'expired';

export interface FoundingPartnerStatus {
  isActive: boolean;
  state: FoundingPartnerState;
  startedAt: Date | null;
  expiresAt: Date | null;
  remainingDays: number;
  totalDays: number;
  elapsedDays: number;
}

export interface ListingAllowance {
  planTier: string;
  /** 0 means unlimited */
  allowance: number;
  activeCount: number;
  hiddenByAllowance: number;
  hiddenBySeller: number;
  remaining: number | null;
  isFoundingPartner: boolean;
}

interface AdminActor {
  _id?: any;
  name?: string;
  email?: string;
}

class FoundingPartnerService {
  /** Listing allowance for a plan tier. 0 means unlimited. */
  public async getPlanListingLimit(planTier?: string): Promise<number> {
    const setting = await Setting.findOne();
    if (planTier === 'unlimited') return Number(setting?.listingLimitUnlimited ?? 0) || 0;
    if (planTier === 'plus') return Number(setting?.listingLimitPlus ?? 5000) || 0;
    return Number(setting?.listingLimitPayg ?? 1000) || 0;
  }

  public isFoundingActive(restaurant: any): boolean {
    if (!restaurant?.isFoundingPartner) return false;
    if (!restaurant.foundingPartnerOfferExpiresAt) return false;
    return new Date() <= new Date(restaurant.foundingPartnerOfferExpiresAt);
  }

  /** Founding partners get unlimited active listings while the programme runs. */
  public async getEffectiveListingLimit(restaurant: any): Promise<number> {
    if (this.isFoundingActive(restaurant)) return 0;
    return this.getPlanListingLimit(restaurant?.subscriptionPlan);
  }

  public getStatus(restaurant: any): FoundingPartnerStatus {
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
  private async notifyPartner(
    restaurant: any,
    event: 'activated' | 'extended' | 'ended' | 'expired' | 'expiring_soon',
    extra?: { note?: string; hiddenListings?: number }
  ) {
    try {
      const owner: any = restaurant?.owner && (restaurant.owner as any).email ? restaurant.owner : null;
      const recipient = owner?.email || restaurant?.businessEmail || restaurant?.email;
      const status = this.getStatus(restaurant);

      const titles: Record<string, string> = {
        activated: 'Founding Partners Programme activated 👑',
        extended: 'Founding Partners Programme extended',
        ended: 'Founding Partners Programme ended',
        expired: 'Founding Partners Programme expired',
        expiring_soon: 'Founding Partners Programme ending soon ⏳',
      };
      const messages: Record<string, string> = {
        activated: `Congratulations! ${restaurant?.name || 'Your outlet'} is now a Founding Partner with 0% commission and unlimited listings.`,
        extended: `Your Founding Partners Programme now runs until ${status.expiresAt ? new Date(status.expiresAt).toLocaleDateString() : 'the new expiry date'}.`,
        ended: `The programme has been ended for ${restaurant?.name || 'your outlet'}. Your listing allowance now follows your plan.`,
        expired: `The programme has ended. ${extra?.hiddenListings ? `${extra.hiddenListings} listing(s) above your plan allowance are now hidden (not deleted).` : 'Your listing allowance now follows your plan.'}`,
        expiring_soon: `Your programme ends in ${status.remainingDays} day(s). Review your listings before your plan allowance applies.`,
      };

      if (recipient) {
        await emailService.sendFoundingPartnerProgrammeUpdate(recipient, {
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
        await notificationService.sendNotification(
          owner._id.toString(),
          titles[event],
          messages[event],
          { type: 'founding_partner_update', event, restaurantId: restaurant?._id?.toString() }
        );
      }
    } catch (err: any) {
      logger.warn(`Founding partner ${event} notification failed: ${err?.message || err}`);
    }
  }

  private async syncSubscriptionPromo(restaurantId: any, active: boolean, expiresAt?: Date | null) {
    await OutletSubscription.updateOne(
      { restaurantId },
      {
        $set: {
          isFoundingPartnerPromo: active,
          ...(expiresAt ? { foundingPartnerPromoEnd: expiresAt } : {}),
        },
      }
    );
  }

  public async activate(restaurantId: string, admin?: AdminActor, options?: { months?: number; note?: string }) {
    const restaurant = await Restaurant.findById(restaurantId).populate('owner', 'name email');
    if (!restaurant) throw new AppError('Restaurant not found', 404);

    if (this.isFoundingActive(restaurant)) {
      throw new AppError('This partner is already enrolled in the Founding Partners Programme.', 400);
    }

    const setting = await Setting.findOne();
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
    ] as any;

    await restaurant.save();
    await this.syncSubscriptionPromo(restaurant._id, true, expiry);

    // A founding partner gets unlimited listings — restore anything the previous
    // allowance had hidden (seller-hidden products stay hidden).
    await this.enforceListingAllowance(restaurant._id.toString());
    await this.notifyPartner(restaurant, 'activated', { note: options?.note });

    return { restaurant, status: this.getStatus(restaurant) };
  }

  public async extend(
    restaurantId: string,
    admin?: AdminActor,
    options?: { days?: number; months?: number; note?: string }
  ) {
    const restaurant = await Restaurant.findById(restaurantId).populate('owner', 'name email');
    if (!restaurant) throw new AppError('Restaurant not found', 404);

    const days = Math.max(0, Number(options?.days) || 0);
    const months = Math.max(0, Number(options?.months) || 0);
    if (days === 0 && months === 0) {
      throw new AppError('Provide a number of days or months to extend the programme.', 400);
    }

    const now = new Date();
    const previousExpiry = restaurant.foundingPartnerOfferExpiresAt
      ? new Date(restaurant.foundingPartnerOfferExpiresAt)
      : now;
    // Extending an expired programme restarts it from today.
    const base = previousExpiry > now ? previousExpiry : now;
    const newExpiry = new Date(base);
    if (months > 0) newExpiry.setMonth(newExpiry.getMonth() + months);
    if (days > 0) newExpiry.setDate(newExpiry.getDate() + days);

    restaurant.isFoundingPartner = true;
    if (!restaurant.foundingPartnerStartedAt) restaurant.foundingPartnerStartedAt = now;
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
    ] as any;

    await restaurant.save();
    await this.syncSubscriptionPromo(restaurant._id, true, newExpiry);
    await this.enforceListingAllowance(restaurant._id.toString());
    await this.notifyPartner(restaurant, 'extended', { note: options?.note });

    return { restaurant, status: this.getStatus(restaurant) };
  }

  public async end(restaurantId: string, admin?: AdminActor, options?: { note?: string }) {
    const restaurant = await Restaurant.findById(restaurantId).populate('owner', 'name email');
    if (!restaurant) throw new AppError('Restaurant not found', 404);

    const now = new Date();
    if (!restaurant.isFoundingPartner && !restaurant.foundingPartnerOfferExpiresAt) {
      throw new AppError('This partner is not enrolled in the Founding Partners Programme.', 400);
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
    ] as any;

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
  public async enforceListingAllowance(restaurantId: string): Promise<ListingAllowance> {
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) throw new AppError('Restaurant not found', 404);

    const planTier = this.isFoundingActive(restaurant)
      ? 'founding-partner'
      : (restaurant.subscriptionPlan || 'payg');
    const allowance = await this.getEffectiveListingLimit(restaurant);

    const [activeCount, hiddenBySeller, hiddenByAllowance] = await Promise.all([
      FoodItem.countDocuments({ restaurant: restaurant._id, isListed: { $ne: false } }),
      FoodItem.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'seller' }),
      FoodItem.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'allowance' }),
    ]);

    if (allowance > 0 && activeCount > allowance) {
      // Keep the oldest listings visible; hide the newest beyond the allowance.
      const visible = await FoodItem.find({ restaurant: restaurant._id, isListed: { $ne: false } })
        .sort({ createdAt: 1 })
        .select('_id')
        .lean();

      const excess = visible.slice(allowance).map((item: any) => item._id);
      if (excess.length > 0) {
        await FoodItem.updateMany(
          { _id: { $in: excess } },
          { $set: { isListed: false, listingHiddenReason: 'allowance' } }
        );
      }
    } else if (allowance === 0) {
      // Unlimited: restore products that the system hid for allowance reasons only.
      await FoodItem.updateMany(
        { restaurant: restaurant._id, isListed: false, listingHiddenReason: 'allowance' },
        { $set: { isListed: true, listingHiddenReason: null } }
      );
    }

    const [finalActive, finalSellerHidden, finalAllowanceHidden] = await Promise.all([
      FoodItem.countDocuments({ restaurant: restaurant._id, isListed: { $ne: false } }),
      FoodItem.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'seller' }),
      FoodItem.countDocuments({ restaurant: restaurant._id, isListed: false, listingHiddenReason: 'allowance' }),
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

  public async getAllowanceForRestaurant(restaurantId: string): Promise<ListingAllowance> {
    return this.enforceListingAllowance(restaurantId);
  }

  public async setProductVisibility(restaurantId: string, productId: string, isListed: boolean) {
    return this.setProductsVisibility(restaurantId, [productId], isListed);
  }

  public async setProductsVisibility(restaurantId: string, productIds: string[], isListed: boolean) {
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) throw new AppError('Restaurant not found', 404);

    const ids = Array.from(new Set((productIds || []).filter(Boolean)));
    if (ids.length === 0) throw new AppError('Select at least one product.', 400);

    const products = await FoodItem.find({ _id: { $in: ids }, restaurant: restaurant._id }).select('_id');
    if (products.length !== ids.length) {
      throw new AppError('One or more products do not belong to this outlet.', 400);
    }

    if (isListed) {
      const allowance = await this.getEffectiveListingLimit(restaurant);
      if (allowance > 0) {
        const activeCount = await FoodItem.countDocuments({
          restaurant: restaurant._id,
          isListed: { $ne: false },
        });
        const currentlyHidden = await FoodItem.countDocuments({
          _id: { $in: ids },
          isListed: false,
        });
        if (activeCount + currentlyHidden > allowance) {
          throw new AppError(
            `Your ${restaurant.subscriptionPlan === 'plus' ? 'Business Pro' : restaurant.subscriptionPlan === 'unlimited' ? 'Business Unlimited' : 'Business Free'} plan allows ${allowance.toLocaleString()} active listings. Hide another product first or upgrade your plan.`,
            400
          );
        }
      }
    }

    await FoodItem.updateMany(
      { _id: { $in: ids }, restaurant: restaurant._id },
      {
        $set: {
          isListed,
          listingHiddenReason: isListed ? null : 'seller',
        },
      }
    );

    return this.enforceListingAllowance(restaurant._id.toString());
  }

  /**
   * Warns partners whose programme expires within 7 days. Sends once per term;
   * an extension clears the flag so the next term can warn again.
   */
  public async sendExpiryWarnings(): Promise<number> {
    const now = new Date();
    const warningWindowEnd = new Date(now.getTime() + 7 * DAY_MS);

    const due = await Restaurant.find({
      isFoundingPartner: true,
      foundingPartnerOfferExpiresAt: { $gt: now, $lte: warningWindowEnd },
      foundingPartnerExpiryNoticeSentAt: { $exists: false },
    }).populate('owner', 'name email');

    for (const restaurant of due) {
      try {
        await this.notifyPartner(restaurant, 'expiring_soon');
        restaurant.foundingPartnerExpiryNoticeSentAt = now;
        await restaurant.save();
      } catch (err: any) {
        logger.error(`Failed to send expiry warning for ${restaurant._id}:`, err?.message || err);
      }
    }

    return due.length;
  }

  /**
   * Downgrades every programme that has passed its expiry date and applies the
   * resulting listing allowance. Safe to run repeatedly.
   */
  public async expireDueProgrammes(): Promise<{ processed: number; downgraded: number }> {
    const now = new Date();
    const due = await Restaurant.find({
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
        ] as any;

        await restaurant.save();
        await this.syncSubscriptionPromo(restaurant._id, false);
        const allowance = await this.enforceListingAllowance(restaurant._id.toString());
        await this.notifyPartner(restaurant, 'expired', {
          hiddenListings: allowance.hiddenByAllowance,
        });
        downgraded += 1;
        logger.info(`Founding Partners Programme expired for ${restaurant.name} (${restaurant._id})`);
      } catch (err: any) {
        logger.error(`Failed to expire Founding Partners Programme for ${restaurant._id}:`, err?.message || err);
      }
    }

    return { processed: due.length, downgraded };
  }

  /** Runs the expiry sweep every hour. */
  public startExpiryCron(): void {
    const run = async () => {
      try {
        await this.sendExpiryWarnings();
        await this.expireDueProgrammes();
      } catch (err: any) {
        logger.error('Founding Partners expiry sweep failed:', err?.message || err);
      }
    };
    setTimeout(run, 60 * 1000);
    setInterval(run, 60 * 60 * 1000);
  }
}

export default new FoundingPartnerService();
