"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferCountryFromCoordinates = inferCountryFromCoordinates;
exports.normalizeCountryPair = normalizeCountryPair;
exports.resolveCurrencyFromLocation = resolveCurrencyFromLocation;
exports.resolveRequestLocation = resolveRequestLocation;
exports.buildCountryFilter = buildCountryFilter;
function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function inferCountryFromCoordinates(lat, lng) {
    if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
    }
    if (lat === 0 && lng === 0)
        return null;
    // UK bounding box
    if (lat >= 49.5 && lat <= 61.0 && lng >= -8.6 && lng <= 2.0) {
        return { country: 'UK', countryCode: 'GB' };
    }
    // Italy bounding box (includes Sicily & Sardinia)
    if (lat >= 35.5 && lat <= 47.5 && lng >= 6.5 && lng <= 18.8) {
        return { country: 'Italy', countryCode: 'IT' };
    }
    // Nigeria bounding box
    if (lat >= 4.0 && lat <= 14.0 && lng >= 2.5 && lng <= 15.0) {
        return { country: 'Nigeria', countryCode: 'NG' };
    }
    return null;
}
function normalizeCountryPair(rawCountry, rawCode) {
    const cLower = String(rawCountry || '').toLowerCase().trim();
    const codeUpper = String(rawCode || '').toUpperCase().trim();
    if (!cLower && !codeUpper)
        return null;
    if (codeUpper === 'IT' ||
        codeUpper === 'ITA' ||
        cLower.includes('italy') ||
        cLower.includes('italia') ||
        cLower.includes('rome') ||
        cLower.includes('milan') ||
        cLower.includes('naples') ||
        cLower.includes('turin')) {
        return { country: 'Italy', countryCode: 'IT' };
    }
    if (codeUpper === 'UK' ||
        codeUpper === 'GB' ||
        codeUpper === 'GBR' ||
        cLower.includes('united kingdom') ||
        cLower.includes('great britain') ||
        cLower.includes('england') ||
        cLower.includes('scotland') ||
        cLower.includes('wales') ||
        cLower.includes('london') ||
        cLower === 'uk' ||
        cLower === 'gb') {
        return { country: 'UK', countryCode: 'GB' };
    }
    if (codeUpper === 'NG' ||
        codeUpper === 'NGA' ||
        cLower.includes('nigeria') ||
        cLower.includes('lagos') ||
        cLower.includes('enugu') ||
        cLower.includes('abuja')) {
        return { country: 'Nigeria', countryCode: 'NG' };
    }
    if (rawCountry && rawCountry.trim()) {
        return { country: rawCountry.trim(), countryCode: codeUpper || 'OT' };
    }
    if (codeUpper) {
        return { country: codeUpper, countryCode: codeUpper };
    }
    return null;
}
function resolveCurrencyFromLocation(country, countryCode) {
    const normalized = normalizeCountryPair(country, countryCode);
    if (normalized?.countryCode === 'IT') {
        return { currency: 'EUR', currencySymbol: '€' };
    }
    if (normalized?.countryCode === 'GB') {
        return { currency: 'GBP', currencySymbol: '£' };
    }
    return { currency: 'NGN', currencySymbol: '₦' };
}
/**
 * Resolves the client's country, country code, currency, and geographic coordinates
 * with strict source precedence so a stale user profile NEVER overrides fresh request
 * headers/query params/GPS coordinates (e.g. when travelling from UK to Italy):
 *   1. Explicit query params
 *   2. Explicit request headers (x-country / x-country-code)
 *   3. Live request GPS coordinates (query lat/lng or x-latitude/x-longitude)
 *   4. Authenticated user's saved country profile
 *   5. Authenticated user's saved coordinates
 */
function resolveRequestLocation(req) {
    const queryCountry = req.query.country || req.query.region;
    const queryCountryCode = req.query.countryCode || req.query.regionCode;
    const headerCountry = req.headers['x-country'] || req.headers['x-region'];
    const headerCountryCode = req.headers['x-country-code'] || req.headers['x-region-code'];
    const user = req.user;
    // Parse live request coordinates separately from stale user profile coordinates
    const rawReqLat = req.query.lat ?? req.query.latitude ?? req.headers['x-latitude'];
    const rawReqLng = req.query.lng ?? req.query.longitude ?? req.headers['x-longitude'];
    const reqLat = rawReqLat !== undefined && rawReqLat !== null && rawReqLat !== '' && !isNaN(Number(rawReqLat)) ? Number(rawReqLat) : undefined;
    const reqLng = rawReqLng !== undefined && rawReqLng !== null && rawReqLng !== '' && !isNaN(Number(rawReqLng)) ? Number(rawReqLng) : undefined;
    const userLat = user?.location?.coordinates?.[1];
    const userLng = user?.location?.coordinates?.[0];
    const lat = reqLat ?? (userLat !== undefined && !isNaN(Number(userLat)) ? Number(userLat) : undefined);
    const lng = reqLng ?? (userLng !== undefined && !isNaN(Number(userLng)) ? Number(userLng) : undefined);
    // Strict tier-by-tier resolution (never mix country from tier 1 with stale countryCode from tier 4)
    let resolved = normalizeCountryPair(queryCountry, queryCountryCode) ||
        normalizeCountryPair(headerCountry, headerCountryCode) ||
        inferCountryFromCoordinates(reqLat, reqLng);
    if (!resolved && user) {
        if (user.isItaly) {
            resolved = { country: 'Italy', countryCode: 'IT' };
        }
        else if (user.isUk) {
            resolved = { country: 'UK', countryCode: 'GB' };
        }
        else {
            resolved =
                normalizeCountryPair(user.country, user.countryCode) ||
                    inferCountryFromCoordinates(userLat !== undefined ? Number(userLat) : undefined, userLng !== undefined ? Number(userLng) : undefined);
        }
    }
    const currencyMeta = resolved
        ? resolveCurrencyFromLocation(resolved.country, resolved.countryCode)
        : undefined;
    return {
        country: resolved?.country,
        countryCode: resolved?.countryCode,
        currency: currencyMeta?.currency,
        currencySymbol: currencyMeta?.currencySymbol,
        lat,
        lng,
    };
}
/**
 * Builds a MongoDB query fragment to match documents by country or countryCode.
 */
function buildCountryFilter(country, countryCode) {
    if (!country && !countryCode)
        return {};
    const orConditions = [];
    const cLower = (country || '').toLowerCase().trim();
    const codeUpper = (countryCode || '').toUpperCase().trim();
    if (cLower === 'uk' ||
        cLower === 'united kingdom' ||
        codeUpper === 'GB' ||
        codeUpper === 'UK') {
        orConditions.push({ country: { $regex: /^(United Kingdom|UK)$/i } });
        orConditions.push({ 'address.country': { $regex: /^(United Kingdom|UK)$/i } });
        orConditions.push({ countryCode: { $regex: /^(GB|UK)$/i } });
        orConditions.push({ 'address.countryCode': { $regex: /^(GB|UK)$/i } });
        orConditions.push({ isUk: true });
    }
    else if (cLower === 'italy' ||
        cLower === 'italia' ||
        codeUpper === 'IT') {
        orConditions.push({ country: { $regex: /^(Italy|Italia)$/i } });
        orConditions.push({ 'address.country': { $regex: /^(Italy|Italia)$/i } });
        orConditions.push({ countryCode: { $regex: /^IT$/i } });
        orConditions.push({ 'address.countryCode': { $regex: /^IT$/i } });
        orConditions.push({ isItaly: true });
    }
    else if (cLower === 'nigeria' ||
        codeUpper === 'NG') {
        orConditions.push({ country: { $regex: /^Nigeria$/i } });
        orConditions.push({ 'address.country': { $regex: /^Nigeria$/i } });
        orConditions.push({ countryCode: { $regex: /^NG$/i } });
        orConditions.push({ 'address.countryCode': { $regex: /^NG$/i } });
        orConditions.push({ isNigeria: true });
        orConditions.push({ country: { $exists: false } });
        orConditions.push({ country: null });
        orConditions.push({ country: '' });
    }
    else {
        if (country) {
            const safeCountry = escapeRegex(country.trim());
            orConditions.push({ country: { $regex: new RegExp(`^${safeCountry}$`, 'i') } });
            orConditions.push({ 'address.country': { $regex: new RegExp(`^${safeCountry}$`, 'i') } });
        }
        if (countryCode) {
            const safeCode = escapeRegex(countryCode.trim());
            orConditions.push({ countryCode: { $regex: new RegExp(`^${safeCode}$`, 'i') } });
            orConditions.push({ 'address.countryCode': { $regex: new RegExp(`^${safeCode}$`, 'i') } });
        }
    }
    return orConditions.length > 0 ? { $or: orConditions } : {};
}
