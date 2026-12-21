import mongoose, { Schema, Document } from 'mongoose';
import { IRegionalFeeConfig, SupportedFeeMarket } from '../utils/regionalFees';

export interface ICountryPaymentProvider {
  countryCode: string;
  countryName: string;
  provider: 'paystack' | 'flutterwave' | 'stripe' | 'monnify' | 'bachs';
  isActive: boolean;
}

export interface ICountryBankVerificationProvider {
  countryCode: string;
  countryName: string;
  provider: 'paystack' | 'stripe' | 'flutterwave' | 'monnify';
  accountFormat: 'nuban' | 'uk_sort_code' | 'iban' | 'us_routing' | 'general';
  isActive: boolean;
}

export interface IFreeDeliveryTier {
  maxDistanceKm: number;
  minBasketAmount: number;
}

export type SubscriptionPlanMarket = 'NG' | 'UK' | 'EU';
export type SubscriptionPlanTierSetting = 'payg' | 'plus' | 'unlimited';

/** Subscription pricing is fully admin-controlled, per market and per tier. */
export interface ISubscriptionPlanSetting {
  market: SubscriptionPlanMarket;
  currency: 'NGN' | 'GBP' | 'EUR';
  tier: SubscriptionPlanTierSetting;
  monthlyFee: number;
  commissionRate: number; // fraction, e.g. 0.05 = 5%
  foodSalesThreshold: number; // 0 for tiers without a capped allowance
  aboveThresholdRate: number; // fraction charged above the capped allowance
  isActive: boolean;
}

export interface ITaxRateSetting {
  countryCode: string;
  countryName: string;
  label: string;
  rate: number; // fraction, e.g. 0.2 = 20%
  isActive: boolean;
}

export interface IReferralPaymentRateSetting {
  accountType: 'customer' | 'vendor' | 'rider' | 'home_chef' | 'business_partner' | 'service_provider';
  amount: number;
  currency: string;
  trigger: 'registration' | 'verification' | 'activation' | 'first_transaction';
  isActive: boolean;
}

export interface ISetting extends Document {
  appName: string;
  supportEmail: string;
  commissionRate: number;
  maxDeliveryDistance: number;
  maintenanceMode: boolean;
  enableNotifications: boolean;
  minOrderAmount: number;
  ngnPerGbp: number;
  ngnPerEur: number;
  ngnPerUsd: number;
  listingLimitPayg: number;
  listingLimitPlus: number;
  listingLimitUnlimited: number;
  foundingPartnerDefaultMonths: number;
  subscriptionPlans: ISubscriptionPlanSetting[];
  deliveryBaseFee: number;
  deliveryFeePerKm: number;
  deliveryFeeCalculationMode: 'dynamic_distance' | 'fixed';
  fixedDeliveryFee: number;
  serviceFee: number;
  smallOrderFee: number;
  smallOrderFeeThreshold: number;
  batchPickupThresholdKm: number;
  multiOutletExtraStopFee: number;
  riderBasePayout: number;
  riderPerKmPayout: number;
  regionalFees?: Partial<Record<SupportedFeeMarket, Partial<IRegionalFeeConfig>>>;
  riderPayoutSchedule: 'daily' | 'weekly';
  riderPayoutDayOfWeek: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
  defaultPaymentProvider: 'paystack' | 'flutterwave' | 'stripe' | 'monnify' | 'bachs';
  enablePaystack: boolean;
  enableFlutterwave: boolean;
  enableStripe: boolean;
  enableMonnify: boolean;
  enableBachs: boolean;
  bachsApiKey?: string;
  bachsSecretKey?: string;
  bachsWebhookSecret?: string;
  bachsMode?: 'sandbox' | 'live';
  stripePublicKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  stripeMode?: 'sandbox' | 'live';
  monnifyApiKey?: string;
  monnifySecretKey?: string;
  monnifyContractCode?: string;
  monnifyWalletAccountNumber?: string;
  monnifyMode?: 'sandbox' | 'live';
  forceGlobalPaymentProvider: 'none' | 'paystack' | 'flutterwave' | 'stripe' | 'monnify' | 'bachs';
  forceSubscriptionPaymentProvider?: 'none' | 'stripe' | 'bachs';
  countryPaymentProviders: ICountryPaymentProvider[];
  // Bank Account Verification Configuration
  defaultBankVerificationProvider: 'paystack' | 'stripe' | 'flutterwave' | 'monnify';
  enableBankVerificationPaystack: boolean;
  enableBankVerificationStripe: boolean;
  enableBankVerificationMonnify?: boolean;
  forceGlobalBankVerificationProvider: 'none' | 'paystack' | 'stripe' | 'flutterwave' | 'monnify';
  countryBankVerificationProviders: ICountryBankVerificationProvider[];
  // First Bite Free Order Campaign Configuration
  firstBiteEnabled: boolean;
  firstBiteCampaignTitle: string;
  firstBiteDescription: string;
  firstBiteIsTotallyFree: boolean;
  firstBiteMaxFreeAmount: number;
  // Free Delivery Distance & Basket Threshold Tier Structure
  enableFreeDeliveryTiers: boolean;
  freeDeliveryTiers: IFreeDeliveryTier[];
  // Express / Priority Delivery
  enableExpressDelivery: boolean;
  expressDeliverySurcharge: number;
  enablePrivacyFirstDelivery: boolean;
  taxRates: ITaxRateSetting[];
  referralPaymentRates: IReferralPaymentRateSetting[];
  userReferralDiscount?: {
    enabled: boolean;
    discountPercentage: number;
    maxDiscountAmount: number;
    minOrderAmount: number;
    expiryDays: number;
    rewardReferrer: boolean;
    rewardReferee: boolean;
  };
  // Rider Payout Policy Controls
  maxWeeklyWithdrawals: number;
  enforceStrictBankNameMatch: boolean;
  // Stuart Delivery (UK) Integration
  enableStuartDelivery: boolean;
  stuartMode: 'sandbox' | 'live';
  // Global Backend Environment Switcher (controls web & mobile API routing)
  activeBackendEnv: 'production' | 'development';
  productionApiUrl: string;
  developmentApiUrl: string;
  // Landing Page Hero Food Image Rotation
  landingHero?: {
    customOverrideUrl?: string | null;
    rotationIntervalUnit?: 'minutes' | 'days';
    rotationIntervalValue?: number;
    rotationIntervalDays: number;
    rotationIntervalMinutes?: number;
    rotationStartDate: Date;
    images: Array<{
      key: string;
      label: string;
      url: string;
    }>;
  };
}

const settingSchema = new Schema<ISetting>(
  {
    appName: { type: String, default: 'Go-Eat' },
    supportEmail: { type: String, default: 'support@goeatng.com' },
    commissionRate: { type: Number, default: 10 },
    maxDeliveryDistance: { type: Number, default: 15 },
    maintenanceMode: { type: Boolean, default: false },
    enableNotifications: { type: Boolean, default: true },
    minOrderAmount: { type: Number, default: 0 },
    ngnPerGbp: { type: Number, default: 0 },
    ngnPerEur: { type: Number, default: 0 },
    ngnPerUsd: { type: Number, default: 0 },
    listingLimitPayg: { type: Number, default: 1000 },
    listingLimitPlus: { type: Number, default: 5000 },
    listingLimitUnlimited: { type: Number, default: 0 },
    foundingPartnerDefaultMonths: { type: Number, default: 3 },
    subscriptionPlans: {
      type: [
        {
          market: { type: String, enum: ['NG', 'UK', 'EU'], required: true },
          currency: { type: String, enum: ['NGN', 'GBP', 'EUR'], required: true },
          tier: { type: String, enum: ['payg', 'plus', 'unlimited'], required: true },
          monthlyFee: { type: Number, default: 0, min: 0 },
          commissionRate: { type: Number, default: 0, min: 0 },
          foodSalesThreshold: { type: Number, default: 0, min: 0 },
          aboveThresholdRate: { type: Number, default: 0, min: 0 },
          isActive: { type: Boolean, default: true },
        },
      ],
      default: [
        { market: 'NG', currency: 'NGN', tier: 'payg', monthlyFee: 0, commissionRate: 0.15, foodSalesThreshold: 0, aboveThresholdRate: 0.15, isActive: true },
        { market: 'NG', currency: 'NGN', tier: 'plus', monthlyFee: 69000, commissionRate: 0.05, foodSalesThreshold: 0, aboveThresholdRate: 0.05, isActive: true },
        { market: 'NG', currency: 'NGN', tier: 'unlimited', monthlyFee: 139000, commissionRate: 0, foodSalesThreshold: 500000, aboveThresholdRate: 0.08, isActive: true },
        { market: 'UK', currency: 'GBP', tier: 'payg', monthlyFee: 0, commissionRate: 0.15, foodSalesThreshold: 0, aboveThresholdRate: 0.15, isActive: true },
        { market: 'UK', currency: 'GBP', tier: 'plus', monthlyFee: 49, commissionRate: 0.05, foodSalesThreshold: 0, aboveThresholdRate: 0.05, isActive: true },
        { market: 'UK', currency: 'GBP', tier: 'unlimited', monthlyFee: 99, commissionRate: 0, foodSalesThreshold: 2000, aboveThresholdRate: 0.08, isActive: true },
        { market: 'EU', currency: 'EUR', tier: 'payg', monthlyFee: 0, commissionRate: 0.15, foodSalesThreshold: 0, aboveThresholdRate: 0.15, isActive: true },
        { market: 'EU', currency: 'EUR', tier: 'plus', monthlyFee: 49, commissionRate: 0.05, foodSalesThreshold: 0, aboveThresholdRate: 0.05, isActive: true },
        { market: 'EU', currency: 'EUR', tier: 'unlimited', monthlyFee: 99, commissionRate: 0, foodSalesThreshold: 2000, aboveThresholdRate: 0.08, isActive: true },
      ],
    },
    deliveryBaseFee: { type: Number, default: 0 },
    deliveryFeePerKm: { type: Number, default: 0 },
    deliveryFeeCalculationMode: {
      type: String,
      enum: ['dynamic_distance', 'fixed'],
      default: 'dynamic_distance',
    },
    fixedDeliveryFee: { type: Number, default: 0 },
    serviceFee: { type: Number, default: 0 },
    smallOrderFee: { type: Number, default: 0 },
    smallOrderFeeThreshold: { type: Number, default: 0 },
    batchPickupThresholdKm: { type: Number, default: 3.0 },
    multiOutletExtraStopFee: { type: Number, default: 0 },
    riderBasePayout: { type: Number, default: 0 },
    riderPerKmPayout: { type: Number, default: 0 },
    riderPayoutSchedule: {
      type: String,
      enum: ['daily', 'weekly'],
      default: 'weekly',
    },
    riderPayoutDayOfWeek: {
      type: String,
      enum: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      default: 'friday',
    },
    defaultPaymentProvider: { type: String, enum: ['bachs', 'stripe', 'paystack', 'flutterwave', 'monnify'], default: 'bachs' },
    enablePaystack: { type: Boolean, default: false },
    enableFlutterwave: { type: Boolean, default: false },
    enableStripe: { type: Boolean, default: true },
    enableMonnify: { type: Boolean, default: false },
    enableBachs: { type: Boolean, default: true },
    bachsApiKey: { type: String, trim: true },
    bachsSecretKey: { type: String, trim: true },
    bachsWebhookSecret: { type: String, trim: true },
    bachsMode: { type: String, enum: ['sandbox', 'live'], default: 'live' },
    stripePublicKey: { type: String, trim: true },
    stripeSecretKey: { type: String, trim: true },
    stripeWebhookSecret: { type: String, trim: true },
    stripeMode: { type: String, enum: ['sandbox', 'live'], default: 'live' },
    monnifyApiKey: { type: String, trim: true },
    monnifySecretKey: { type: String, trim: true },
    monnifyContractCode: { type: String, trim: true },
    monnifyWalletAccountNumber: { type: String, trim: true },
    monnifyMode: { type: String, enum: ['sandbox', 'live'], default: 'sandbox' },
    forceGlobalPaymentProvider: {
      type: String,
      enum: ['none', 'paystack', 'flutterwave', 'stripe', 'monnify', 'bachs'],
      default: 'none',
    },
    forceSubscriptionPaymentProvider: {
      type: String,
      enum: ['none', 'stripe', 'bachs'],
      default: 'none',
    },
    countryPaymentProviders: {
      type: [
        {
          countryCode: { type: String, uppercase: true },
          countryName: { type: String },
          provider: { type: String, enum: ['paystack', 'flutterwave', 'stripe', 'monnify', 'bachs'] },
          isActive: { type: Boolean, default: true },
        },
      ],
      default: [
        { countryCode: 'NG', countryName: 'Nigeria', provider: 'bachs', isActive: true },
        { countryCode: 'GB', countryName: 'United Kingdom', provider: 'stripe', isActive: true },
        { countryCode: 'IT', countryName: 'Italy', provider: 'stripe', isActive: true },
      ],
    },
    defaultBankVerificationProvider: {
      type: String,
      enum: ['stripe', 'monnify', 'paystack', 'flutterwave'],
      default: 'stripe',
    },
    enableBankVerificationPaystack: { type: Boolean, default: false },
    enableBankVerificationStripe: { type: Boolean, default: true },
    forceGlobalBankVerificationProvider: {
      type: String,
      enum: ['none', 'stripe', 'monnify', 'paystack', 'flutterwave'],
      default: 'none',
    },
    countryBankVerificationProviders: {
      type: [
        {
          countryCode: { type: String, uppercase: true },
          countryName: { type: String },
          provider: { type: String, enum: ['stripe', 'monnify', 'paystack', 'flutterwave'] },
          accountFormat: {
            type: String,
            enum: ['nuban', 'uk_sort_code', 'iban', 'us_routing', 'general'],
            default: 'nuban',
          },
          isActive: { type: Boolean, default: true },
        },
      ],
      default: [
        { countryCode: 'NG', countryName: 'Nigeria', provider: 'stripe', accountFormat: 'nuban', isActive: true },
        { countryCode: 'GB', countryName: 'United Kingdom', provider: 'stripe', accountFormat: 'uk_sort_code', isActive: true },
        { countryCode: 'IT', countryName: 'Italy', provider: 'stripe', accountFormat: 'iban', isActive: true },
      ],
    },
    // First Bite Free Order Campaign Configuration
    firstBiteEnabled: {
      type: Boolean,
      default: false,
    },
    firstBiteCampaignTitle: {
      type: String,
      default: 'Your First Bite is on Us',
    },
    firstBiteDescription: {
      type: String,
      default: 'Enjoy your first meal on us as a welcome gift from Go-Eat!',
    },
    firstBiteIsTotallyFree: {
      type: Boolean,
      default: true,
    },
    firstBiteMaxFreeAmount: {
      type: Number,
      default: 0,
    },
    // Free Delivery Distance & Basket Threshold Tier Structure
    enableFreeDeliveryTiers: {
      type: Boolean,
      default: false,
    },
    freeDeliveryTiers: {
      type: [
        {
          maxDistanceKm: { type: Number, required: true },
          minBasketAmount: { type: Number, required: true },
        },
      ],
      default: [],
    },
    // Express / Priority Delivery
    enableExpressDelivery: {
      type: Boolean,
      default: true,
    },
    expressDeliverySurcharge: {
      type: Number,
      default: 0,
    },
    enablePrivacyFirstDelivery: {
      type: Boolean,
      default: true,
    },
    taxRates: {
      type: [
        {
          countryCode: { type: String, uppercase: true, required: true },
          countryName: { type: String, default: '' },
          label: { type: String, default: 'VAT' },
          rate: { type: Number, default: 0, min: 0 },
          isActive: { type: Boolean, default: true },
        },
      ],
      default: [
        { countryCode: 'NG', countryName: 'Nigeria', label: 'VAT', rate: 0.075, isActive: true },
        { countryCode: 'GB', countryName: 'United Kingdom', label: 'VAT', rate: 0.2, isActive: true },
        { countryCode: 'IT', countryName: 'Italy', label: 'IVA', rate: 0.22, isActive: true },
      ],
    },
    referralPaymentRates: {
      type: [
        {
          accountType: {
            type: String,
            enum: ['customer', 'vendor', 'rider', 'home_chef', 'business_partner', 'service_provider'],
            required: true,
          },
          amount: { type: Number, default: 0, min: 0 },
          currency: { type: String, default: 'NGN', uppercase: true },
          trigger: {
            type: String,
            enum: ['registration', 'verification', 'activation', 'first_transaction'],
            default: 'verification',
          },
          isActive: { type: Boolean, default: true },
        },
      ],
      default: [
        { accountType: 'customer', amount: 500, currency: 'NGN', trigger: 'verification', isActive: true },
        { accountType: 'vendor', amount: 2000, currency: 'NGN', trigger: 'activation', isActive: true },
        { accountType: 'rider', amount: 1000, currency: 'NGN', trigger: 'verification', isActive: true },
        { accountType: 'home_chef', amount: 2000, currency: 'GBP', trigger: 'activation', isActive: true },
      ],
    },
    userReferralDiscount: {
      enabled: { type: Boolean, default: true },
      discountPercentage: { type: Number, default: 10, min: 1, max: 100 },
      maxDiscountAmount: { type: Number, default: 2000, min: 0 },
      minOrderAmount: { type: Number, default: 0, min: 0 },
      expiryDays: { type: Number, default: 30, min: 1 },
      rewardReferrer: { type: Boolean, default: true },
      rewardReferee: { type: Boolean, default: true },
    },
    // Rider Payout Policy Controls
    maxWeeklyWithdrawals: {
      type: Number,
      default: 3,
    },
    enforceStrictBankNameMatch: {
      type: Boolean,
      default: true,
    },
    // Stuart Delivery (UK) Integration
    enableStuartDelivery: { type: Boolean, default: false },
    stuartMode: { type: String, enum: ['sandbox', 'live'], default: 'live' },
    // Global Backend Environment Switcher (controls web & mobile API routing)
    activeBackendEnv: {
      type: String,
      enum: ['production', 'development'],
      default: 'production',
    },
    productionApiUrl: {
      type: String,
      default: 'https://api.goeatone.com/api/v1',
    },
    developmentApiUrl: {
      type: String,
      default: 'https://go-eat-server-z96s.onrender.com/api/v1',
    },
    // Landing Page Hero Food Image Rotation (schedule + Admin PNG override)
    landingHero: {
      customOverrideUrl: { type: String, default: null },
      rotationIntervalUnit: { type: String, enum: ['minutes', 'days'], default: 'days' },
      rotationIntervalValue: { type: Number, default: 14, min: 1 },
      rotationIntervalDays: { type: Number, default: 14, min: 0 },
      rotationIntervalMinutes: { type: Number, default: 0, min: 0 },
      rotationStartDate: { type: Date, default: () => new Date('2026-12-16T00:00:00.000Z') },
      images: {
        type: [
          {
            key: { type: String, required: true },
            label: { type: String, required: true },
            url: { type: String, required: true },
          },
        ],
        default: [
          { key: 'burger', label: 'Gourmet Burger', url: '/images/hero-burger.png' },
          { key: 'ramen', label: 'Signature Ramen', url: '/images/hero-ramen.png' },
          { key: 'pizza', label: 'Artisan Pizza', url: '/images/hero-pizza.png' },
          { key: 'spaghetti', label: 'Classic Spaghetti', url: '/images/hero-spaghetti.png' },
        ],
      },
    },
    // Per-country isolated fee settings (NG, UK, IT) — UK/IT NEVER fall back to NG values
    regionalFees: {
      NG: {
        serviceFee: { type: Number },
        minOrderAmount: { type: Number },
        smallOrderFee: { type: Number },
        smallOrderFeeThreshold: { type: Number },
        deliveryFeeCalculationMode: { type: String, enum: ['dynamic_distance', 'fixed'] },
        deliveryBaseFee: { type: Number },
        deliveryFeePerKm: { type: Number },
        fixedDeliveryFee: { type: Number },
        multiOutletExtraStopFee: { type: Number },
        expressDeliverySurcharge: { type: Number },
        riderBasePayout: { type: Number },
        riderPerKmPayout: { type: Number },
        firstBiteMaxFreeAmount: { type: Number },
        freeDeliveryTiers: [
          {
            maxDistanceKm: { type: Number, required: true, min: 0 },
            minBasketAmount: { type: Number, required: true, min: 0 },
          },
        ],
      },
      UK: {
        serviceFee: { type: Number },
        minOrderAmount: { type: Number },
        smallOrderFee: { type: Number },
        smallOrderFeeThreshold: { type: Number },
        deliveryFeeCalculationMode: { type: String, enum: ['dynamic_distance', 'fixed'] },
        deliveryBaseFee: { type: Number },
        deliveryFeePerKm: { type: Number },
        fixedDeliveryFee: { type: Number },
        multiOutletExtraStopFee: { type: Number },
        expressDeliverySurcharge: { type: Number },
        riderBasePayout: { type: Number },
        riderPerKmPayout: { type: Number },
        firstBiteMaxFreeAmount: { type: Number },
        freeDeliveryTiers: [
          {
            maxDistanceKm: { type: Number, required: true, min: 0 },
            minBasketAmount: { type: Number, required: true, min: 0 },
          },
        ],
      },
      IT: {
        serviceFee: { type: Number },
        minOrderAmount: { type: Number },
        smallOrderFee: { type: Number },
        smallOrderFeeThreshold: { type: Number },
        deliveryFeeCalculationMode: { type: String, enum: ['dynamic_distance', 'fixed'] },
        deliveryBaseFee: { type: Number },
        deliveryFeePerKm: { type: Number },
        fixedDeliveryFee: { type: Number },
        multiOutletExtraStopFee: { type: Number },
        expressDeliverySurcharge: { type: Number },
        riderBasePayout: { type: Number },
        riderPerKmPayout: { type: Number },
        firstBiteMaxFreeAmount: { type: Number },
        freeDeliveryTiers: [
          {
            maxDistanceKm: { type: Number, required: true, min: 0 },
            minBasketAmount: { type: Number, required: true, min: 0 },
          },
        ],
      },
    },
  },
  { timestamps: true }
);

const Setting = mongoose.model<ISetting>('Setting', settingSchema);
export default Setting;
