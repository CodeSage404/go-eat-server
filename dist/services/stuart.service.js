"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = __importDefault(require("crypto"));
const axios_1 = __importDefault(require("axios"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const logger_1 = __importDefault(require("../utils/logger"));
const WEBHOOK_HEADER = 'X-GoEat-Secret';
const WEBHOOK_TOPICS = [
    'package_created',
    'courier_assigned',
    'courier_arriving',
    'courier_waiting',
    'courier_reassigning',
    'package_delivering',
    'package_delivered',
    'package_canceled',
];
const CANCEL_REASON_KEYS = new Set([
    'address_error',
    'courier_issue',
    'customer_cancellation_requested',
    'duplicate_package',
    'incorrect_package',
    'no_supply',
    'other',
    'package_damaged',
    'package_not_ready',
]);
class StuartService {
    constructor() {
        this.tokenCache = null;
        this.webhookSetupInFlight = null;
    }
    getServerBaseUrl() {
        const raw = process.env.SERVER_BASE_URL ||
            process.env.RENDER_EXTERNAL_URL ||
            'https://go-eat-server-z96s.onrender.com';
        return raw.replace(/\/$/, '');
    }
    async getConfig() {
        const setting = await setting_model_1.default.findOne();
        const mode = setting?.stuartMode || ((process.env.STUART_MODE || 'live') === 'sandbox' ? 'sandbox' : 'live');
        // Credentials come from server environment variables only (Render). Never from the database or admin UI.
        const clientId = (process.env.STUART_CLIENT_ID || '').trim();
        const clientSecret = (process.env.STUART_CLIENT_SECRET || '').trim();
        const webhookSecret = (process.env.STUART_WEBHOOK_SECRET || '').trim();
        const baseUrl = mode === 'sandbox' ? 'https://api.sandbox.stuart.com' : 'https://api.stuart.com';
        return { setting, mode, clientId, clientSecret, webhookSecret, baseUrl };
    }
    isEnabled(setting) {
        return Boolean(setting?.enableStuartDelivery);
    }
    async getAccessToken(forceRefresh = false) {
        const { clientId, clientSecret, baseUrl } = await this.getConfig();
        if (!clientId || !clientSecret) {
            throw new Error('Stuart API credentials are not configured.');
        }
        const cacheKey = `${baseUrl}:${clientId}`;
        if (!forceRefresh &&
            this.tokenCache &&
            this.tokenCache.cacheKey === cacheKey &&
            this.tokenCache.expiresAt > Date.now() + 60000) {
            return this.tokenCache.token;
        }
        const body = new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'client_credentials',
            scope: 'api',
        });
        const response = await axios_1.default.post(`${baseUrl}/oauth/token`, body.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 20000,
        });
        const token = response.data?.access_token;
        const expiresIn = Number(response.data?.expires_in) || 2592000;
        if (!token) {
            throw new Error('Stuart did not return an access token.');
        }
        this.tokenCache = {
            token,
            expiresAt: Date.now() + expiresIn * 1000,
            cacheKey,
        };
        return token;
    }
    async request(method, path, data) {
        const { baseUrl } = await this.getConfig();
        let token = await this.getAccessToken();
        const send = async (bearer) => axios_1.default.request({
            method,
            url: `${baseUrl}${path}`,
            data,
            headers: {
                Authorization: `Bearer ${bearer}`,
                'Content-Type': 'application/json',
            },
            timeout: 30000,
        });
        try {
            const res = await send(token);
            return res.data;
        }
        catch (err) {
            if (err?.response?.status === 401) {
                token = await this.getAccessToken(true);
                const res = await send(token);
                return res.data;
            }
            throw err;
        }
    }
    /** Ask Stuart for a price without creating a job. Useful for testing credentials. */
    async getJobPricing(payload) {
        const data = await this.request('POST', '/v2/jobs/pricing', payload);
        return {
            amount: data?.amount,
            amountWithTax: data?.amount_with_tax,
            currency: data?.currency,
        };
    }
    /**
     * Build the Stuart job payload for one GoEatOne order.
     * Stuart uses latitude/longitude numbers; our coordinates are [lng, lat].
     */
    buildJobPayload(order) {
        const restaurant = order?.restaurant || {};
        const customer = order?.customer || {};
        const shortId = String(order?._id || '').substring(0, 6).toUpperCase();
        const restCoords = restaurant?.location?.coordinates || [];
        const restLng = Number(restCoords[0]);
        const restLat = Number(restCoords[1]);
        const addr = restaurant?.address || {};
        const pickupAddress = [
            addr.street,
            addr.city,
            addr.state,
            addr.zipCode,
            addr.country,
        ]
            .filter(Boolean)
            .join(', ') || restaurant?.name || 'GoEatOne outlet';
        const customerAddr = order?.deliveryAddress || {};
        const custCoords = customerAddr?.coordinates || [];
        const custLng = Number(custCoords[0]);
        const custLat = Number(custCoords[1]);
        const dropoffAddress = [
            customerAddr.street || customerAddr.address,
            customerAddr.building,
            customerAddr.city,
            customerAddr.state,
            customerAddr.zipCode,
        ]
            .filter(Boolean)
            .join(', ') || customerAddr.address || 'Customer address';
        const items = Array.isArray(order?.items) ? order.items : [];
        const itemCount = items.reduce((sum, item) => sum + (Number(item?.quantity) || 1), 0);
        const packageType = itemCount > 6 ? 'medium' : 'small';
        const packageDescription = items
            .map((item) => `${item?.quantity || 1}x ${item?.name || 'Item'}`)
            .join(', ')
            .slice(0, 180) || `GoEatOne order #${shortId}`;
        const customerName = String(customer?.name || 'GoEatOne Customer').trim().split(/\s+/);
        const firstname = customerName[0] || 'Customer';
        const lastname = customerName.slice(1).join(' ') || 'Customer';
        const pickupPhone = restaurant?.businessPhone ||
            restaurant?.phone ||
            restaurant?.phoneNumber ||
            restaurant?.phoneContact ||
            process.env.STUART_PICKUP_PHONE ||
            '+440000000000';
        const pickupEmail = restaurant?.businessEmail ||
            restaurant?.email ||
            process.env.STUART_PICKUP_EMAIL ||
            'support@goeatone.com';
        const dropoffPhone = customer?.phoneNumber ||
            customer?.phone ||
            process.env.STUART_DROPOFF_PHONE ||
            '+440000000001';
        const dropoffEmail = customer?.email || pickupEmail;
        const pickupComments = [
            `GoEatOne order #${shortId}`,
            order?.deliveryNotes ? String(order.deliveryNotes).slice(0, 140) : '',
        ]
            .filter(Boolean)
            .join(' - ');
        const dropoffComments = [
            customerAddr.building,
            customerAddr.landmark,
            order?.deliveryInstructions,
        ]
            .filter(Boolean)
            .join(', ')
            .slice(0, 180);
        const pickup = {
            address: pickupAddress,
            comment: pickupComments,
            contact: {
                firstname: 'GoEatOne',
                lastname: String(restaurant?.name || 'Outlet').slice(0, 60),
                phone: String(pickupPhone),
                email: String(pickupEmail),
            },
        };
        if (Number.isFinite(restLat) && Number.isFinite(restLng) && (restLat !== 0 || restLng !== 0)) {
            pickup.latitude = restLat;
            pickup.longitude = restLng;
        }
        const dropoff = {
            address: dropoffAddress,
            comment: dropoffComments || undefined,
            package_type: packageType,
            package_description: packageDescription,
            client_reference: String(order?._id || ''),
            contact: {
                firstname,
                lastname,
                phone: String(dropoffPhone),
                email: String(dropoffEmail),
            },
        };
        if (Number.isFinite(custLat) && Number.isFinite(custLng) && (custLat !== 0 || custLng !== 0)) {
            dropoff.latitude = custLat;
            dropoff.longitude = custLng;
        }
        return {
            job: {
                assignment_code: `GOEAT-${shortId}`,
                pickups: [pickup],
                dropoffs: [dropoff],
            },
        };
    }
    async createJobForOrder(order) {
        const payload = this.buildJobPayload(order);
        const job = await this.request('POST', '/v2/jobs', payload);
        const delivery = Array.isArray(job?.deliveries) ? job.deliveries[0] : undefined;
        return {
            jobId: String(job?.id),
            deliveryId: delivery?.id !== undefined ? String(delivery.id) : undefined,
            trackingUrl: delivery?.tracking_url,
            status: job?.status,
            price: job?.pricing
                ? {
                    amount: job.pricing.price_tax_excluded,
                    amountWithTax: job.pricing.price_tax_included,
                    currency: job.pricing.currency,
                }
                : undefined,
        };
    }
    async getJob(jobId) {
        return this.request('GET', `/v2/jobs/${encodeURIComponent(jobId)}`);
    }
    async cancelJob(jobId, reasonKey = 'other', comment) {
        const key = CANCEL_REASON_KEYS.has(reasonKey) ? reasonKey : 'other';
        return this.request('POST', `/v2/jobs/${encodeURIComponent(jobId)}/cancel`, {
            public_reason_key: key,
            comment: comment || 'Order cancelled on GoEatOne',
        });
    }
    /**
     * Make sure Stuart sends webhook events to this server.
     * Uses STUART_WEBHOOK_SECRET from the server environment.
     * Concurrent calls share one setup run, so only one webhook is registered.
     */
    async ensureWebhookSubscription() {
        if (this.webhookSetupInFlight)
            return this.webhookSetupInFlight;
        this.webhookSetupInFlight = this.setupWebhookSubscription().finally(() => {
            this.webhookSetupInFlight = null;
        });
        return this.webhookSetupInFlight;
    }
    async setupWebhookSubscription() {
        const { webhookSecret } = await this.getConfig();
        const secret = webhookSecret;
        if (!secret) {
            throw new Error('STUART_WEBHOOK_SECRET is not configured on the server.');
        }
        const webhookUrl = `${this.getServerBaseUrl()}/api/v1/stuart/webhook`;
        const listRes = await this.request('GET', '/v2/webhooks');
        const webhooks = Array.isArray(listRes)
            ? listRes
            : Array.isArray(listRes?.webhooks)
                ? listRes.webhooks
                : Array.isArray(listRes?.data)
                    ? listRes.data
                    : [];
        const existing = webhooks.find((w) => w?.url === webhookUrl);
        if (existing) {
            if (existing.authentication_key !== secret || existing.authentication_header !== WEBHOOK_HEADER) {
                await this.request('PUT', `/v2/webhooks/${existing.id}`, {
                    url: webhookUrl,
                    version: 'v3',
                    topics: WEBHOOK_TOPICS,
                    authentication_header: WEBHOOK_HEADER,
                    authentication_key: secret,
                    enabled: true,
                });
                logger_1.default.info('Stuart webhook subscription updated.');
            }
            return;
        }
        await this.request('POST', '/v2/webhooks', {
            url: webhookUrl,
            version: 'v3',
            topics: WEBHOOK_TOPICS,
            authentication_header: WEBHOOK_HEADER,
            authentication_key: secret,
        });
        logger_1.default.info(`Stuart webhook subscription created for ${webhookUrl}`);
    }
    async verifyWebhookRequest(headers) {
        const { webhookSecret } = await this.getConfig();
        if (!webhookSecret)
            return false;
        const headerName = String(process.env.STUART_WEBHOOK_HEADER || WEBHOOK_HEADER).toLowerCase();
        const received = headers?.[headerName] ?? headers?.[WEBHOOK_HEADER.toLowerCase()];
        if (!received)
            return false;
        const a = crypto_1.default.createHash('sha256').update(String(received)).digest();
        const b = crypto_1.default.createHash('sha256').update(String(webhookSecret)).digest();
        return crypto_1.default.timingSafeEqual(a, b);
    }
}
const stuartService = new StuartService();
exports.default = stuartService;
