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
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const maps_service_1 = __importDefault(require("../services/maps.service"));
const nigeriaLocations_1 = require("../utils/nigeriaLocations");
const user_model_1 = __importStar(require("../models/user.model"));
const order_model_1 = __importStar(require("../models/order.model"));
const io_1 = require("../io");
const constants_1 = require("../types/constants");
const locationResolver_1 = require("../utils/locationResolver");
class LocationController {
    constructor() {
        /**
         * Returns a list of all states in Nigeria using the nigeriaLocations library module
         */
        this.getNigeriaStates = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const states = (0, nigeriaLocations_1.getStates)();
            res.status(200).json({
                status: 'success',
                data: {
                    states
                }
            });
        });
        /**
         * Suggests place/address predictions using:
         * 1. Google Maps Library Autocomplete API
         * 2. OpenStreetMap Nominatim Places Search API (fallback)
         * 3. Local nigeriaLocations library matching states & LGAs (fallback)
         */
        this.autocomplete = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { query } = req.query;
            if (!query || typeof query !== 'string') {
                throw new appError_1.default('Search query parameter is required', 400);
            }
            let predictions = [];
            // 1. Try Google Maps Place Autocomplete
            try {
                const googleResults = await maps_service_1.default.getPlaceAutocomplete(query);
                if (googleResults && googleResults.length > 0) {
                    predictions = googleResults.map((p) => ({
                        description: p.description,
                        placeId: p.place_id,
                        coordinates: [3.3792, 6.5244] // Default placeholder, resolved by client geocode later
                    }));
                }
            }
            catch (err) {
                // Ignore Google error
            }
            const reqLoc = (0, locationResolver_1.resolveRequestLocation)(req);
            const nomCountryParam = reqLoc.countryCode === 'IT'
                ? '&countrycodes=it'
                : reqLoc.countryCode === 'GB' || reqLoc.countryCode === 'UK'
                    ? '&countrycodes=gb'
                    : reqLoc.countryCode === 'NG'
                        ? '&countrycodes=ng'
                        : '&countrycodes=ng,gb,it';
            // 2. Fallback to OpenStreetMap Nominatim Search API scoped to client's region
            if (predictions.length === 0) {
                try {
                    const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}${nomCountryParam}&format=jsonv2&limit=8`, {
                        headers: {
                            'User-Agent': 'GoEatApp/1.0 (support@goeatone.com)',
                            'Accept': 'application/json',
                        }
                    });
                    const rawText = await nomRes.text();
                    if (rawText && rawText.startsWith('[')) {
                        const nomData = JSON.parse(rawText);
                        if (Array.isArray(nomData) && nomData.length > 0) {
                            predictions = nomData.map((item) => ({
                                description: item.display_name,
                                placeId: `nom_${item.place_id}`,
                                coordinates: [Number(item.lon), Number(item.lat)]
                            }));
                        }
                    }
                }
                catch (nomErr) {
                    // Ignore fallback error
                }
            }
            // 3. Fallback to local nigeriaLocations library ONLY when searching Nigeria or unspecified
            if (predictions.length === 0 && (!reqLoc.countryCode || reqLoc.countryCode === 'NG')) {
                const localMatches = (0, nigeriaLocations_1.searchNigeriaLocations)(query);
                predictions = localMatches.map(description => ({
                    description,
                    placeId: `local_${description.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                    coordinates: [3.3792, 6.5244] // default to Lagos coordinates
                }));
            }
            res.status(200).json({
                status: 'success',
                data: {
                    predictions
                }
            });
        });
        /**
         * Detects location by reverse geocoding coordinates (latitude and longitude)
         * Resolves precise address (e.g. "Agbani, Enugu, Nigeria") and never returns plain "Nigeria"
         */
        this.detectLocation = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { latitude, longitude } = req.query;
            if (!latitude || !longitude) {
                throw new appError_1.default('Latitude and longitude are required', 400);
            }
            const lat = Number(latitude);
            const lng = Number(longitude);
            if (isNaN(lat) || isNaN(lng)) {
                throw new appError_1.default('Invalid coordinates format', 400);
            }
            let address = '';
            let country = '';
            let countryCode = '';
            let resolvedCity = '';
            // 1. Try Google Maps Reverse Geocoding
            try {
                const apiKey = process.env.GOOGLE_MAPS_API_KEY;
                if (apiKey) {
                    const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`);
                    const data = (await response.json());
                    if (data.results && data.results.length > 0) {
                        const formatted = data.results[0].formatted_address;
                        if (formatted && formatted.toLowerCase() !== 'nigeria') {
                            address = formatted;
                        }
                        const cityComp = data.results[0].address_components?.find((c) => c.types?.includes('locality') || c.types?.includes('administrative_area_level_2'));
                        if (cityComp) {
                            resolvedCity = cityComp.long_name;
                        }
                        const countryComp = data.results[0].address_components?.find((c) => c.types?.includes('country'));
                        if (countryComp) {
                            if (countryComp.short_name === 'IT' || countryComp.long_name === 'Italy') {
                                country = 'Italy';
                                countryCode = 'IT';
                            }
                            else if (countryComp.short_name === 'GB' ||
                                countryComp.short_name === 'UK' ||
                                countryComp.long_name?.includes('United Kingdom')) {
                                country = 'United Kingdom';
                                countryCode = 'GB';
                            }
                            else if (countryComp.short_name === 'NG' || countryComp.long_name === 'Nigeria') {
                                country = 'Nigeria';
                                countryCode = 'NG';
                            }
                            else {
                                country = 'Other';
                                countryCode = countryComp.short_name || 'OT';
                            }
                        }
                    }
                }
            }
            catch (err) {
                // Fallback
            }
            // 2. High-precision Reverse Geocoding via BigDataCloud client (fast, reliable, no key needed)
            if (!address || address.toLowerCase() === 'nigeria') {
                try {
                    const bdcResponse = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`);
                    if (bdcResponse.ok) {
                        const bdcData = (await bdcResponse.json());
                        if (bdcData) {
                            const rawParts = [
                                bdcData.locality,
                                bdcData.city,
                                bdcData.principalSubdivision,
                                bdcData.countryName,
                            ].filter(Boolean);
                            if (rawParts.length > 0) {
                                const uniqueParts = rawParts.filter((part, idx) => rawParts.indexOf(part) === idx);
                                address = uniqueParts.join(', ');
                            }
                            if (bdcData.city) {
                                resolvedCity = bdcData.city;
                            }
                            else if (bdcData.locality) {
                                resolvedCity = bdcData.locality;
                            }
                            else if (bdcData.principalSubdivision) {
                                resolvedCity = bdcData.principalSubdivision;
                            }
                            if (bdcData.countryName) {
                                const bdcCountry = (bdcData.countryName || '').toLowerCase();
                                if (bdcCountry.includes('italy') || bdcData.countryCode === 'IT') {
                                    country = 'Italy';
                                    countryCode = 'IT';
                                }
                                else if (bdcCountry.includes('united kingdom') || bdcData.countryCode === 'GB' || bdcData.countryCode === 'UK') {
                                    country = 'United Kingdom';
                                    countryCode = 'GB';
                                }
                                else if (bdcCountry.includes('nigeria') || bdcData.countryCode === 'NG') {
                                    country = 'Nigeria';
                                    countryCode = 'NG';
                                }
                                else {
                                    country = bdcData.countryName;
                                    countryCode = bdcData.countryCode || 'OT';
                                }
                            }
                        }
                    }
                }
                catch (bdcErr) {
                    // Fallback
                }
            }
            // 3. Fallback to Nominatim (OpenStreetMap)
            if (!address || address.toLowerCase() === 'nigeria') {
                try {
                    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2`, {
                        headers: {
                            'User-Agent': 'GoEatOne/1.0 (support@goeatone.com)',
                            'Accept': 'application/json',
                        }
                    });
                    const rawText = await response.text();
                    if (rawText && rawText.startsWith('{')) {
                        const data = JSON.parse(rawText);
                        if (data && data.display_name) {
                            address = data.display_name;
                        }
                        if (data && data.address) {
                            if (data.address.city || data.address.town || data.address.village || data.address.suburb) {
                                resolvedCity = data.address.city || data.address.town || data.address.village || data.address.suburb;
                            }
                            const nomCountry = (data.address.country || '').toLowerCase();
                            const nomCode = (data.address.country_code || '').toLowerCase();
                            if (nomCode === 'it' || nomCountry.includes('italy') || nomCountry.includes('italia')) {
                                country = 'Italy';
                                countryCode = 'IT';
                            }
                            else if (nomCode === 'gb' || nomCode === 'uk' || nomCountry.includes('united kingdom')) {
                                country = 'United Kingdom';
                                countryCode = 'GB';
                            }
                            else if (nomCode === 'ng' || nomCountry.includes('nigeria')) {
                                country = 'Nigeria';
                                countryCode = 'NG';
                            }
                            else if (nomCountry) {
                                country = 'Other';
                                countryCode = nomCode ? nomCode.toUpperCase() : 'OT';
                            }
                        }
                    }
                }
                catch (nominatimErr) {
                    // Fallback
                }
            }
            // 4. Coordinate bounding box & address text fallback — runs ALWAYS if country is unresolved
            // (never defaults Italian/UK coordinates to Nigeria when reverse geocoders fail)
            if (!country || !countryCode) {
                const fromCoords = (0, locationResolver_1.inferCountryFromCoordinates)(lat, lng);
                if (fromCoords) {
                    country = fromCoords.countryCode === 'GB' ? 'United Kingdom' : fromCoords.country;
                    countryCode = fromCoords.countryCode;
                }
                else if (address) {
                    const fromAddr = (0, locationResolver_1.normalizeCountryPair)(address, '');
                    if (fromAddr) {
                        country = fromAddr.countryCode === 'GB' ? 'United Kingdom' : fromAddr.country;
                        countryCode = fromAddr.countryCode;
                    }
                }
            }
            if (!country) {
                country = 'Nigeria';
                countryCode = 'NG';
            }
            // 5. Intelligent Named City Fallback (NEVER display raw coordinates or "Precise Location (lat, lng)")
            if (!address || address.toLowerCase() === 'nigeria') {
                const KNOWN_NIGERIAN_HUBS = [
                    { name: 'Lagos', state: 'Lagos', lat: 6.5244, lng: 3.3792 },
                    { name: 'Ikeja', state: 'Lagos', lat: 6.6018, lng: 3.3515 },
                    { name: 'Victoria Island', state: 'Lagos', lat: 6.4281, lng: 3.4219 },
                    { name: 'Abuja', state: 'FCT', lat: 9.0765, lng: 7.3986 },
                    { name: 'Ibadan', state: 'Oyo', lat: 7.3775, lng: 3.9470 },
                    { name: 'Port Harcourt', state: 'Rivers', lat: 4.8156, lng: 7.0498 },
                    { name: 'Enugu', state: 'Enugu', lat: 6.4483, lng: 7.5139 },
                    { name: 'Benin City', state: 'Edo', lat: 6.3350, lng: 5.6037 },
                    { name: 'Kano', state: 'Kano', lat: 12.0022, lng: 8.5920 },
                    { name: 'Owerri', state: 'Imo', lat: 5.4836, lng: 7.0332 },
                    { name: 'Calabar', state: 'Cross River', lat: 4.9757, lng: 8.3417 },
                    { name: 'Abeokuta', state: 'Ogun', lat: 7.1475, lng: 3.3619 },
                    { name: 'Akure', state: 'Ondo', lat: 7.2571, lng: 5.2058 },
                    { name: 'Warri', state: 'Delta', lat: 5.5174, lng: 5.7501 },
                    { name: 'Ilorin', state: 'Kwara', lat: 8.4799, lng: 4.5418 },
                    { name: 'Jos', state: 'Plateau', lat: 9.8965, lng: 8.8583 },
                    { name: 'Kaduna', state: 'Kaduna', lat: 10.5105, lng: 7.4165 },
                    { name: 'Asaba', state: 'Delta', lat: 6.2059, lng: 6.6959 },
                    { name: 'Uyo', state: 'Akwa Ibom', lat: 5.0377, lng: 7.9128 },
                ];
                if (country === 'Italy' || countryCode === 'IT') {
                    address = 'Rome, Italy';
                    resolvedCity = 'Rome';
                }
                else if (country === 'UK' || country === 'United Kingdom' || countryCode === 'GB' || countryCode === 'UK') {
                    address = 'London, United Kingdom';
                    resolvedCity = 'London';
                }
                else {
                    // Find nearest hub
                    let closest = KNOWN_NIGERIAN_HUBS[0];
                    let minDistanceSq = Infinity;
                    for (const hub of KNOWN_NIGERIAN_HUBS) {
                        const dSq = (lat - hub.lat) ** 2 + (lng - hub.lng) ** 2;
                        if (dSq < minDistanceSq) {
                            minDistanceSq = dSq;
                            closest = hub;
                        }
                    }
                    address = `${closest.name}, ${closest.state}, Nigeria`;
                    resolvedCity = closest.name;
                }
            }
            if (!resolvedCity) {
                resolvedCity = address.split(',')[0].trim();
            }
            const isNigeria = countryCode === 'NG';
            const isItaly = countryCode === 'IT';
            const isUk = countryCode === 'GB' || countryCode === 'UK';
            const { currency, currencySymbol } = (0, locationResolver_1.resolveCurrencyFromLocation)(country, countryCode);
            res.status(200).json({
                status: 'success',
                data: {
                    address,
                    city: resolvedCity,
                    coords: { latitude: lat, longitude: lng },
                    country,
                    countryCode,
                    currency,
                    currencySymbol,
                    isNigeria,
                    isItaly,
                    isUk,
                },
            });
        });
        /**
         * Detects user's country from request IP address
         * Returns targetRoute ('ng', 'it', or 'uk') for coming-soons web app redirection
         */
        this.detectIpCountry = (0, catchAsync_1.catchAsync)(async (req, res) => {
            let clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
                req.socket.remoteAddress ||
                req.ip ||
                '';
            if (clientIp.startsWith('::ffff:')) {
                clientIp = clientIp.replace('::ffff:', '');
            }
            let countryCode = 'UK';
            let country = 'United Kingdom';
            let targetRoute = 'uk';
            const isLocalIp = !clientIp ||
                clientIp === '::1' ||
                clientIp === '127.0.0.1' ||
                clientIp.startsWith('192.168.') ||
                clientIp.startsWith('10.') ||
                clientIp.startsWith('172.16.');
            if (!isLocalIp) {
                try {
                    const response = await fetch(`https://ipapi.co/${clientIp}/json/`, {
                        headers: { 'User-Agent': 'GoEatApp/1.0' },
                    });
                    const data = (await response.json());
                    if (data && data.country_code) {
                        countryCode = data.country_code.toUpperCase();
                        country = data.country_name || countryCode;
                    }
                }
                catch (err) {
                    try {
                        const fallbackRes = await fetch(`http://ip-api.com/json/${clientIp}`);
                        const fallbackData = (await fallbackRes.json());
                        if (fallbackData && fallbackData.countryCode) {
                            countryCode = fallbackData.countryCode.toUpperCase();
                            country = fallbackData.country || countryCode;
                        }
                    }
                    catch (fErr) {
                        // Ignore fallback error
                    }
                }
            }
            if (countryCode === 'NG') {
                targetRoute = 'ng';
                country = 'Nigeria';
            }
            else if (countryCode === 'IT') {
                targetRoute = 'it';
                country = 'Italy';
            }
            else if (countryCode === 'GB' || countryCode === 'UK') {
                targetRoute = 'uk';
                country = 'United Kingdom';
                countryCode = 'UK';
            }
            else {
                targetRoute = 'uk';
            }
            const isNigeria = targetRoute === 'ng';
            const isItaly = targetRoute === 'it';
            const isUk = targetRoute === 'uk';
            const { currency, currencySymbol } = (0, locationResolver_1.resolveCurrencyFromLocation)(country, countryCode);
            res.status(200).json({
                status: 'success',
                data: {
                    ip: clientIp,
                    country,
                    countryCode,
                    currency,
                    currencySymbol,
                    targetRoute,
                    isNigeria,
                    isItaly,
                    isUk,
                },
            });
        });
        /**
         * Updates authenticated user's (rider, driver, or customer) live GPS coordinates and online status
         */
        this.updateLocation = (0, catchAsync_1.catchAsync)(async (req, res) => {
            if (!req.user) {
                throw new appError_1.default('You are not logged in! Please log in to get access.', 401);
            }
            const { coordinates, heading, speed, country: bodyCountry, countryCode: bodyCountryCode } = req.body;
            if (!coordinates || !Array.isArray(coordinates) || coordinates.length < 2) {
                throw new appError_1.default('Valid [longitude, latitude] coordinates are required', 400);
            }
            const [lng, lat] = coordinates.map(Number);
            if (isNaN(lng) || isNaN(lat)) {
                throw new appError_1.default('Invalid coordinates format', 400);
            }
            // Keep user's country & currency flags synchronized when they travel across regions (e.g. UK -> Italy)
            const detectedCountry = (0, locationResolver_1.normalizeCountryPair)(bodyCountry, bodyCountryCode) ||
                (0, locationResolver_1.inferCountryFromCoordinates)(lat, lng);
            const userUpdate = {
                location: {
                    type: 'Point',
                    coordinates: [lng, lat],
                },
                isOnline: true,
            };
            if (detectedCountry) {
                userUpdate.country = detectedCountry.countryCode === 'GB' ? 'United Kingdom' : detectedCountry.country;
                userUpdate.countryCode = detectedCountry.countryCode;
                userUpdate.isItaly = detectedCountry.countryCode === 'IT';
                userUpdate.isUk = detectedCountry.countryCode === 'GB';
                userUpdate.isNigeria = detectedCountry.countryCode === 'NG';
            }
            await user_model_1.default.findByIdAndUpdate(req.user._id, userUpdate);
            // If courier has active delivery orders, stream live location update to customer
            if (req.user.role === user_model_1.UserRole.RIDER) {
                try {
                    const activeOrders = await order_model_1.default.find({
                        rider: req.user._id,
                        status: {
                            $in: [
                                order_model_1.OrderStatus.COURIER_ASSIGNED,
                                order_model_1.OrderStatus.READY_FOR_COLLECTION,
                                order_model_1.OrderStatus.COURIER_COLLECTED,
                                order_model_1.OrderStatus.OUT_FOR_DELIVERY,
                            ],
                        },
                    }).select('_id customer status');
                    for (const ord of activeOrders) {
                        if (ord.customer) {
                            (0, io_1.emitToUser)(ord.customer.toString(), constants_1.SOCKET_EVENTS.RIDER_LOCATION_UPDATE, {
                                orderId: ord._id.toString(),
                                coordinates: [lng, lat],
                                heading: heading || 0,
                                speed: speed || 0,
                                timestamp: new Date().toISOString(),
                            });
                        }
                    }
                }
                catch (streamErr) {
                    // Non-blocking
                }
            }
            res.status(200).json({
                status: 'success',
                message: 'Location updated successfully',
                data: {
                    coordinates: [lng, lat],
                    heading,
                    speed,
                },
            });
        });
        /**
         * Calculates route distance and driving duration between origin and destination coordinates
         */
        this.getDistance = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { origin, destination } = req.body;
            if (!origin || !destination || !Array.isArray(origin) || !Array.isArray(destination)) {
                throw new appError_1.default('Origin and destination [longitude, latitude] coordinates are required', 400);
            }
            const result = await maps_service_1.default.getDistanceAndTime([Number(origin[0]), Number(origin[1])], [Number(destination[0]), Number(destination[1])]);
            res.status(200).json({
                status: 'success',
                data: {
                    distanceText: result.distance || '0 km',
                    durationText: result.duration || '0 mins',
                    distanceValue: result.distanceValue || 0,
                    durationValue: result.durationValue || 0,
                },
            });
        });
    }
}
exports.default = new LocationController();
