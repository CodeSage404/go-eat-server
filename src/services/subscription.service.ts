import Restaurant from '../models/restaurant.model';
import Setting from '../models/setting.model';
import {
  OutletSubscription,
  SUBSCRIPTION_PLAN_CONFIGS,
  SubscriptionMarket,
  SubscriptionPlanTier,
  IOutletSubscription,
  ISubscriptionPlanConfig,
} from '../models/subscription.model';
import mongoose from 'mongoose';

const SUBSCRIPTION_MARKETS: SubscriptionMarket[] = ['NG', 'UK', 'EU'];
const SUBSCRIPTION_TIERS: SubscriptionPlanTier[] = ['payg', 'plus', 'unlimited'];

export type SubscriptionPlanConfigMap = Record<
  SubscriptionMarket,
  Record<SubscriptionPlanTier, ISubscriptionPlanConfig>
>;

export interface ICommissionCalculationResult {
  planTier: SubscriptionPlanTier;
  isFoundingPartnerPromo: boolean;
  totalOrderAmount: number;
  eligibleFoodSales: number;
  nonFoodSales: number;
  foodCommissionCharged: number;
  nonFoodCommissionCharged: number;
  totalCommissionCharged: number;
  effectiveCommissionRate: number;
  cumulativeFoodSalesBefore: number;
  cumulativeFoodSalesAfter: number;
  foodSalesThreshold: number;
  remainingThresholdAllowance: number;
}

export class SubscriptionService {
  /**
   * Reads every subscription plan price, commission rate and sales cap from the
   * admin-managed platform settings. The static configuration only acts as a
   * bootstrap fallback for markets/tiers the admin has not saved yet, so pricing
   * is never fixed in server code once an admin edits it.
   */
  public static async getPlanConfigs(): Promise<SubscriptionPlanConfigMap> {
    const setting = await Setting.findOne();
    const stored = Array.isArray(setting?.subscriptionPlans) ? setting.subscriptionPlans : [];

    const result = {} as SubscriptionPlanConfigMap;
    for (const market of SUBSCRIPTION_MARKETS) {
      result[market] = {} as Record<SubscriptionPlanTier, ISubscriptionPlanConfig>;
      for (const tier of SUBSCRIPTION_TIERS) {
        const fallback = SUBSCRIPTION_PLAN_CONFIGS[market][tier];
        const row: any = stored.find((plan: any) => plan.market === market && plan.tier === tier);
        result[market][tier] = {
          tier,
          market,
          currency: (row?.currency || fallback.currency) as ISubscriptionPlanConfig['currency'],
          monthlyFee: row ? Math.max(0, Number(row.monthlyFee) || 0) : fallback.monthlyFee,
          commissionRate: row ? Math.max(0, Number(row.commissionRate) || 0) : fallback.commissionRate,
          foodSalesThreshold: row ? Math.max(0, Number(row.foodSalesThreshold) || 0) : fallback.foodSalesThreshold,
          aboveThresholdRate: row ? Math.max(0, Number(row.aboveThresholdRate) || 0) : fallback.aboveThresholdRate,
          isActive: row ? row.isActive !== false : true,
        };
      }
    }

    return result;
  }

  /** Resolves one admin-configured plan, falling back to the market's PAYG plan. */
  public static async getPlanConfig(
    market: SubscriptionMarket,
    tier: SubscriptionPlanTier
  ): Promise<ISubscriptionPlanConfig> {
    const configs = await this.getPlanConfigs();
    return configs[market]?.[tier] || configs[market]?.payg || SUBSCRIPTION_PLAN_CONFIGS[market].payg;
  }

  /**
   * Resolves the restaurant's market: UK, NG, or EU
   */
  public static getRestaurantMarket(restaurant: any): SubscriptionMarket {
    const code = (restaurant.countryCode || restaurant.address?.countryCode || '').toUpperCase();
    if (code === 'GB' || code === 'UK' || restaurant.isUk) return 'UK';
    if (code === 'IT' || code === 'DE' || code === 'FR' || code === 'ES' || restaurant.isItaly) return 'EU';
    return 'NG';
  }

  /**
   * Gets or initializes the active subscription profile for an outlet
   */
  public static async getOrCreateSubscription(restaurantId: string | mongoose.Types.ObjectId): Promise<IOutletSubscription> {
    let sub = await OutletSubscription.findOne({ restaurantId });
    if (!sub) {
      const restaurant = await Restaurant.findById(restaurantId);
      if (!restaurant) {
        throw new Error('Restaurant not found');
      }

      const market = this.getRestaurantMarket(restaurant);
      const currency = market === 'UK' ? 'GBP' : market === 'EU' ? 'EUR' : 'NGN';
      const now = new Date();
      const oneMonthLater = new Date(now);
      oneMonthLater.setMonth(oneMonthLater.getMonth() + 1);

      const isFounding = restaurant.isFoundingPartner || false;
      const foundingExpires = restaurant.foundingPartnerOfferExpiresAt;

      const planTier = (restaurant.subscriptionPlan || 'payg') as SubscriptionPlanTier;
      const planConfig = await this.getPlanConfig(market, planTier);

      sub = await OutletSubscription.create({
        restaurantId,
        planTier,
        market,
        currency,
        monthlyFee: 0,
        status: 'active',
        startDate: now,
        currentCycleStart: now,
        currentCycleEnd: oneMonthLater,
        nextRenewalDate: oneMonthLater,
        currentCycleFoodSales: 0,
        foodSalesThreshold: planConfig.foodSalesThreshold,
        isFoundingPartnerPromo: isFounding && foundingExpires ? new Date() <= foundingExpires : false,
        foundingPartnerPromoEnd: foundingExpires,
      });
    }

    // Keep the stored sales cap aligned with the admin-configured plan so a
    // change in Admin → System Settings takes effect for existing subscribers.
    const activePlanConfig = await this.getPlanConfig(sub.market, sub.planTier);
    if (sub.foodSalesThreshold !== activePlanConfig.foodSalesThreshold) {
      sub.foodSalesThreshold = activePlanConfig.foodSalesThreshold;
      await sub.save();
    }

    // Check if subscription cycle needs monthly rollover
    const now = new Date();
    if (now >= sub.currentCycleEnd) {
      sub.currentCycleStart = now;
      const nextEnd = new Date(now);
      nextEnd.setMonth(nextEnd.getMonth() + 1);
      sub.currentCycleEnd = nextEnd;
      sub.nextRenewalDate = nextEnd;
      sub.currentCycleFoodSales = 0; // Reset cumulative counter for new cycle
      await sub.save();
    }

    return sub;
  }

  /**
   * Computes commission for an order according to the exact mathematical algorithm
   * defined in the Partner Subscriptions Technical Implementation Instructions.
   */
  public static async calculateOrderCommission(
    restaurantId: string | mongoose.Types.ObjectId,
    foodSalesAmount: number,
    nonFoodSalesAmount: number = 0,
    categoryCommissionRate: number = 0.15
  ): Promise<ICommissionCalculationResult> {
    const sub = await this.getOrCreateSubscription(restaurantId);
    const planConfig = await this.getPlanConfig(sub.market, sub.planTier);
    const totalOrderAmount = foodSalesAmount + nonFoodSalesAmount;

    const now = new Date();
    const isFoundingPromoActive =
      sub.isFoundingPartnerPromo &&
      sub.foundingPartnerPromoEnd &&
      now <= sub.foundingPartnerPromoEnd;

    // 1. Founding Partner Promotion: 0% marketplace sales commission for qualifying period
    if (isFoundingPromoActive) {
      return {
        planTier: sub.planTier,
        isFoundingPartnerPromo: true,
        totalOrderAmount,
        eligibleFoodSales: foodSalesAmount,
        nonFoodSales: nonFoodSalesAmount,
        foodCommissionCharged: 0,
        nonFoodCommissionCharged: 0,
        totalCommissionCharged: 0,
        effectiveCommissionRate: 0,
        cumulativeFoodSalesBefore: sub.currentCycleFoodSales,
        cumulativeFoodSalesAfter: sub.currentCycleFoodSales + foodSalesAmount,
        foodSalesThreshold: sub.foodSalesThreshold,
        remainingThresholdAllowance: sub.foodSalesThreshold,
      };
    }

    // 2. Plus Plan: flat admin-configured commission across all sales
    if (sub.planTier === 'plus') {
      const plusRate = planConfig.commissionRate;
      const commission = totalOrderAmount * plusRate;
      return {
        planTier: 'plus',
        isFoundingPartnerPromo: false,
        totalOrderAmount,
        eligibleFoodSales: foodSalesAmount,
        nonFoodSales: nonFoodSalesAmount,
        foodCommissionCharged: foodSalesAmount * plusRate,
        nonFoodCommissionCharged: nonFoodSalesAmount * plusRate,
        totalCommissionCharged: commission,
        effectiveCommissionRate: plusRate,
        cumulativeFoodSalesBefore: sub.currentCycleFoodSales,
        cumulativeFoodSalesAfter: sub.currentCycleFoodSales + foodSalesAmount,
        foodSalesThreshold: sub.foodSalesThreshold,
        remainingThresholdAllowance: 0,
      };
    }

    // 3. Unlimited Plan: 0% on food sales up to the admin-set threshold, then the
    // admin-set above-threshold rate on the excess.
    if (sub.planTier === 'unlimited') {
      const threshold = planConfig.foodSalesThreshold;
      const aboveRate = planConfig.aboveThresholdRate;
      const prevSales = sub.currentCycleFoodSales;
      const newTotalSales = prevSales + foodSalesAmount;

      let foodCommission = 0;

      if (prevSales >= threshold) {
        // Entire food order is already above threshold
        foodCommission = foodSalesAmount * aboveRate;
      } else if (newTotalSales > threshold) {
        // Straddles threshold: portion up to threshold is 0%, remainder is charged
        const abovePortion = newTotalSales - threshold;
        foodCommission = abovePortion * aboveRate;
      } else {
        // Completely within 0% cap
        foodCommission = 0;
      }

      // Non-food items do not count towards food threshold and use category PAYG rate
      const nonFoodCommission = nonFoodSalesAmount * categoryCommissionRate;
      const totalCommission = foodCommission + nonFoodCommission;

      const remainingAllowance = Math.max(0, threshold - newTotalSales);

      return {
        planTier: 'unlimited',
        isFoundingPartnerPromo: false,
        totalOrderAmount,
        eligibleFoodSales: foodSalesAmount,
        nonFoodSales: nonFoodSalesAmount,
        foodCommissionCharged: foodCommission,
        nonFoodCommissionCharged: nonFoodCommission,
        totalCommissionCharged: totalCommission,
        effectiveCommissionRate: totalOrderAmount > 0 ? totalCommission / totalOrderAmount : 0,
        cumulativeFoodSalesBefore: prevSales,
        cumulativeFoodSalesAfter: newTotalSales,
        foodSalesThreshold: threshold,
        remainingThresholdAllowance: remainingAllowance,
      };
    }

    // 4. Pay As You Go (Default): category rate, or the admin-configured PAYG rate
    const paygRate = categoryCommissionRate > 0 ? categoryCommissionRate : planConfig.commissionRate;
    const commission = totalOrderAmount * paygRate;
    return {
      planTier: 'payg',
      isFoundingPartnerPromo: false,
      totalOrderAmount,
      eligibleFoodSales: foodSalesAmount,
      nonFoodSales: nonFoodSalesAmount,
              foodCommissionCharged: foodSalesAmount * paygRate,
        nonFoodCommissionCharged: nonFoodSalesAmount * paygRate,
        totalCommissionCharged: commission,
        effectiveCommissionRate: paygRate,
      cumulativeFoodSalesBefore: sub.currentCycleFoodSales,
      cumulativeFoodSalesAfter: sub.currentCycleFoodSales + foodSalesAmount,
      foodSalesThreshold: 0,
      remainingThresholdAllowance: 0,
    };
  }

  /**
   * Records an order's food sales into the active subscription cycle counter
   */
  public static async recordOrderCompletion(
    restaurantId: string | mongoose.Types.ObjectId,
    foodSalesAmount: number
  ): Promise<void> {
    const sub = await this.getOrCreateSubscription(restaurantId);
    sub.currentCycleFoodSales = (sub.currentCycleFoodSales || 0) + foodSalesAmount;
    await sub.save();

    await Restaurant.findByIdAndUpdate(restaurantId, {
      cycleFoodSales: sub.currentCycleFoodSales,
      cycleStartDate: sub.currentCycleStart,
      cycleEndDate: sub.currentCycleEnd,
      subscriptionPlan: sub.planTier,
      subscriptionStatus: sub.status,
    });
  }

  /**
   * Upgrades or switches a partner's subscription tier
   */
  public static async updateSubscriptionPlan(
    restaurantId: string | mongoose.Types.ObjectId,
    targetTier: SubscriptionPlanTier,
    paymentProvider?: 'stripe' | 'paystack' | 'monnify' | 'bachs',
    processorSubscriptionId?: string
  ): Promise<IOutletSubscription> {
    const sub = await this.getOrCreateSubscription(restaurantId);
    const config = await this.getPlanConfig(sub.market, targetTier);

    sub.planTier = targetTier;
    sub.monthlyFee = config.monthlyFee;
    sub.foodSalesThreshold = config.foodSalesThreshold;
    if (paymentProvider) sub.paymentProvider = paymentProvider;
    if (processorSubscriptionId) sub.processorSubscriptionId = processorSubscriptionId;
    sub.cancelAtPeriodEnd = false;
    sub.status = 'active';

    await sub.save();

    const isSubscribed = targetTier !== 'payg';
    await Restaurant.findByIdAndUpdate(restaurantId, {
      subscriptionPlan: targetTier,
      subscriptionStatus: 'active',
      isSubscribed,
    });

    return sub;
  }
}
