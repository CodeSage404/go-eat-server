"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const foundingPartner_service_1 = __importDefault(require("../services/foundingPartner.service"));
class FoundingPartnerController {
    constructor() {
        /** Admin: programme status, history and current listing allowance for one seller. */
        this.getStatus = async (req, res, next) => {
            try {
                const restaurantId = String(req.params.id);
                const restaurant = await restaurant_model_1.default.findById(restaurantId).populate('owner', 'name email phoneNumber');
                if (!restaurant)
                    return next(new (require('../utils/appError').default)('Restaurant not found', 404));
                const allowance = await foundingPartner_service_1.default.enforceListingAllowance(restaurant._id.toString());
                res.status(200).json({
                    status: 'success',
                    data: {
                        restaurantId: restaurant._id,
                        planTier: restaurant.subscriptionPlan || 'payg',
                        status: foundingPartner_service_1.default.getStatus(restaurant),
                        history: restaurant.foundingPartnerHistory || [],
                        allowance,
                    },
                });
            }
            catch (err) {
                next(err);
            }
        };
        this.activate = async (req, res, next) => {
            try {
                const admin = req.user;
                const result = await foundingPartner_service_1.default.activate(String(req.params.id), admin, {
                    months: req.body?.months ? Number(req.body.months) : undefined,
                    note: req.body?.note,
                });
                res.status(200).json({
                    status: 'success',
                    message: 'Founding Partners Programme activated.',
                    data: { status: result.status, restaurant: result.restaurant },
                });
            }
            catch (err) {
                next(err);
            }
        };
        this.extend = async (req, res, next) => {
            try {
                const admin = req.user;
                const result = await foundingPartner_service_1.default.extend(String(req.params.id), admin, {
                    days: req.body?.days ? Number(req.body.days) : undefined,
                    months: req.body?.months ? Number(req.body.months) : undefined,
                    note: req.body?.note,
                });
                res.status(200).json({
                    status: 'success',
                    message: 'Founding Partners Programme extended.',
                    data: { status: result.status },
                });
            }
            catch (err) {
                next(err);
            }
        };
        this.end = async (req, res, next) => {
            try {
                const admin = req.user;
                const result = await foundingPartner_service_1.default.end(String(req.params.id), admin, { note: req.body?.note });
                res.status(200).json({
                    status: 'success',
                    message: 'Founding Partners Programme ended.',
                    data: { status: result.status, allowance: result.allowance },
                });
            }
            catch (err) {
                next(err);
            }
        };
        /** Partner: own plan, allowance and counters. */
        this.getMyAllowance = async (req, res, next) => {
            try {
                const user = req.user;
                const restaurant = await restaurant_model_1.default.findOne({ owner: user._id });
                if (!restaurant) {
                    return res.status(200).json({
                        status: 'success',
                        data: { allowance: null, status: null, planTier: null },
                    });
                }
                const allowance = await foundingPartner_service_1.default.enforceListingAllowance(restaurant._id.toString());
                res.status(200).json({
                    status: 'success',
                    data: {
                        restaurantId: restaurant._id,
                        planTier: allowance.planTier,
                        status: foundingPartner_service_1.default.getStatus(restaurant),
                        allowance,
                    },
                });
            }
            catch (err) {
                next(err);
            }
        };
        /** Partner: show or hide a single product (subject to the listing allowance). */
        this.setProductVisibility = async (req, res, next) => {
            try {
                const user = req.user;
                const restaurant = await restaurant_model_1.default.findOne({ owner: user._id });
                if (!restaurant)
                    return next(new (require('../utils/appError').default)('Partner outlet not found', 404));
                const isListed = Boolean(req.body?.isListed);
                const allowance = await foundingPartner_service_1.default.setProductVisibility(restaurant._id.toString(), String(req.params.productId), isListed);
                res.status(200).json({ status: 'success', data: { allowance } });
            }
            catch (err) {
                next(err);
            }
        };
        /** Partner: bulk show or hide. */
        this.bulkSetVisibility = async (req, res, next) => {
            try {
                const user = req.user;
                const restaurant = await restaurant_model_1.default.findOne({ owner: user._id });
                if (!restaurant)
                    return next(new (require('../utils/appError').default)('Partner outlet not found', 404));
                const productIds = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
                const isListed = Boolean(req.body?.isListed);
                const allowance = await foundingPartner_service_1.default.setProductsVisibility(restaurant._id.toString(), productIds, isListed);
                res.status(200).json({ status: 'success', data: { allowance } });
            }
            catch (err) {
                next(err);
            }
        };
    }
}
exports.default = new FoundingPartnerController();
