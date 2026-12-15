import crypto from 'crypto';
import axios, { Method } from 'axios';
import Setting from '../models/setting.model';
import logger from '../utils/logger';

export interface StuartPrice {
  amount?: number;
  amountWithTax?: number;
  currency?: string;
}

export interface StuartJobResult {
  jobId: string;
  deliveryId?: string;
  trackingUrl?: string;
  status?: string;
  price?: StuartPrice;
}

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
  private tokenCache: { token: string; expiresAt: number; cacheKey: string } | null = null;
  private webhookSetupInFlight: Promise<void> | null = null;

  private getServerBaseUrl(): string {
    const raw =
      process.env.SERVER_BASE_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      'https://go-eat-server-z96s.onrender.com';
    return raw.replace(/\/$/, '');
  }

  async getConfig() {
    const setting = await Setting.findOne();
    const mode = setting?.stuartMode || ((process.env.STUART_MODE || 'live') === 'sandbox' ? 'sandbox' : 'live');
    // Credentials come from server environment variables only (Render). Never from the database or admin UI.
    const clientId = (process.env.STUART_CLIENT_ID || '').trim();
    const clientSecret = (process.env.STUART_CLIENT_SECRET || '').trim();
    const webhookSecret = (process.env.STUART_WEBHOOK_SECRET || '').trim();
    const baseUrl = mode === 'sandbox' ? 'https://api.sandbox.stuart.com' : 'https://api.stuart.com';
    return { setting, mode, clientId, clientSecret, webhookSecret, baseUrl };
  }

  isEnabled(setting: any): boolean {
    return Boolean(setting?.enableStuartDelivery);
  }

  private async getAccessToken(forceRefresh = false): Promise<string> {
    const { clientId, clientSecret, baseUrl } = await this.getConfig();
    if (!clientId || !clientSecret) {
      throw new Error('Stuart API credentials are not configured.');
    }

    const cacheKey = `${baseUrl}:${clientId}`;
    if (
      !forceRefresh &&
      this.tokenCache &&
      this.tokenCache.cacheKey === cacheKey &&
      this.tokenCache.expiresAt > Date.now() + 60_000
    ) {
      return this.tokenCache.token;
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
      scope: 'api',
    });

    const response = await axios.post(`${baseUrl}/oauth/token`, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 20_000,
    });

    const token: string = response.data?.access_token;
    const expiresIn: number = Number(response.data?.expires_in) || 2_592_000;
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

  private async request<T = any>(method: Method, path: string, data?: any): Promise<T> {
    const { baseUrl } = await this.getConfig();
    let token = await this.getAccessToken();

    const send = async (bearer: string) =>
      axios.request<T>({
        method,
        url: `${baseUrl}${path}`,
        data,
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
        },
        timeout: 30_000,
      });

    try {
      const res = await send(token);
      return res.data;
    } catch (err: any) {
      if (err?.response?.status === 401) {
        token = await this.getAccessToken(true);
        const res = await send(token);
        return res.data;
      }
      throw err;
    }
  }

  /** Ask Stuart for a price without creating a job. Useful for testing credentials. */
  async getJobPricing(payload: any): Promise<StuartPrice> {
    const data = await this.request<any>('POST', '/v2/jobs/pricing', payload);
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
  buildJobPayload(order: any) {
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
    const itemCount = items.reduce((sum: number, item: any) => sum + (Number(item?.quantity) || 1), 0);
    const packageType = itemCount > 6 ? 'medium' : 'small';
    const packageDescription =
      items
        .map((item: any) => `${item?.quantity || 1}x ${item?.name || 'Item'}`)
        .join(', ')
        .slice(0, 180) || `GoEatOne order #${shortId}`;

    const customerName = String(customer?.name || 'GoEatOne Customer').trim().split(/\s+/);
    const firstname = customerName[0] || 'Customer';
    const lastname = customerName.slice(1).join(' ') || 'Customer';

    const pickupPhone =
      restaurant?.businessPhone ||
      restaurant?.phone ||
      restaurant?.phoneNumber ||
      restaurant?.phoneContact ||
      process.env.STUART_PICKUP_PHONE ||
      '+440000000000';
    const pickupEmail =
      restaurant?.businessEmail ||
      restaurant?.email ||
      process.env.STUART_PICKUP_EMAIL ||
      'support@goeatone.com';
    const dropoffPhone =
      customer?.phoneNumber ||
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

    const pickup: any = {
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

    const dropoff: any = {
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

  async createJobForOrder(order: any): Promise<StuartJobResult> {
    const payload = this.buildJobPayload(order);
    const job = await this.request<any>('POST', '/v2/jobs', payload);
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

  async getJob(jobId: string) {
    return this.request<any>('GET', `/v2/jobs/${encodeURIComponent(jobId)}`);
  }

  async cancelJob(jobId: string, reasonKey = 'other', comment?: string) {
    const key = CANCEL_REASON_KEYS.has(reasonKey) ? reasonKey : 'other';
    return this.request<any>('POST', `/v2/jobs/${encodeURIComponent(jobId)}/cancel`, {
      public_reason_key: key,
      comment: comment || 'Order cancelled on GoEatOne',
    });
  }

  /**
   * Make sure Stuart sends webhook events to this server.
   * Uses STUART_WEBHOOK_SECRET from the server environment.
   * Concurrent calls share one setup run, so only one webhook is registered.
   */
  async ensureWebhookSubscription(): Promise<void> {
    if (this.webhookSetupInFlight) return this.webhookSetupInFlight;
    this.webhookSetupInFlight = this.setupWebhookSubscription().finally(() => {
      this.webhookSetupInFlight = null;
    });
    return this.webhookSetupInFlight;
  }

  private async setupWebhookSubscription(): Promise<void> {
    const { webhookSecret } = await this.getConfig();
    const secret = webhookSecret;
    if (!secret) {
      throw new Error('STUART_WEBHOOK_SECRET is not configured on the server.');
    }

    const webhookUrl = `${this.getServerBaseUrl()}/api/v1/stuart/webhook`;
    const listRes = await this.request<any>('GET', '/v2/webhooks');
    const webhooks: any[] = Array.isArray(listRes)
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
        logger.info('Stuart webhook subscription updated.');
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
    logger.info(`Stuart webhook subscription created for ${webhookUrl}`);
  }

  async verifyWebhookRequest(headers: Record<string, any>): Promise<boolean> {
    const { webhookSecret } = await this.getConfig();
    if (!webhookSecret) return false;
    const headerName = String(process.env.STUART_WEBHOOK_HEADER || WEBHOOK_HEADER).toLowerCase();
    const received = headers?.[headerName] ?? headers?.[WEBHOOK_HEADER.toLowerCase()];
    if (!received) return false;

    const a = crypto.createHash('sha256').update(String(received)).digest();
    const b = crypto.createHash('sha256').update(String(webhookSecret)).digest();
    return crypto.timingSafeEqual(a, b);
  }
}

const stuartService = new StuartService();
export default stuartService;
