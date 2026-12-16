"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const catchAsync_1 = require("../utils/catchAsync");
const stuart_service_1 = __importDefault(require("../services/stuart.service"));
const order_service_1 = __importDefault(require("../services/order.service"));
const order_model_1 = __importDefault(require("../models/order.model"));
const logger_1 = __importDefault(require("../utils/logger"));
const isObjectId = (value) => typeof value === 'string' && /^[a-fA-F0-9]{24}$/.test(value);
async function resolveOrder(reference, deliveryId) {
    const ref = reference !== undefined && reference !== null ? String(reference) : '';
    if (isObjectId(ref)) {
        const byId = await order_model_1.default.findById(ref);
        if (byId)
            return byId;
    }
    if (ref) {
        const byRef = await order_model_1.default.findOne({ stuartJobId: ref });
        if (byRef)
            return byRef;
    }
    if (deliveryId !== undefined && deliveryId !== null) {
        return order_model_1.default.findOne({ stuartDeliveryId: String(deliveryId) });
    }
    return null;
}
const stuartController = {
    /**
     * Public webhook endpoint called by Stuart for delivery status events.
     * Protected by the shared X-GoEat-Secret header we register with Stuart.
     */
    webhook: (0, catchAsync_1.catchAsync)(async (req, res) => {
        const valid = await stuart_service_1.default.verifyWebhookRequest(req.headers);
        if (!valid) {
            return res.status(401).json({ status: 'fail', message: 'Invalid Stuart webhook credentials' });
        }
        const payload = req.body || {};
        try {
            const topic = payload.topic ? String(payload.topic) : '';
            if (!topic && payload.job) {
                // Legacy v2 webhook: { job: { deliveries: [{ id, client_reference, status }] } }
                const deliveries = Array.isArray(payload.job?.deliveries) ? payload.job.deliveries : [];
                for (const delivery of deliveries) {
                    const order = await resolveOrder(delivery?.client_reference, delivery?.id);
                    if (!order)
                        continue;
                    await order_service_1.default.applyStuartEvent(order._id.toString(), String(delivery?.status || ''), {
                        package: { id: delivery?.id, reference: delivery?.client_reference },
                        delivery,
                    });
                }
            }
            else if (topic) {
                // v3 webhook: { topic, details: { package: { id, reference, ... }, ... } }
                const pkg = payload.details?.package || {};
                const order = await resolveOrder(pkg.reference, pkg.id);
                if (order) {
                    await order_service_1.default.applyStuartEvent(order._id.toString(), topic, payload.details || {});
                }
                else {
                    logger_1.default.warn(`Stuart webhook "${topic}" received for unknown order reference ${pkg.reference || pkg.id || 'none'}`);
                }
            }
        }
        catch (err) {
            logger_1.default.error('Error processing Stuart webhook:', err);
        }
        // Always acknowledge receipt so Stuart does not retry endlessly
        res.status(200).json({ status: 'success' });
    }),
};
exports.default = stuartController;
