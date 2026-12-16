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
const crypto_1 = __importDefault(require("crypto"));
const homeChefApplication_model_1 = __importDefault(require("../models/homeChefApplication.model"));
const restaurant_model_1 = __importStar(require("../models/restaurant.model"));
const user_model_1 = __importStar(require("../models/user.model"));
const referral_service_1 = __importDefault(require("../services/referral.service"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const STAGES = ['submitted', 'hygiene_check', 'kitchen_verification', 'setup_training', 'approved'];
class HomeChefController {
    constructor() {
        /**
         * Submit a Home Chef application. Works signed in or signed out.
         */
        this.submitApplication = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const body = req.body || {};
            const required = ['fullName', 'kitchenName', 'cuisineType', 'email', 'phone'];
            for (const field of required) {
                if (!body[field] || !String(body[field]).trim()) {
                    throw new appError_1.default(`Please provide ${field}`, 400);
                }
            }
            const reference = `HC-${new Date().toISOString().slice(2, 7).replace('-', '')}-${crypto_1.default.randomBytes(3).toString('hex').toUpperCase()}`;
            const application = await homeChefApplication_model_1.default.create({
                applicant: req.user?._id,
                reference,
                fullName: body.fullName,
                kitchenName: body.kitchenName,
                cuisineType: body.cuisineType,
                cookingLocation: body.cookingLocation === 'commercial' ? 'commercial' : 'home',
                email: String(body.email).toLowerCase().trim(),
                phone: String(body.phone).trim(),
                address: {
                    line1: body.address?.line1 || body.address || '',
                    city: body.address?.city || body.city || '',
                    state: body.address?.state || body.state || '',
                    postcode: body.address?.postcode || body.postcode || '',
                    country: body.address?.country || body.country || 'United Kingdom',
                },
                hygieneCertUrl: body.hygieneCertUrl || body.documents?.hygieneCertUrl,
                allergenCertUrl: body.allergenCertUrl || body.documents?.allergenCertUrl,
                registrationConfirmUrl: body.registrationConfirmUrl || body.documents?.registrationConfirmUrl,
                inspectionReportUrl: body.inspectionReportUrl || body.documents?.inspectionReportUrl,
                insuranceCertUrl: body.insuranceCertUrl || body.documents?.insuranceCertUrl,
                insuranceExpiryDate: body.insuranceExpiryDate ? new Date(body.insuranceExpiryDate) : undefined,
                drivingLicenceNumber: body.drivingLicenceNumber,
                idDocumentUrl: body.idDocumentUrl || body.documents?.idDocumentUrl,
                deliveryOptions: {
                    selfDelivery: Boolean(body.deliveryOptions?.selfDelivery),
                    gateCollection: Boolean(body.deliveryOptions?.gateCollection),
                    designatedCollection: body.deliveryOptions?.designatedCollection !== false,
                    collectionPointLabel: body.deliveryOptions?.collectionPointLabel || '',
                    collectionPointAddress: body.deliveryOptions?.collectionPointAddress || '',
                    collectionPointInstructions: body.deliveryOptions?.collectionPointInstructions || '',
                    collectionPointCoordinates: body.deliveryOptions?.collectionPointCoordinates,
                },
                selfDeliveryRadiusKm: body.selfDeliveryRadiusKm,
                selfDeliveryMinOrderAmount: body.selfDeliveryMinOrderAmount,
                maxOrdersPerHour: body.maxOrdersPerHour,
                availability: body.availability,
                status: 'submitted',
                timeline: [{ stage: 'submitted', at: new Date(), note: 'Application received. Our team will review and contact you within 24 hours.' }],
            });
            // If the applicant has a Home Chef referral, keep the referral account type accurate.
            if (req.user?._id) {
                try {
                    const Referral = require('../models/referral.model').default;
                    await Referral.updateOne({ registrant: req.user._id }, { $set: { accountType: 'home_chef' } });
                }
                catch {
                    // non-blocking
                }
            }
            res.status(201).json({
                status: 'success',
                message: 'Application received! Our team will review your details and contact you within 24 hours.',
                data: { application: this.publicView(application) },
            });
        });
        this.trackApplication = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const reference = String(req.params.reference || req.query.reference || '').trim().toUpperCase();
            const email = String(req.query.email || req.body?.email || '').trim().toLowerCase();
            if (!reference)
                throw new appError_1.default('Application reference is required', 400);
            const application = await homeChefApplication_model_1.default.findOne({ reference });
            if (!application)
                throw new appError_1.default('Application not found. Please check the reference number.', 404);
            if (email && application.email !== email) {
                throw new appError_1.default('Application not found for this email address.', 404);
            }
            res.status(200).json({ status: 'success', data: { application: this.publicView(application) } });
        });
        this.getMyApplication = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const application = await homeChefApplication_model_1.default.findOne({ applicant: req.user._id }).sort({ createdAt: -1 });
            res.status(200).json({ status: 'success', data: { application: application ? this.publicView(application) : null } });
        });
        // ------------------------- Vendor / Home chef settings -------------------------
        this.updateOutletSettings = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const restaurant = await restaurant_model_1.default.findById(req.params.restaurantId);
            if (!restaurant)
                throw new appError_1.default('Outlet not found', 404);
            if (String(restaurant.owner) !== String(req.user._id) && req.user.role !== 'admin' && req.user.role !== 'staff') {
                throw new appError_1.default('You are not allowed to change these settings', 403);
            }
            const body = req.body || {};
            const profile = restaurant.homeChefProfile || {};
            profile.deliveryOptions = profile.deliveryOptions || {};
            const opts = body.deliveryOptions || {};
            if (body.availability !== undefined) {
                profile.availability = { isAvailable: Boolean(body.availability?.isAvailable ?? body.availability), note: body.availability?.note || '' };
            }
            if (opts.selfDelivery) {
                profile.deliveryOptions.selfDelivery = {
                    ...(profile.deliveryOptions.selfDelivery || {}),
                    enabled: opts.selfDelivery.enabled !== undefined ? Boolean(opts.selfDelivery.enabled) : profile.deliveryOptions.selfDelivery?.enabled,
                    insuranceExpiryDate: opts.selfDelivery.insuranceExpiryDate ? new Date(opts.selfDelivery.insuranceExpiryDate) : profile.deliveryOptions.selfDelivery?.insuranceExpiryDate,
                    drivingLicenceNumber: opts.selfDelivery.drivingLicenceNumber ?? profile.deliveryOptions.selfDelivery?.drivingLicenceNumber,
                    minOrderAmount: opts.selfDelivery.minOrderAmount !== undefined ? Number(opts.selfDelivery.minOrderAmount) : profile.deliveryOptions.selfDelivery?.minOrderAmount,
                    radiusKm: opts.selfDelivery.radiusKm !== undefined ? Number(opts.selfDelivery.radiusKm) : profile.deliveryOptions.selfDelivery?.radiusKm,
                    maxOrdersPerHour: opts.selfDelivery.maxOrdersPerHour !== undefined ? Number(opts.selfDelivery.maxOrdersPerHour) : profile.deliveryOptions.selfDelivery?.maxOrdersPerHour,
                };
            }
            if (opts.gateCollection) {
                profile.deliveryOptions.gateCollection = {
                    enabled: opts.gateCollection.enabled !== undefined ? Boolean(opts.gateCollection.enabled) : profile.deliveryOptions.gateCollection?.enabled,
                };
            }
            if (opts.designatedCollection) {
                profile.deliveryOptions.designatedCollection = {
                    ...(profile.deliveryOptions.designatedCollection || {}),
                    enabled: opts.designatedCollection.enabled !== undefined ? Boolean(opts.designatedCollection.enabled) : profile.deliveryOptions.designatedCollection?.enabled,
                    pointLabel: opts.designatedCollection.pointLabel ?? profile.deliveryOptions.designatedCollection?.pointLabel,
                    address: opts.designatedCollection.address ?? profile.deliveryOptions.designatedCollection?.address,
                    instructions: opts.designatedCollection.instructions ?? profile.deliveryOptions.designatedCollection?.instructions,
                    coordinates: opts.designatedCollection.coordinates ?? profile.deliveryOptions.designatedCollection?.coordinates,
                    maxWalkMinutes: opts.designatedCollection.maxWalkMinutes !== undefined ? Math.min(5, Number(opts.designatedCollection.maxWalkMinutes)) : profile.deliveryOptions.designatedCollection?.maxWalkMinutes || 5,
                };
            }
            restaurant.homeChefProfile = profile;
            await restaurant.save();
            res.status(200).json({ status: 'success', data: { restaurant } });
        });
        // ------------------------- Admin -------------------------
        this.listApplications = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status, search } = req.query;
            const filter = {};
            if (status && status !== 'all')
                filter.status = status;
            if (search) {
                const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
                filter.$or = [{ fullName: rx }, { kitchenName: rx }, { email: rx }, { reference: rx }, { phone: rx }];
            }
            const applications = await homeChefApplication_model_1.default.find(filter).sort({ createdAt: -1 }).lean();
            const counts = await homeChefApplication_model_1.default.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
            res.status(200).json({ status: 'success', data: { applications, counts } });
        });
        this.getApplication = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const application = await homeChefApplication_model_1.default.findById(req.params.id).populate('applicant', 'name email phoneNumber');
            if (!application)
                throw new appError_1.default('Application not found', 404);
            res.status(200).json({ status: 'success', data: { application } });
        });
        this.updateApplicationStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status, note, rejectionReason } = req.body || {};
            if (!STAGES.includes(status) && status !== 'rejected') {
                throw new appError_1.default('Invalid application status', 400);
            }
            const application = await homeChefApplication_model_1.default.findById(req.params.id);
            if (!application)
                throw new appError_1.default('Application not found', 404);
            application.status = status;
            if (status === 'rejected')
                application.rejectionReason = rejectionReason || note || 'Application rejected';
            if (rejectionReason !== undefined)
                application.rejectionReason = rejectionReason;
            application.reviewedBy = req.user?._id;
            application.reviewedByName = req.user?.name || req.user?.email || 'Admin';
            application.reviewedAt = new Date();
            application.timeline.push({
                stage: status,
                at: new Date(),
                note: note || `Status updated to ${status.replace(/_/g, ' ')}`,
                byName: req.user?.name || 'Admin',
            });
            if (status === 'approved' && application.applicant) {
                await referral_service_1.default.qualifyReferral(application.applicant, 'activation', { reason: 'Home Chef application approved' });
            }
            await application.save();
            res.status(200).json({
                status: 'success',
                message: 'Application status updated',
                data: { application },
            });
        });
        /**
         * Approve a Home Chef application and optionally create the Signature Chef outlet.
         */
        this.approveAndCreateOutlet = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const application = await homeChefApplication_model_1.default.findById(req.params.id);
            if (!application)
                throw new appError_1.default('Application not found', 404);
            let restaurant = application.restaurant ? await restaurant_model_1.default.findById(application.restaurant) : null;
            const { createOutlet } = req.body || {};
            if (createOutlet && !restaurant) {
                // Find or create the vendor owner account
                let ownerId = application.applicant;
                if (!ownerId) {
                    let owner = await user_model_1.default.findOne({ email: application.email });
                    if (!owner) {
                        owner = await user_model_1.default.create({
                            name: application.fullName,
                            email: application.email,
                            phoneNumber: application.phone,
                            password: crypto_1.default.randomBytes(12).toString('hex'),
                            role: user_model_1.UserRole.VENDOR,
                            status: user_model_1.UserStatus.PENDING,
                            isVerified: true,
                            country: application.address?.country || 'United Kingdom',
                        });
                    }
                    ownerId = owner._id;
                }
                await user_model_1.default.findByIdAndUpdate(ownerId, { role: 'vendor' }).catch(() => undefined);
                const coords = application.deliveryOptions?.collectionPointCoordinates;
                restaurant = await restaurant_model_1.default.create({
                    owner: ownerId,
                    name: application.kitchenName,
                    description: `Freshly prepared home-cooked ${application.cuisineType} meals from a verified GoEatOne Home Chef.`,
                    address: {
                        street: application.address?.line1 || application.address?.city || 'Home kitchen',
                        city: application.address?.city || 'London',
                        state: application.address?.state || '',
                        zipCode: application.address?.postcode || '',
                        country: application.address?.country || 'United Kingdom',
                        countryCode: (application.address?.country || '').toLowerCase().includes('united') ? 'GB' : 'NG',
                    },
                    location: { type: 'Point', coordinates: coords && coords.length >= 2 ? coords : [0, 0] },
                    deliveryFee: 0,
                    minOrderAmount: 0,
                    estimatedDeliveryTime: 40,
                    outletType: 'Signature Chef',
                    isSignatureChef: true,
                    isHomeChef: true,
                    isVerified: true,
                    status: restaurant_model_1.RestaurantStatus.ACTIVE,
                    country: application.address?.country || 'United Kingdom',
                    countryCode: (application.address?.country || '').toLowerCase().includes('united') ? 'GB' : 'NG',
                    baseCurrency: (application.address?.country || '').toLowerCase().includes('united') ? 'GBP' : 'NGN',
                    homeChefProfile: {
                        application: application._id,
                        ownerName: application.fullName,
                        cuisineType: application.cuisineType,
                        cookingLocation: application.cookingLocation,
                        verifiedAt: new Date(),
                        deliveryOptions: {
                            selfDelivery: {
                                enabled: Boolean(application.deliveryOptions?.selfDelivery),
                                insuranceExpiryDate: application.insuranceExpiryDate,
                                drivingLicenceNumber: application.drivingLicenceNumber,
                                minOrderAmount: application.selfDeliveryMinOrderAmount || 0,
                                radiusKm: application.selfDeliveryRadiusKm || 5,
                                maxOrdersPerHour: application.maxOrdersPerHour || 0,
                                autoSuspended: false,
                            },
                            gateCollection: { enabled: Boolean(application.deliveryOptions?.gateCollection) },
                            designatedCollection: {
                                enabled: application.deliveryOptions?.designatedCollection !== false,
                                pointLabel: application.deliveryOptions?.collectionPointLabel || 'Designated collection point',
                                address: application.deliveryOptions?.collectionPointAddress || '',
                                instructions: application.deliveryOptions?.collectionPointInstructions || '',
                                coordinates: application.deliveryOptions?.collectionPointCoordinates,
                                maxWalkMinutes: 5,
                            },
                        },
                        availability: { isAvailable: true },
                    },
                });
            }
            else if (restaurant) {
                restaurant.isHomeChef = true;
                restaurant.isSignatureChef = true;
                restaurant.outletType = 'Signature Chef';
                restaurant.homeChefProfile = {
                    ...(restaurant.homeChefProfile || {}),
                    application: application._id,
                    ownerName: application.fullName,
                    cuisineType: application.cuisineType,
                    cookingLocation: application.cookingLocation,
                    verifiedAt: new Date(),
                };
                restaurant.status = restaurant_model_1.RestaurantStatus.ACTIVE;
                await restaurant.save();
            }
            application.status = 'approved';
            application.reviewedBy = req.user?._id;
            application.reviewedByName = req.user?.name || req.user?.email || 'Admin';
            application.reviewedAt = new Date();
            if (restaurant)
                application.restaurant = restaurant._id;
            application.timeline.push({
                stage: 'approved',
                at: new Date(),
                note: restaurant ? `Approved and outlet "${restaurant.name}" is ready.` : 'Approved by admin',
                byName: req.user?.name || 'Admin',
            });
            await application.save();
            if (application.applicant) {
                await referral_service_1.default.qualifyReferral(application.applicant, 'activation', { reason: 'Home Chef application approved' });
            }
            res.status(200).json({
                status: 'success',
                message: 'Home Chef approved successfully',
                data: { application, restaurant },
            });
        });
    }
    publicView(app) {
        const obj = typeof app?.toObject === 'function' ? app.toObject() : { ...app };
        return {
            _id: obj._id,
            reference: obj.reference,
            fullName: obj.fullName,
            kitchenName: obj.kitchenName,
            cuisineType: obj.cuisineType,
            cookingLocation: obj.cookingLocation,
            email: obj.email,
            phone: obj.phone,
            address: obj.address,
            status: obj.status,
            timeline: obj.timeline || [],
            stages: STAGES,
            rejectionReason: obj.rejectionReason,
            createdAt: obj.createdAt,
            updatedAt: obj.updatedAt,
        };
    }
}
exports.default = new HomeChefController();
