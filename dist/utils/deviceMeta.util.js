"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseFriendlyDeviceName = parseFriendlyDeviceName;
exports.resolveLocationFromIp = resolveLocationFromIp;
const logger_1 = __importDefault(require("./logger"));
/**
 * Parses a raw User-Agent / deviceName / platform into a clear, human-readable
 * label like "Chrome on MacBook (macOS)", "Edge on Windows PC", or "Safari on iPhone".
 */
function parseFriendlyDeviceName(input) {
    const ua = String(input.userAgent || '').trim();
    const rawName = String(input.deviceName || '').trim();
    const platform = String(input.platform || '').trim().toLowerCase();
    // If the client already sent a specific hardware name (e.g., "iPhone 15 Pro", "Dell XPS 13", "Samsung Galaxy S24")
    const isGenericName = !rawName ||
        /^(web|web browser|browser|device|mobile device|unknown|unknown device|android|ios)$/i.test(rawName);
    // Detect browser from User-Agent
    let browser = '';
    if (/Edg\//i.test(ua))
        browser = 'Microsoft Edge';
    else if (/OPR\/|Opera/i.test(ua))
        browser = 'Opera';
    else if (/Brave/i.test(ua))
        browser = 'Brave';
    else if (/SamsungBrowser/i.test(ua))
        browser = 'Samsung Internet';
    else if (/Firefox\/|FxiOS/i.test(ua))
        browser = 'Firefox';
    else if (/CriOS|Chrome\//i.test(ua) && !/Edg\//i.test(ua))
        browser = 'Chrome';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua))
        browser = 'Safari';
    else if (/Expo|okhttp|GoEat/i.test(ua))
        browser = 'GoEatOne App';
    // Detect OS & device type from User-Agent / platform
    let osLabel = '';
    if (/iPhone/i.test(ua)) {
        osLabel = 'iPhone (iOS)';
    }
    else if (/iPad/i.test(ua)) {
        osLabel = 'iPad (iPadOS)';
    }
    else if (/Macintosh|Mac OS X/i.test(ua)) {
        osLabel = 'MacBook / Mac (macOS)';
    }
    else if (/Windows NT 10\.0|Windows NT 11/i.test(ua)) {
        osLabel = 'Windows PC';
    }
    else if (/Windows/i.test(ua)) {
        osLabel = 'Windows PC';
    }
    else if (/Android/i.test(ua)) {
        // Try to extract Android device model from UA "(Linux; Android 14; SM-S918B)"
        const modelMatch = ua.match(/Android\s[\d.]+;\s*([^;)]+?)(?:\sBuild\/|[;)])/i);
        const model = modelMatch?.[1]?.trim();
        if (model && model.toLowerCase() !== 'k' && model.length > 1) {
            osLabel = `${model} (Android)`;
        }
        else {
            osLabel = 'Android Device';
        }
    }
    else if (/CrOS/i.test(ua)) {
        osLabel = 'Chromebook';
    }
    else if (/Linux/i.test(ua)) {
        osLabel = 'Linux PC';
    }
    else if (platform === 'ios') {
        osLabel = 'iOS Device';
    }
    else if (platform === 'android') {
        osLabel = 'Android Device';
    }
    else if (platform === 'web') {
        osLabel = 'Web Browser';
    }
    let friendlyDeviceName = '';
    if (!isGenericName) {
        friendlyDeviceName =
            browser && !rawName.toLowerCase().includes(browser.toLowerCase()) && platform === 'web'
                ? `${browser} on ${rawName}`
                : rawName;
    }
    else if (browser && osLabel && browser !== osLabel) {
        friendlyDeviceName = `${browser} on ${osLabel}`;
    }
    else if (osLabel) {
        friendlyDeviceName = osLabel;
    }
    else if (browser) {
        friendlyDeviceName = browser;
    }
    else {
        friendlyDeviceName = rawName || 'Unknown Device';
    }
    // Stable fingerprint that survives minor browser patch updates (e.g. Chrome 131 -> Chrome 132)
    const deviceFingerprint = `${(browser || platform || 'app').toLowerCase()}|${(osLabel || rawName || 'unknown').toLowerCase()}`;
    return {
        friendlyDeviceName,
        browser: browser || undefined,
        os: osLabel || undefined,
        deviceFingerprint,
    };
}
function isPrivateOrLocalIp(ip) {
    const clean = ip.replace(/^::ffff:/i, '').trim();
    if (!clean)
        return true;
    if (clean === '::1' || clean === 'localhost' || clean.startsWith('127.'))
        return true;
    if (clean.startsWith('10.') || clean.startsWith('192.168.'))
        return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean))
        return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:'))
        return true;
    return false;
}
/**
 * Resolves an approximate city/region/country label from an IP address using
 * fast public GeoIP endpoints with a strict 2-second timeout.
 */
async function resolveLocationFromIp(rawIp) {
    if (!rawIp)
        return undefined;
    const cleanIp = rawIp.split(',')[0].trim().replace(/^::ffff:/i, '');
    if (isPrivateOrLocalIp(cleanIp))
        return undefined;
    // Primary lookup: ip-api.com (fast, no key needed for server lookups)
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2000);
        const res = await fetch(`http://ip-api.com/json/${encodeURIComponent(cleanIp)}?fields=status,city,regionName,country`, { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
            const data = await res.json();
            if (data?.status === 'success') {
                const parts = [data.city, data.regionName, data.country].filter(Boolean);
                // Avoid repeating city === regionName (e.g. "Lagos, Lagos, Nigeria" -> "Lagos, Nigeria")
                const unique = Array.from(new Set(parts));
                if (unique.length > 0)
                    return unique.join(', ');
            }
        }
    }
    catch (err) {
        logger_1.default.debug(`Primary GeoIP lookup skipped for ${cleanIp}: ${err?.message || err}`);
    }
    // Fallback lookup: ipapi.co
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2000);
        const res = await fetch(`https://ipapi.co/${encodeURIComponent(cleanIp)}/json/`, {
            signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
            const data = await res.json();
            if (!data?.error) {
                const parts = [data.city, data.region, data.country_name].filter(Boolean);
                const unique = Array.from(new Set(parts));
                if (unique.length > 0)
                    return unique.join(', ');
            }
        }
    }
    catch {
        // Non-blocking fallback
    }
    return undefined;
}
