import { Request, Response } from 'express';
import { catchAsync } from '../utils/catchAsync';
import stuartService from '../services/stuart.service';
import orderService from '../services/order.service';
import Order from '../models/order.model';
import logger from '../utils/logger';

const isObjectId = (value: any): boolean =>
  typeof value === 'string' && /^[a-fA-F0-9]{24}$/.test(value);

async function resolveOrder(reference: any, deliveryId?: any) {
  const ref = reference !== undefined && reference !== null ? String(reference) : '';
  if (isObjectId(ref)) {
    const byId = await Order.findById(ref);
    if (byId) return byId;
  }
  if (ref) {
    const byRef = await Order.findOne({ stuartJobId: ref });
    if (byRef) return byRef;
  }
  if (deliveryId !== undefined && deliveryId !== null) {
    return Order.findOne({ stuartDeliveryId: String(deliveryId) });
  }
  return null;
}

const stuartController = {
  /**
   * Public webhook endpoint called by Stuart for delivery status events.
   * Protected by the shared X-GoEat-Secret header we register with Stuart.
   */
  webhook: catchAsync(async (req: Request, res: Response) => {
    const valid = await stuartService.verifyWebhookRequest(req.headers as any);
    if (!valid) {
      return res.status(401).json({ status: 'fail', message: 'Invalid Stuart webhook credentials' });
    }

    const payload: any = req.body || {};

    try {
      const topic = payload.topic ? String(payload.topic) : '';

      if (!topic && payload.job) {
        // Legacy v2 webhook: { job: { deliveries: [{ id, client_reference, status }] } }
        const deliveries = Array.isArray(payload.job?.deliveries) ? payload.job.deliveries : [];
        for (const delivery of deliveries) {
          const order = await resolveOrder(delivery?.client_reference, delivery?.id);
          if (!order) continue;
          await orderService.applyStuartEvent(order._id.toString(), String(delivery?.status || ''), {
            package: { id: delivery?.id, reference: delivery?.client_reference },
            delivery,
          });
        }
      } else if (topic) {
        // v3 webhook: { topic, details: { package: { id, reference, ... }, ... } }
        const pkg = payload.details?.package || {};
        const order = await resolveOrder(pkg.reference, pkg.id);
        if (order) {
          await orderService.applyStuartEvent(order._id.toString(), topic, payload.details || {});
        } else {
          logger.warn(
            `Stuart webhook "${topic}" received for unknown order reference ${pkg.reference || pkg.id || 'none'}`
          );
        }
      }
    } catch (err: any) {
      logger.error('Error processing Stuart webhook:', err);
    }

    // Always acknowledge receipt so Stuart does not retry endlessly
    res.status(200).json({ status: 'success' });
  }),
};

export default stuartController;
