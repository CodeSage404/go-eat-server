export type SupportedFeeMarket = 'NG' | 'UK' | 'IT';
export type SupportedFeeCurrency = 'NGN' | 'GBP' | 'EUR';

export interface IRegionalFreeDeliveryTier {
  maxDistanceKm: number;
  minBasketAmount: number;
}

export interface IRegionalFeeConfig {
  serviceFee: number;
  minOrderAmount: number;
  smallOrderFee: number;
  smallOrderFeeThreshold: number;
  deliveryFeeCalculationMode: 'dynamic_distance' | 'fixed';
  deliveryBaseFee: number;
  deliveryFeePerKm: number;
  fixedDeliveryFee: number;
  multiOutletExtraStopFee: number;
  expressDeliverySurcharge: number;
  riderBasePayout: number;
  riderPerKmPayout: number;
  firstBiteMaxFreeAmount: number;
  freeDeliveryTiers: IRegionalFreeDeliveryTier[];
}

export interface ResolvedRegionalFees extends IRegionalFeeConfig {
  market: SupportedFeeMarket;
  currency: SupportedFeeCurrency;
}

const MARKET_CURRENCY_MAP: Record<SupportedFeeMarket, SupportedFeeCurrency> = {
  NG: 'NGN',
  UK: 'GBP',
  IT: 'EUR',
};

export function normalizeFeeMarket(input?: string | null): SupportedFeeMarket {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw) return 'NG';

  if (
    raw === 'UK' ||
    raw === 'GB' ||
    raw === 'GBR' ||
    raw === 'GBP' ||
    raw === 'UNITED KINGDOM' ||
    raw === 'GREAT BRITAIN' ||
    raw === 'ENGLAND' ||
    raw === 'SCOTLAND' ||
    raw === 'WALES'
  ) {
    return 'UK';
  }

  if (
    raw === 'IT' ||
    raw === 'ITA' ||
    raw === 'ITALY' ||
    raw === 'ITALIA' ||
    raw === 'EU' ||
    raw === 'EUR'
  ) {
    return 'IT';
  }

  // Substring fallback strictly for full country names (avoid accidental 'gb' inside Nigerian words)
  if (raw.includes('UNITED KINGDOM') || raw.includes('LONDON') || raw.includes('MANCHESTER')) {
    return 'UK';
  }
  if (raw.includes('ITALY') || raw.includes('ITALIA') || raw.includes('ROME') || raw.includes('MILAN')) {
    return 'IT';
  }

  return 'NG';
}

export function resolveFeeMarketFromRestaurant(restaurant?: any): SupportedFeeMarket {
  if (!restaurant) return 'NG';

  const baseCurrency = String(restaurant.baseCurrency || '').trim().toUpperCase();
  if (baseCurrency === 'GBP') return 'UK';
  if (baseCurrency === 'EUR') return 'IT';
  if (baseCurrency === 'NGN') return 'NG';

  const code = restaurant.countryCode || restaurant.address?.countryCode;
  if (code) return normalizeFeeMarket(code);

  const country = restaurant.country || restaurant.address?.country;
  if (country) return normalizeFeeMarket(country);

  return 'NG';
}

function toNumberOr(val: any, fallback: number): number {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? Math.max(0, num) : fallback;
}

/**
 * Resolve country-isolated fee configuration from the platform Setting document.
 *
 * CRITICAL SAFETY GUARANTEE:
 * - For NG: falls back to legacy top-level `setting.*` fields for backward compatibility.
 * - For UK / IT: reads ONLY `setting.regionalFees[market]`, defaulting unset values to 0 / [].
 *   Nigeria's Naira fees NEVER leak into UK (£) or Italy (€).
 */
export function resolveRegionalFees(
  setting: any,
  marketInput?: string | null
): ResolvedRegionalFees {
  const market = normalizeFeeMarket(marketInput);
  const currency = MARKET_CURRENCY_MAP[market];
  const bucket = setting?.regionalFees?.[market] || {};

  if (market === 'NG') {
    return {
      market,
      currency,
      serviceFee: toNumberOr(bucket.serviceFee, toNumberOr(setting?.serviceFee, 0)),
      minOrderAmount: toNumberOr(bucket.minOrderAmount, toNumberOr(setting?.minOrderAmount, 0)),
      smallOrderFee: toNumberOr(bucket.smallOrderFee, toNumberOr(setting?.smallOrderFee, 0)),
      smallOrderFeeThreshold: toNumberOr(
        bucket.smallOrderFeeThreshold,
        toNumberOr(setting?.smallOrderFeeThreshold, 0)
      ),
      deliveryFeeCalculationMode:
        bucket.deliveryFeeCalculationMode === 'fixed' || bucket.deliveryFeeCalculationMode === 'dynamic_distance'
          ? bucket.deliveryFeeCalculationMode
          : setting?.deliveryFeeCalculationMode === 'fixed'
          ? 'fixed'
          : 'dynamic_distance',
      deliveryBaseFee: toNumberOr(bucket.deliveryBaseFee, toNumberOr(setting?.deliveryBaseFee, 0)),
      deliveryFeePerKm: toNumberOr(bucket.deliveryFeePerKm, toNumberOr(setting?.deliveryFeePerKm, 0)),
      fixedDeliveryFee: toNumberOr(bucket.fixedDeliveryFee, toNumberOr(setting?.fixedDeliveryFee, 0)),
      multiOutletExtraStopFee: toNumberOr(
        bucket.multiOutletExtraStopFee,
        toNumberOr(setting?.multiOutletExtraStopFee, 0)
      ),
      expressDeliverySurcharge: toNumberOr(
        bucket.expressDeliverySurcharge,
        toNumberOr(setting?.expressDeliverySurcharge, 0)
      ),
      riderBasePayout: toNumberOr(bucket.riderBasePayout, toNumberOr(setting?.riderBasePayout, 0)),
      riderPerKmPayout: toNumberOr(bucket.riderPerKmPayout, toNumberOr(setting?.riderPerKmPayout, 0)),
      firstBiteMaxFreeAmount: toNumberOr(
        bucket.firstBiteMaxFreeAmount,
        toNumberOr(setting?.firstBiteMaxFreeAmount, 0)
      ),
      freeDeliveryTiers: Array.isArray(bucket.freeDeliveryTiers) && bucket.freeDeliveryTiers.length > 0
        ? bucket.freeDeliveryTiers
        : Array.isArray(setting?.freeDeliveryTiers)
        ? setting.freeDeliveryTiers
        : [],
    };
  }

  // UK & IT are strictly isolated — NEVER fall back to legacy NG top-level numbers
  return {
    market,
    currency,
    serviceFee: toNumberOr(bucket.serviceFee, 0),
    minOrderAmount: toNumberOr(bucket.minOrderAmount, 0),
    smallOrderFee: toNumberOr(bucket.smallOrderFee, 0),
    smallOrderFeeThreshold: toNumberOr(bucket.smallOrderFeeThreshold, 0),
    deliveryFeeCalculationMode:
      bucket.deliveryFeeCalculationMode === 'fixed' ? 'fixed' : 'dynamic_distance',
    deliveryBaseFee: toNumberOr(bucket.deliveryBaseFee, 0),
    deliveryFeePerKm: toNumberOr(bucket.deliveryFeePerKm, 0),
    fixedDeliveryFee: toNumberOr(bucket.fixedDeliveryFee, 0),
    multiOutletExtraStopFee: toNumberOr(bucket.multiOutletExtraStopFee, 0),
    expressDeliverySurcharge: toNumberOr(bucket.expressDeliverySurcharge, 0),
    riderBasePayout: toNumberOr(bucket.riderBasePayout, 0),
    riderPerKmPayout: toNumberOr(bucket.riderPerKmPayout, 0),
    firstBiteMaxFreeAmount: toNumberOr(bucket.firstBiteMaxFreeAmount, 0),
    freeDeliveryTiers: Array.isArray(bucket.freeDeliveryTiers) ? bucket.freeDeliveryTiers : [],
  };
}
