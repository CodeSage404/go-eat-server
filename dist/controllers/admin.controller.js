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
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const path_1 = __importDefault(require("path"));
const crypto_1 = __importDefault(require("crypto"));
const mongoose_1 = __importDefault(require("mongoose"));
const user_model_1 = __importStar(require("../models/user.model"));
const restaurant_model_1 = __importStar(require("../models/restaurant.model"));
const order_model_1 = __importStar(require("../models/order.model"));
const transaction_model_1 = __importStar(require("../models/transaction.model"));
const wallet_model_1 = __importDefault(require("../models/wallet.model"));
const foodItem_model_1 = __importDefault(require("../models/foodItem.model"));
const auditLog_model_1 = __importDefault(require("../models/auditLog.model"));
const systemLog_model_1 = __importDefault(require("../models/systemLog.model"));
const booking_model_1 = __importDefault(require("../models/booking.model"));
const promo_model_1 = __importDefault(require("../models/promo.model"));
const notification_model_1 = __importDefault(require("../models/notification.model"));
const role_model_1 = __importDefault(require("../models/role.model"));
const review_model_1 = __importDefault(require("../models/review.model"));
const setting_model_1 = __importDefault(require("../models/setting.model"));
const category_model_1 = __importDefault(require("../models/category.model"));
const partnerApplication_model_1 = __importDefault(require("../models/partnerApplication.model"));
const accountDeletionRequest_model_1 = __importStar(require("../models/accountDeletionRequest.model"));
const notification_service_1 = __importDefault(require("../services/notification.service"));
const marketing_service_1 = __importDefault(require("../services/marketing.service"));
const email_util_1 = __importDefault(require("../utils/email.util"));
const sms_util_1 = require("../utils/sms.util");
const logger_1 = __importDefault(require("../utils/logger"));
const referral_service_1 = __importDefault(require("../services/referral.service"));
const cloudinary_1 = require("cloudinary");
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const upload_1 = require("../utils/upload");
const security_util_1 = require("../utils/security.util");
class AdminController {
    constructor() {
        /**
         * Get platform-wide statistics for the super-admin dashboard with dynamic regional isolation
         */
        this.getPlatformStats = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const regionFilter = this.getRegionFilter(req);
            const hasRegion = Object.keys(regionFilter).length > 0;
            let restaurantIdsForRegion = null;
            if (hasRegion) {
                const regionRestaurants = await restaurant_model_1.default.find(regionFilter).select('_id');
                restaurantIdsForRegion = regionRestaurants.map((r) => r._id);
            }
            const orderMatch = {};
            if (restaurantIdsForRegion !== null) {
                orderMatch.restaurant = { $in: restaurantIdsForRegion };
            }
            // User count breakdown
            const userStats = await user_model_1.default.aggregate([
                ...(hasRegion ? [{ $match: regionFilter }] : []),
                { $group: { _id: '$role', count: { $sum: 1 } } },
            ]);
            // Users by country breakdown
            const usersByCountry = await user_model_1.default.aggregate([
                ...(hasRegion ? [{ $match: regionFilter }] : []),
                { $group: { _id: '$country', count: { $sum: 1 } } },
            ]);
            // Order status breakdown
            const orderStats = await order_model_1.default.aggregate([
                ...(Object.keys(orderMatch).length > 0 ? [{ $match: orderMatch }] : []),
                { $group: { _id: '$status', count: { $sum: 1 } } },
            ]);
            // Financial summaries (gross sales, commissions, delivery fees)
            const financialStats = await order_model_1.default.aggregate([
                { $match: { status: order_model_1.OrderStatus.DELIVERED, ...orderMatch } },
                {
                    $group: {
                        _id: null,
                        totalSales: { $sum: '$totalAmount' },
                        totalDeliveryFees: { $sum: '$deliveryFee' },
                        totalCommission: { $sum: { $ifNull: ['$commissionAmount', 0] } }, // Actual admin-configured commission earned
                        count: { $sum: 1 },
                    },
                },
            ]);
            const activeVendors = await restaurant_model_1.default.countDocuments({ status: restaurant_model_1.RestaurantStatus.ACTIVE, ...regionFilter });
            const pendingVendors = await restaurant_model_1.default.countDocuments({ status: restaurant_model_1.RestaurantStatus.PENDING, ...regionFilter });
            const currency = this.getRegionCurrency(req);
            res.status(200).json({
                status: 'success',
                data: {
                    currency,
                    users: userStats,
                    usersByCountry,
                    orders: orderStats,
                    financials: financialStats[0] || {
                        totalSales: 0,
                        totalDeliveryFees: 0,
                        totalCommission: 0,
                        count: 0,
                    },
                    restaurants: {
                        active: activeVendors,
                        pending: pendingVendors,
                    },
                },
            });
        });
        /**
         * Get all users (Customers, Vendors, Riders) with pagination & filters
         */
        this.getAllUsers = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { role, status } = req.query;
            const filter = {};
            if (role && role !== 'all') {
                filter.$or = [{ role }, { customRole: role.toLowerCase() }];
            }
            if (status && status !== 'all')
                filter.status = status;
            // Soft-deleted (account deletion processed) users are hidden from the standard user list
            filter.isDeleted = { $ne: true };
            const regionFilter = this.getRegionFilter(req);
            Object.assign(filter, regionFilter);
            const users = await user_model_1.default.find(filter).select('-password').sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: users.length,
                data: { users },
            });
        });
        /**
         * Update any user's status (Suspend/Activate)
         */
        this.updateUserStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { status } = req.body;
            if (!Object.values(user_model_1.UserStatus).includes(status)) {
                throw new appError_1.default('Invalid status value', 400);
            }
            const user = await user_model_1.default.findByIdAndUpdate(id, { status }, { returnDocument: 'after', runValidators: true }).select('-password');
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            if (status === user_model_1.UserStatus.ACTIVE) {
                referral_service_1.default.qualifyReferral(user._id, 'activation', { reason: 'Account activated' }).catch(() => undefined);
            }
            res.status(200).json({
                status: 'success',
                message: `User status successfully updated to ${status}`,
                data: { user }
            });
        });
        /**
         * Get all restaurants (including inactive, pending approval ones) filtered by regional scope
         */
        this.getAllRestaurants = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status } = req.query;
            const filter = {};
            if (status)
                filter.status = status;
            const regionFilter = this.getRegionFilter(req);
            Object.assign(filter, regionFilter);
            const restaurants = await restaurant_model_1.default.find(filter).populate('owner', 'name email phoneNumber');
            res.status(200).json({
                status: 'success',
                results: restaurants.length,
                data: { restaurants }
            });
        });
        /**
         * Get all orders with optional status filtering and regional scoping
         */
        this.getAllOrders = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status } = req.query;
            const filter = {};
            if (status)
                filter.status = status;
            const regionFilter = this.getRegionFilter(req);
            if (Object.keys(regionFilter).length > 0) {
                const regionRestaurants = await restaurant_model_1.default.find(regionFilter).select('_id');
                const restIds = regionRestaurants.map(r => r._id);
                filter.restaurant = { $in: restIds };
            }
            const orders = await order_model_1.default.find(filter)
                .populate('customer', 'name email phoneNumber country')
                .populate('restaurant', 'name country countryCode isNigeria isUk isItaly')
                .populate('rider', 'name phoneNumber country')
                .sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: orders.length,
                data: { orders }
            });
        });
        /**
         * Approve or Suspend a restaurant (Critical for Marketplace Quality Control)
         */
        this.updateRestaurantStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { status } = req.body;
            if (!Object.values(restaurant_model_1.RestaurantStatus).includes(status)) {
                throw new appError_1.default('Invalid status value', 400);
            }
            const restaurant = await restaurant_model_1.default.findByIdAndUpdate(id, { status }, { returnDocument: 'after', runValidators: true });
            if (!restaurant) {
                throw new appError_1.default('Restaurant not found', 404);
            }
            if (status === restaurant_model_1.RestaurantStatus.ACTIVE && restaurant.owner) {
                referral_service_1.default.qualifyReferral(restaurant.owner, 'activation', { reason: 'Outlet activated' }).catch(() => undefined);
            }
            res.status(200).json({
                status: 'success',
                message: `Restaurant status successfully updated to ${status}`,
                data: { restaurant }
            });
        });
        /**
         * Admin Login using environment credentials
         */
        this.adminLogin = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { email, password } = req.body;
            if (!email || !password) {
                throw new appError_1.default('Please provide email and password', 400);
            }
            const adminEmail = (process.env.ADMIN_EMAIL || 'admin@goeat.com').toLowerCase();
            const adminPass = process.env.ADMIN_PASS;
            let user;
            if (email.toLowerCase() === adminEmail) {
                if (!adminPass) {
                    throw new appError_1.default('Admin credentials not properly configured on server. Set ADMIN_PASS in environment.', 500);
                }
                if (password !== adminPass) {
                    throw new appError_1.default('Incorrect email or password', 401);
                }
                user = await user_model_1.default.findOne({ email: adminEmail }).select('+password');
                if (!user) {
                    user = await user_model_1.default.create({
                        name: 'Platform Admin',
                        email: adminEmail,
                        password: adminPass,
                        role: user_model_1.UserRole.ADMIN,
                        customRole: 'super-admin',
                        status: user_model_1.UserStatus.ACTIVE,
                        isVerified: true,
                    });
                }
                else {
                    const isPasswordMatch = await user.comparePassword(adminPass);
                    if (!isPasswordMatch) {
                        user.password = adminPass;
                        await user.save();
                    }
                }
            }
            else {
                user = await user_model_1.default.findOne({ email: email.toLowerCase() }).select('+password');
                const isAuthorizedAdminRole = user && (user.role === user_model_1.UserRole.ADMIN || user.role === user_model_1.UserRole.STAFF || !!user.customRole);
                if (!user || !isAuthorizedAdminRole) {
                    throw new appError_1.default('Incorrect email or password', 401);
                }
                // Check account lockout
                if (user.lockUntil && user.lockUntil > new Date()) {
                    const remainingMinutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / (60 * 1000));
                    throw new appError_1.default(`Account is temporarily locked due to multiple failed login attempts. Please try again in ${remainingMinutes} minute(s).`, 429);
                }
                const isPasswordMatch = await user.comparePassword(password);
                if (!isPasswordMatch) {
                    user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
                    if (user.failedLoginAttempts >= 5) {
                        user.lockUntil = new Date(Date.now() + 15 * 60 * 1000);
                        user.failedLoginAttempts = 0;
                        await user.save({ validateBeforeSave: false });
                        throw new appError_1.default('Account has been temporarily locked due to multiple failed login attempts. Please try again in 15 minutes.', 429);
                    }
                    await user.save({ validateBeforeSave: false });
                    throw new appError_1.default('Incorrect email or password', 401);
                }
                if (user.failedLoginAttempts || user.lockUntil) {
                    user.failedLoginAttempts = 0;
                    user.lockUntil = null;
                    await user.save({ validateBeforeSave: false });
                }
                if (user.status !== user_model_1.UserStatus.ACTIVE) {
                    throw new appError_1.default('Your account has been suspended. Please contact support.', 403);
                }
            }
            // Sign JWT token - default to 24h for security instead of 365d
            const token = jsonwebtoken_1.default.sign({ id: user._id }, process.env.JWT_SECRET, {
                expiresIn: process.env.ADMIN_JWT_EXPIRES_IN || '24h',
            });
            user.password = undefined;
            // Resolve permissions for the login response
            let permissions = [];
            if (user.role === user_model_1.UserRole.ADMIN && (!user.customRole || user.customRole === 'super-admin')) {
                permissions = [
                    'users.create', 'users.read', 'users.update', 'users.suspend', 'users.delete',
                    'restaurants.approve', 'restaurants.suspend', 'restaurants.crud', 'restaurants.onboard',
                    'orders.read', 'orders.dispatch', 'orders.accept',
                    'payouts.manage', 'analytics.view', 'promo.manage', 'notifications.broadcast'
                ];
            }
            else if (user.customRole) {
                const rolePerm = await role_model_1.default.findOne({ roleName: user.customRole.toLowerCase() });
                permissions = rolePerm ? rolePerm.permissions : [];
            }
            res.status(200).json({
                status: 'success',
                token,
                data: {
                    user: {
                        _id: user._id,
                        name: user.name,
                        email: user.email,
                        role: user.role,
                        customRole: user.customRole || 'super-admin',
                        status: user.status,
                        isVerified: user.isVerified,
                        permissions
                    },
                },
            });
        });
        /**
         * Reset Admin Password (updates memory, file, and DB user)
         */
        this.adminResetPassword = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { currentPassword, newPassword } = req.body;
            if (!currentPassword || !newPassword) {
                throw new appError_1.default('Please provide current password and new password', 400);
            }
            if (newPassword.length < 8) {
                throw new appError_1.default('New password must be at least 8 characters long', 400);
            }
            const userId = req.user?._id;
            if (!userId) {
                throw new appError_1.default('Authentication required', 401);
            }
            const user = await user_model_1.default.findById(userId).select('+password');
            if (!user) {
                throw new appError_1.default('Admin user not found', 404);
            }
            // Verify current password against stored hash or env password if initial
            let isMatch = await user.comparePassword(currentPassword);
            if (!isMatch && process.env.ADMIN_PASS && currentPassword === process.env.ADMIN_PASS) {
                isMatch = true;
            }
            if (!isMatch) {
                throw new appError_1.default('Current password is incorrect', 401);
            }
            // Update database user password (mongoose pre-save hook will hash it)
            user.password = newPassword;
            await user.save();
            // If this is the primary env admin user, update in-memory cache
            const adminEmail = (process.env.ADMIN_EMAIL || 'admin@goeat.com').toLowerCase();
            if (user.email.toLowerCase() === adminEmail) {
                process.env.ADMIN_PASS = newPassword;
            }
            res.status(200).json({
                status: 'success',
                message: 'Admin password updated successfully',
            });
        });
        /**
         * Triggers an on-demand bi-weekly promotional marketing campaign scan
         */
        this.triggerPromotionalCampaign = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const result = await marketing_service_1.default.runBiWeeklyPromotionalCampaign();
            res.status(200).json({
                status: 'success',
                message: 'Bi-weekly promotional marketing campaign executed successfully',
                data: result,
            });
        });
        /**
         * Manually create a vendor user and their restaurant profile
         */
        this.manuallyCreateRestaurant = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const name = req.body.restaurantName || req.body.businessName || req.body['Business Name'] || req.body['businessName'];
            const email = req.body.ownerEmail || req.body.emailAddress || req.body.platformUsername || req.body['Email Address'] || req.body['Platform Username'] || req.body['emailAddress'] || req.body['platformUsername'];
            // Automatically generate a secure cryptographic random password for manually onboarded vendors
            const randomHex = crypto_1.default.randomBytes(6).toString('hex').toUpperCase();
            const password = `GoEat#${randomHex}9!`;
            const oName = req.body.ownerName || req.body['Owner Name'] || req.body['ownerName'] || 'Manual Owner';
            const phone = req.body.outletPhone || req.body.businessPhone || req.body.phoneNumber || req.body.ownerPhone || req.body.phoneContact || req.body['Phone Contact'] || req.body['phoneContact'];
            const description = req.body.description || `Welcome to ${name}`;
            if (!email || !name) {
                throw new appError_1.default('Please provide all required fields (email/username and restaurant/business name)', 400);
            }
            // Check if user already exists
            const existingUser = await user_model_1.default.findOne({
                $or: [
                    { email: email.toLowerCase() },
                    ...(phone ? [{ phoneNumber: phone }] : [])
                ]
            });
            if (existingUser) {
                if (existingUser.role === user_model_1.UserRole.VENDOR) {
                    const hasRestaurant = await restaurant_model_1.default.findOne({ owner: existingUser._id });
                    if (!hasRestaurant) {
                        // Self-healing: Clean up dangling vendor user with no restaurant
                        await user_model_1.default.findByIdAndDelete(existingUser._id);
                    }
                    else {
                        throw new appError_1.default('A user with this email or phone number already exists', 400);
                    }
                }
                else {
                    throw new appError_1.default('A user with this email or phone number already exists', 400);
                }
            }
            // Create the vendor user
            const user = await user_model_1.default.create({
                name: oName,
                email: email.toLowerCase(),
                phoneNumber: phone || undefined,
                password: password,
                role: user_model_1.UserRole.VENDOR,
                status: user_model_1.UserStatus.ACTIVE,
                isVerified: true,
            });
            // Extract cuisine from different possible types/fields
            const rawCuisine = req.body.cuisine || req.body.restaurantCategory || req.body['Restaurant Category'] || req.body['restaurantCategory'];
            let cuisineArray = [];
            if (Array.isArray(rawCuisine)) {
                cuisineArray = rawCuisine;
            }
            else if (typeof rawCuisine === 'string') {
                try {
                    const parsed = JSON.parse(rawCuisine);
                    if (Array.isArray(parsed)) {
                        cuisineArray = parsed;
                    }
                    else {
                        cuisineArray = rawCuisine.split(',').map((c) => c.trim()).filter(Boolean);
                    }
                }
                catch {
                    cuisineArray = rawCuisine.split(',').map((c) => c.trim()).filter(Boolean);
                }
            }
            // Fallbacks for DB schema required fields not present in Step 1/Step 5 of frontend manual onboarding
            let finalAddress = {
                street: 'Manual Onboarding',
                city: 'Unknown',
                state: 'Unknown',
                zipCode: '000000'
            };
            if (req.body.address) {
                try {
                    finalAddress = typeof req.body.address === 'string' ? JSON.parse(req.body.address) : req.body.address;
                }
                catch (e) { }
            }
            let finalLocation = {
                type: 'Point',
                coordinates: [3.3792, 6.5244]
            };
            if (req.body.location) {
                try {
                    const parsed = typeof req.body.location === 'string' ? JSON.parse(req.body.location) : req.body.location;
                    if (parsed?.coordinates && Array.isArray(parsed.coordinates)) {
                        finalLocation = parsed;
                    }
                }
                catch (e) { }
            }
            else if (req.body.lng && req.body.lat) {
                finalLocation = {
                    type: 'Point',
                    coordinates: [Number(req.body.lng) || 3.3792, Number(req.body.lat) || 6.5244]
                };
            }
            let finalOpeningHours = {
                open: '08:00',
                close: '22:00'
            };
            if (req.body.openingHours) {
                try {
                    finalOpeningHours = typeof req.body.openingHours === 'string' ? JSON.parse(req.body.openingHours) : req.body.openingHours;
                }
                catch (e) { }
            }
            let images = {
                logo: 'default-logo.png',
                cover: 'default-cover.png'
            };
            if (req.files) {
                const files = req.files;
                if (files['logo'] && files['logo'][0]) {
                    images.logo = files['logo'][0].path.startsWith('http') ? files['logo'][0].path : `/uploads/${files['logo'][0].filename}`;
                }
                if (files['cover'] && files['cover'][0]) {
                    images.cover = files['cover'][0].path.startsWith('http') ? files['cover'][0].path : `/uploads/${files['cover'][0].filename}`;
                }
            }
            try {
                const restaurant = await restaurant_model_1.default.create({
                    owner: user._id,
                    name: name,
                    description: description,
                    address: finalAddress,
                    location: finalLocation,
                    cuisine: cuisineArray,
                    openingHours: finalOpeningHours,
                    outletType: req.body.outletType || 'Restaurant',
                    baseCurrency: req.body.baseCurrency || 'NGN',
                    status: restaurant_model_1.RestaurantStatus.ACTIVE, // Auto-approved
                    images: images,
                    businessPhone: phone,
                    phone: phone,
                    phoneNumber: phone,
                    phoneContact: phone,
                });
                user.restaurantId = restaurant._id;
                await user.save({ validateBeforeSave: false });
                // Link and approve any matching PartnerApplication
                try {
                    const appId = req.body.applicationId;
                    const appFilter = appId
                        ? { _id: appId }
                        : { email: email.toLowerCase(), status: { $in: ['pending', 'under_review'] } };
                    await partnerApplication_model_1.default.findOneAndUpdate(appFilter, {
                        status: 'approved',
                        onboardedRestaurant: restaurant._id,
                        reviewedBy: req.user?._id,
                        reviewedAt: new Date(),
                    }, { runValidators: false });
                }
                catch (appErr) {
                    logger_1.default.warn('Failed to update matching PartnerApplication status:', appErr);
                }
                // Send Founding Partner Onboarding email to the vendor owner with verified business details
                try {
                    await email_util_1.default.sendFoundingPartnerOnboarded(email.toLowerCase(), {
                        partnerName: oName,
                        ownerName: oName,
                        businessName: name,
                        restaurantName: name,
                        businessType: req.body.outletType || 'Restaurant',
                        outletType: req.body.outletType || 'Restaurant',
                        businessAddress: typeof finalLocation === 'string' ? finalLocation : (req.body.address || ''),
                        address: typeof finalLocation === 'string' ? finalLocation : (req.body.address || ''),
                        phone: phone,
                        phoneNumber: phone,
                        email: email.toLowerCase(),
                        isFoundingPartner: true,
                        loginUrl: `${process.env.CLIENT_URL || process.env.WEB_APP_URL || 'https://goeatone.com'}/partners/claim-profile?email=${encodeURIComponent(email.toLowerCase())}`,
                    });
                }
                catch (mailErr) {
                    console.error('Failed to send partner onboarding founding partner email:', mailErr);
                }
                res.status(201).json({
                    status: 'success',
                    message: 'Vendor and restaurant successfully created',
                    data: {
                        user,
                        restaurant
                    }
                });
            }
            catch (err) {
                // Clean up newly created user on failure
                await user_model_1.default.findByIdAndDelete(user._id);
                throw err;
            }
        });
        /**
         * Get profile details of a single restaurant by ID
         */
        this.getRestaurantById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const restaurant = await restaurant_model_1.default.findById(id).populate('owner', 'name email phoneNumber');
            if (!restaurant) {
                throw new appError_1.default('Restaurant not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { restaurant }
            });
        });
        /**
         * Update profile details of a single restaurant / partner by ID (Admin)
         */
        this.updateRestaurantDetails = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const restaurant = await restaurant_model_1.default.findById(id);
            if (!restaurant) {
                throw new appError_1.default('Restaurant not found', 404);
            }
            const { name, description, cuisine, businessPhone, phone, phoneNumber, phoneContact, businessEmail, deliveryFee, minOrderAmount, estimatedDeliveryTime, outletType, address, ownerName, ownerEmail, ownerPhoneNumber, } = req.body;
            if (name !== undefined && String(name).trim()) {
                restaurant.name = String(name).trim();
            }
            if (description !== undefined) {
                restaurant.description = String(description).trim();
            }
            if (cuisine !== undefined) {
                let cuisineValue = cuisine;
                if (typeof cuisine === 'string') {
                    try {
                        const parsed = JSON.parse(cuisine);
                        cuisineValue = Array.isArray(parsed) ? parsed : cuisine.split(',');
                    }
                    catch {
                        cuisineValue = cuisine.split(',');
                    }
                }
                restaurant.cuisine = Array.isArray(cuisineValue)
                    ? cuisineValue.map((c) => String(c).trim()).filter(Boolean)
                    : String(cuisineValue)
                        .split(',')
                        .map((c) => c.trim())
                        .filter(Boolean);
            }
            if (businessPhone !== undefined)
                restaurant.businessPhone = String(businessPhone).trim();
            if (phone !== undefined)
                restaurant.phone = String(phone).trim();
            if (phoneNumber !== undefined)
                restaurant.phoneNumber = String(phoneNumber).trim();
            if (phoneContact !== undefined)
                restaurant.phoneContact = String(phoneContact).trim();
            if (businessEmail !== undefined)
                restaurant.businessEmail = String(businessEmail).trim();
            if (deliveryFee !== undefined && !Number.isNaN(Number(deliveryFee))) {
                restaurant.deliveryFee = Math.max(0, Number(deliveryFee));
            }
            if (minOrderAmount !== undefined && !Number.isNaN(Number(minOrderAmount))) {
                restaurant.minOrderAmount = Math.max(0, Number(minOrderAmount));
            }
            if (estimatedDeliveryTime !== undefined && !Number.isNaN(Number(estimatedDeliveryTime))) {
                restaurant.estimatedDeliveryTime = Math.max(1, Number(estimatedDeliveryTime));
            }
            if (outletType !== undefined && String(outletType).trim()) {
                restaurant.outletType = String(outletType).trim();
            }
            let addressPayload = address;
            if (typeof address === 'string') {
                try {
                    addressPayload = JSON.parse(address);
                }
                catch {
                    addressPayload = null;
                }
            }
            if (addressPayload && typeof addressPayload === 'object') {
                restaurant.address = {
                    ...restaurant.address,
                    ...(addressPayload.street !== undefined ? { street: String(addressPayload.street).trim() } : {}),
                    ...(addressPayload.city !== undefined ? { city: String(addressPayload.city).trim() } : {}),
                    ...(addressPayload.state !== undefined ? { state: String(addressPayload.state).trim() } : {}),
                    ...(addressPayload.zipCode !== undefined ? { zipCode: String(addressPayload.zipCode).trim() } : {}),
                };
            }
            // Admin-managed partner branding (business logo, cover image)
            if (req.files) {
                const files = req.files;
                const toPath = (file) => file.path && file.path.startsWith('http') ? file.path : `/uploads/${file.filename}`;
                const currentImages = restaurant.images || {};
                if (files['logo'] && files['logo'][0]) {
                    restaurant.images = { ...currentImages, logo: toPath(files['logo'][0]) };
                }
                if (files['cover'] && files['cover'][0]) {
                    restaurant.images = { ...(restaurant.images || currentImages), cover: toPath(files['cover'][0]) };
                }
            }
            await restaurant.save();
            // Update linked owner user details if provided (including profile photo)
            if (restaurant.owner) {
                const ownerFiles = (req.files || {});
                const hasOwnerPhoto = Boolean(ownerFiles['ownerImage'] && ownerFiles['ownerImage'][0]);
                if (ownerName !== undefined || ownerEmail !== undefined || ownerPhoneNumber !== undefined || hasOwnerPhoto) {
                    const ownerUser = await user_model_1.default.findById(restaurant.owner);
                    if (ownerUser) {
                        if (ownerName !== undefined && String(ownerName).trim()) {
                            ownerUser.name = String(ownerName).trim();
                        }
                        if (ownerEmail !== undefined && String(ownerEmail).trim()) {
                            ownerUser.email = String(ownerEmail).trim().toLowerCase();
                        }
                        if (ownerPhoneNumber !== undefined) {
                            ownerUser.phoneNumber = String(ownerPhoneNumber).trim();
                        }
                        if (hasOwnerPhoto) {
                            const file = ownerFiles['ownerImage'][0];
                            ownerUser.profileImage = file.path && file.path.startsWith('http')
                                ? file.path
                                : `/uploads/${file.filename}`;
                        }
                        await ownerUser.save({ validateBeforeSave: false });
                    }
                }
            }
            const updated = await restaurant_model_1.default.findById(id).populate('owner', 'name email phoneNumber');
            res.status(200).json({
                status: 'success',
                message: 'Partner details updated successfully',
                data: { restaurant: updated },
            });
        });
        /**
         * Get historical and pending orders for a specific restaurant
         */
        this.getRestaurantOrders = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const orders = await order_model_1.default.find({ restaurant: id })
                .populate('customer', 'name email phoneNumber')
                .populate('rider', 'name phoneNumber')
                .sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: orders.length,
                data: { orders }
            });
        });
        /**
         * Get all menu items across all restaurants with regional filtering
         */
        this.getAllMenuItems = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const filter = {};
            const regionFilter = this.getRegionFilter(req);
            // Optional drill-down: every item filed under one category.
            const { category } = req.query;
            if (category && mongoose_1.default.Types.ObjectId.isValid(category)) {
                filter.category = new mongoose_1.default.Types.ObjectId(category);
            }
            if (Object.keys(regionFilter).length > 0) {
                const regionRestaurants = await restaurant_model_1.default.find(regionFilter).select('_id');
                const restIds = regionRestaurants.map((r) => r._id);
                filter.restaurant = { $in: restIds };
            }
            const items = await foodItem_model_1.default.find(filter)
                .populate('category', 'name')
                .populate('restaurant', 'name country countryCode isNigeria isUk isItaly')
                .sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: items.length,
                data: { items }
            });
        });
        /**
         * Get detail of a specific order
         */
        this.getOrderById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const order = await order_model_1.default.findById(id)
                .populate('customer', 'name email phoneNumber')
                .populate('restaurant', 'name address location phoneContact businessPhone phone phoneNumber')
                .populate('rider', 'name phoneNumber');
            if (!order) {
                throw new appError_1.default('Order not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { order }
            });
        });
        /**
         * Update order status (Admin Override)
         */
        this.updateOrderStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { status } = req.body;
            const order = await order_model_1.default.findByIdAndUpdate(id, { status }, { returnDocument: 'after', runValidators: true })
                .populate('customer', 'name email phoneNumber')
                .populate('restaurant', 'name address location phoneContact businessPhone phone phoneNumber')
                .populate('rider', 'name phoneNumber');
            if (!order) {
                throw new appError_1.default('Order not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'Order status updated successfully',
                data: { order }
            });
        });
        /**
         * Get all platform audit logs with auto-seeding of historical activity if empty
         */
        this.getAuditLogs = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { category } = req.query;
            let filter = {};
            if (category && category !== 'all') {
                filter.category = category;
            }
            let logs = await auditLog_model_1.default.find(filter).sort({ createdAt: -1 }).limit(300);
            // If audit logs are completely empty, synthesize from recent real platform events
            if (logs.length === 0 && (!category || category === 'all')) {
                try {
                    const User = mongoose_1.default.model('User');
                    const LegalDocument = mongoose_1.default.model('LegalDocument');
                    const recentUsers = await User.find().sort({ createdAt: -1 }).limit(15);
                    const seeded = [];
                    for (const u of recentUsers) {
                        const userIdentifier = u.name || u.email || u.phoneNumber || 'User';
                        seeded.push({
                            user: userIdentifier,
                            action: `New user registration: ${userIdentifier} (${u.email || u.phoneNumber || 'N/A'}) [Role: ${(u.role || 'user').toUpperCase()}]`,
                            category: 'auth',
                            ipAddress: '127.0.0.1',
                            status: 'success',
                            createdAt: u.createdAt || new Date(),
                        });
                    }
                    const legalDocs = await LegalDocument.find().sort({ updatedAt: -1 }).limit(8);
                    for (const doc of legalDocs) {
                        seeded.push({
                            user: 'Admin',
                            action: `Published updated legal terms: ${doc.title} (${doc.type}) for jurisdiction ${doc.jurisdiction?.toUpperCase() || 'GLOBAL'} [Version ${doc.version}]`,
                            category: 'legal',
                            ipAddress: '127.0.0.1',
                            status: 'success',
                            createdAt: doc.updatedAt || new Date(),
                        });
                    }
                    if (seeded.length > 0) {
                        await auditLog_model_1.default.insertMany(seeded);
                        logs = await auditLog_model_1.default.find(filter).sort({ createdAt: -1 }).limit(300);
                    }
                }
                catch (err) {
                    console.warn('Auto-seeding initial audit logs warning:', err);
                }
            }
            res.status(200).json({
                status: 'success',
                results: logs.length,
                data: { logs }
            });
        });
        /**
         * Get all platform system logs
         */
        this.getSystemLogs = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const logs = await systemLog_model_1.default.find().sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: logs.length,
                data: { logs }
            });
        });
        /**
         * Refresh admin JWT token
         */
        this.refreshAdminToken = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const token = jsonwebtoken_1.default.sign({ id: req.user._id }, process.env.JWT_SECRET, {
                expiresIn: process.env.JWT_EXPIRES_IN || '365d',
            });
            res.status(200).json({
                status: 'success',
                token,
                data: {
                    user: req.user
                }
            });
        });
        /**
         * Get all bookings with regional filtering
         */
        this.getAllBookings = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const filter = {};
            const regionFilter = this.getRegionFilter(req);
            if (Object.keys(regionFilter).length > 0) {
                const regionRestaurants = await restaurant_model_1.default.find(regionFilter).select('_id');
                const restIds = regionRestaurants.map((r) => r._id);
                filter.restaurant = { $in: restIds };
            }
            const bookings = await booking_model_1.default.find(filter)
                .populate('customer', 'name email phoneNumber')
                .populate('restaurant', 'name country countryCode isNigeria isUk isItaly')
                .sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: bookings.length,
                data: { bookings }
            });
        });
        /**
         * Get single booking by ID
         */
        this.getBookingById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const booking = await booking_model_1.default.findById(req.params.id)
                .populate('customer', 'name email phoneNumber')
                .populate('restaurant', 'name address');
            if (!booking) {
                throw new appError_1.default('Booking not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { booking }
            });
        });
        /**
         * Update booking status
         */
        this.updateBookingStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status } = req.body;
            if (!['confirmed', 'cancelled'].includes(status)) {
                throw new appError_1.default('Invalid booking status', 400);
            }
            const booking = await booking_model_1.default.findByIdAndUpdate(req.params.id, { status }, { returnDocument: 'after', runValidators: true });
            if (!booking) {
                throw new appError_1.default('Booking not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: `Booking has been successfully ${status}`,
                data: { booking }
            });
        });
        /**
         * Get all transactions with regional filtering
         */
        this.getAllTransactions = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const filter = {};
            const regionFilter = this.getRegionFilter(req);
            if (Object.keys(regionFilter).length > 0) {
                const regionUsers = await user_model_1.default.find(regionFilter).select('_id');
                const userIds = regionUsers.map((u) => u._id);
                // Transactions are linked to a wallet, not directly to a user. Filtering on a
                // non-existent `user` field silently returned zero rows for any region-scoped admin.
                const regionWallets = await wallet_model_1.default.find({ user: { $in: userIds } }).select('_id');
                filter.wallet = { $in: regionWallets.map((w) => w._id) };
            }
            const transactions = await transaction_model_1.default.find(filter)
                .populate({
                path: 'wallet',
                populate: {
                    path: 'user',
                    select: 'name email role country countryCode isNigeria isUk isItaly'
                }
            })
                .sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: transactions.length,
                data: { transactions }
            });
        });
        /**
         * Get single transaction details by ID
         */
        this.getTransactionById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const transaction = await transaction_model_1.default.findById(req.params.id)
                .populate({
                path: 'wallet',
                populate: {
                    path: 'user',
                    select: 'name email role phoneNumber profileImage'
                }
            });
            if (!transaction) {
                throw new appError_1.default('Transaction not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { transaction }
            });
        });
        /**
         * Update transaction status (Admin)
         */
        this.updateTransactionStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status } = req.body;
            if (!status) {
                throw new appError_1.default('Please provide a status', 400);
            }
            const existing = await transaction_model_1.default.findById(req.params.id);
            if (!existing) {
                throw new appError_1.default('Transaction not found', 404);
            }
            const previousStatus = existing.status;
            existing.status = status;
            await existing.save();
            // Refund wallet atomically if a PENDING withdrawal is marked FAILED
            if (existing.type === transaction_model_1.TransactionType.WITHDRAWAL &&
                previousStatus !== transaction_model_1.TransactionStatus.FAILED &&
                status === transaction_model_1.TransactionStatus.FAILED &&
                existing.amount > 0) {
                await wallet_model_1.default.findByIdAndUpdate(existing.wallet, {
                    $inc: { balance: existing.amount, availableBalance: existing.amount },
                });
            }
            res.status(200).json({
                status: 'success',
                message: 'Transaction status updated successfully',
                data: { transaction: existing }
            });
        });
        /**
         * Get single menu item by ID
         */
        this.getMenuItemById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const menuItem = await foodItem_model_1.default.findById(req.params.id).populate('restaurant', 'name');
            if (!menuItem) {
                throw new appError_1.default('Menu item not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { menuItem }
            });
        });
        /**
         * Create global menu item (Admin)
         */
        this.createMenuItem = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { name, description, price, category, restaurantId, isAvailable, isVegetarian, isSpicy, calories } = req.body;
            if (!name || !price || !category || !restaurantId) {
                throw new appError_1.default('Please provide name, price, category and restaurantId', 400);
            }
            // Resolve category (find or create if it's a name instead of ObjectId).
            // Prefer a category owned by this outlet, then fall back to a global menu
            // category with the same name. Without the global lookup, onboarding created
            // a second "Starters" scoped to the outlet and the Categories page showed
            // duplicates of everything.
            let categoryId = category;
            if (!mongoose_1.default.Types.ObjectId.isValid(category)) {
                const nameRegex = new RegExp(`^${(0, security_util_1.escapeRegex)(String(category).trim())}$`, 'i');
                let existingCategory = await category_model_1.default.findOne({
                    name: nameRegex,
                    restaurant: restaurantId,
                });
                if (!existingCategory) {
                    existingCategory = await category_model_1.default.findOne({
                        name: nameRegex,
                        isGlobal: true,
                        $or: [{ parentId: { $exists: false } }, { parentId: null }],
                    });
                }
                if (!existingCategory) {
                    existingCategory = await category_model_1.default.create({
                        name: String(category).trim(),
                        restaurant: restaurantId,
                        order: 0,
                        categoryKind: 'MENU',
                    });
                }
                categoryId = existingCategory._id;
            }
            const menuItem = await foodItem_model_1.default.create({
                name,
                description: description || '',
                price: Number(price),
                category: categoryId,
                restaurant: restaurantId,
                isAvailable: isAvailable === 'true' || isAvailable === true,
                isVegetarian: isVegetarian === 'true' || isVegetarian === true,
                isSpicy: isSpicy === 'true' || isSpicy === true,
                calories: calories ? Number(calories) : undefined,
                image: req.file?.path
            });
            res.status(201).json({
                status: 'success',
                message: 'Menu item created successfully',
                data: { menuItem }
            });
        });
        /**
         * Update menu item (Admin)
         */
        this.updateMenuItem = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const existingItem = await foodItem_model_1.default.findById(req.params.id);
            if (!existingItem) {
                throw new appError_1.default('Menu item not found', 404);
            }
            // Accept a category NAME and resolve/create it, so the admin can type a new
            // section instead of being restricted to an existing dropdown.
            if (req.body.category && !mongoose_1.default.Types.ObjectId.isValid(req.body.category)) {
                const restaurantId = req.body.restaurant || existingItem.restaurant;
                const nameRegex = new RegExp(`^${(0, security_util_1.escapeRegex)(String(req.body.category).trim())}$`, 'i');
                let category = await category_model_1.default.findOne({ name: nameRegex, restaurant: restaurantId });
                if (!category) {
                    category = await category_model_1.default.findOne({
                        name: nameRegex,
                        isGlobal: true,
                        $or: [{ parentId: { $exists: false } }, { parentId: null }],
                    });
                }
                if (!category) {
                    category = await category_model_1.default.create({
                        name: String(req.body.category).trim(),
                        restaurant: restaurantId,
                        order: 0,
                        categoryKind: 'MENU',
                    });
                }
                req.body.category = category._id;
            }
            const menuItem = await foodItem_model_1.default.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
            res.status(200).json({
                status: 'success',
                message: 'Menu item updated successfully',
                data: { menuItem }
            });
        });
        /**
         * Delete menu item (Admin)
         */
        this.deleteMenuItem = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const menuItem = await foodItem_model_1.default.findByIdAndDelete(req.params.id);
            if (!menuItem) {
                throw new appError_1.default('Menu item not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'Menu item deleted successfully'
            });
        });
        /**
         * Get all promos/coupons (Admin)
         */
        this.getAllPromos = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const promos = await promo_model_1.default.find().populate('restaurant', 'name').sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: promos.length,
                data: { promos }
            });
        });
        /**
         * Create a promo/coupon code (Admin)
         */
        this.createPromo = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { code, discountPercentage, maxDiscountAmount, minOrderAmount, expiryDate, usageLimit, restaurantId } = req.body;
            if (!code || !discountPercentage || !expiryDate) {
                throw new appError_1.default('Please provide code, discountPercentage, and expiryDate', 400);
            }
            const promo = await promo_model_1.default.create({
                code: code.toUpperCase(),
                discountPercentage: Number(discountPercentage),
                maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : undefined,
                minOrderAmount: minOrderAmount ? Number(minOrderAmount) : 0,
                expiryDate: new Date(expiryDate),
                usageLimit: usageLimit ? Number(usageLimit) : undefined,
                restaurant: restaurantId || undefined
            });
            res.status(201).json({
                status: 'success',
                message: 'Promo/Coupon created successfully',
                data: { promo }
            });
        });
        /**
         * Toggle promo/coupon active status (Admin)
         */
        this.updatePromoStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { isActive } = req.body;
            const promo = await promo_model_1.default.findByIdAndUpdate(req.params.id, { isActive }, { returnDocument: 'after', runValidators: true });
            if (!promo) {
                throw new appError_1.default('Promo not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: `Promo has been successfully ${isActive ? 'activated' : 'deactivated'}`,
                data: { promo }
            });
        });
        /**
         * Delete promo/coupon (Admin)
         */
        this.deletePromo = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const promo = await promo_model_1.default.findByIdAndDelete(req.params.id);
            if (!promo) {
                throw new appError_1.default('Promo not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'Promo permanently deleted successfully'
            });
        });
        /**
         * Get all broadcast notifications history
         */
        this.getAllNotifications = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const notifications = await notification_model_1.default.find().sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: notifications.length,
                data: { notifications }
            });
        });
        /**
         * Broadcast a notification to users of a specific role
         */
        this.broadcastNotification = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { title, body, channels, recipientType, targetRole, userIds } = req.body;
            if (!title || !body || !channels || !Array.isArray(channels) || !recipientType) {
                throw new appError_1.default('Please provide title, body, channels array, and recipientType', 400);
            }
            // Determine target users
            let query = {};
            if (recipientType === 'role' && targetRole && targetRole !== 'all') {
                query.role = targetRole;
            }
            else if (recipientType === 'selected' && Array.isArray(userIds) && userIds.length > 0) {
                query._id = { $in: userIds };
            }
            const targetUsers = await user_model_1.default.find(query);
            if (targetUsers.length === 0) {
                throw new appError_1.default('No target users found matching the criteria', 404);
            }
            // Send notifications concurrently
            const notificationPromises = targetUsers.map(async (user) => {
                const promises = [];
                // 1. Live Push Notifications (FCM / Socket.io)
                if (channels.includes('push')) {
                    promises.push(notification_service_1.default.sendNotification(user._id.toString(), title, body, { type: 'BROADCAST' })
                        .catch(err => logger_1.default.error(`Error sending push to ${user._id}:`, err)));
                }
                // 2. Email Broadcast
                if (channels.includes('email') && user.email) {
                    const emailHtml = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
            <h2 style="color: #0F3725; text-align: center;">${title}</h2>
            <p>Hello ${user.name},</p>
            <p style="line-height: 1.6; color: #374151;">${body}</p>
            <hr style="border: none; border-top: 1px solid #eeeeee; margin: 20px 0;" />
            <p style="font-size: 11px; color: #6b7280; text-align: center;">
              This is a global broadcast announcement from GoEat Admin.
            </p>
          </div>
        `;
                    promises.push(email_util_1.default.sendEmail(user.email, title, emailHtml)
                        .catch(err => logger_1.default.error(`Error sending email to ${user.email}:`, err)));
                }
                // 3. SMS notification via Twilio
                if (channels.includes('sms') && user.phoneNumber) {
                    promises.push((0, sms_util_1.sendSMS)(user.phoneNumber, `${title}: ${body}`)
                        .catch(err => logger_1.default.error(`Error sending SMS to ${user.phoneNumber}:`, err)));
                }
                return Promise.all(promises);
            });
            await Promise.all(notificationPromises);
            // Save notification broadcast log to database
            const notification = await notification_model_1.default.create({
                title,
                body,
                targetRole: recipientType === 'role' ? targetRole : recipientType,
                sentCount: targetUsers.length
            });
            res.status(201).json({
                status: 'success',
                message: `Notification broadcasted successfully via [${channels.join(', ')}] to ${targetUsers.length} users.`,
                data: { notification }
            });
        });
        /**
         * Get all role permission configurations
         */
        this.getRolesPermissions = (0, catchAsync_1.catchAsync)(async (req, res) => {
            let roles = await role_model_1.default.find().sort({ roleName: 1 });
            if (roles.length === 0) {
                // Auto-seed default custom roles
                const defaultRoles = [
                    {
                        roleName: 'onboarder',
                        permissions: ['restaurants.onboard', 'restaurants.crud']
                    },
                    {
                        roleName: 'payouts',
                        permissions: ['payouts.manage', 'analytics.view']
                    },
                    {
                        roleName: 'support',
                        permissions: ['users.read', 'orders.read', 'orders.accept', 'orders.dispatch']
                    },
                    {
                        roleName: 'marketing',
                        permissions: ['promo.manage', 'notifications.broadcast']
                    }
                ];
                await role_model_1.default.insertMany(defaultRoles);
                roles = await role_model_1.default.find().sort({ roleName: 1 });
            }
            res.status(200).json({
                status: 'success',
                results: roles.length,
                data: { roles }
            });
        });
        /**
         * Update role permissions
         */
        this.updateRolePermissions = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { permissions } = req.body;
            if (!Array.isArray(permissions)) {
                throw new appError_1.default('Permissions must be an array of strings', 400);
            }
            const role = await role_model_1.default.findByIdAndUpdate(req.params.id, { permissions }, { returnDocument: 'after', runValidators: true });
            if (!role) {
                throw new appError_1.default('Role config not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'Role permissions updated successfully',
                data: { role }
            });
        });
        /**
         * Create a new role with permissions (Admin)
         */
        this.createRolePermissions = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { roleName, permissions } = req.body;
            if (!roleName) {
                throw new appError_1.default('Please specify roleName', 400);
            }
            const existingRole = await role_model_1.default.findOne({ roleName: roleName.toLowerCase() });
            if (existingRole) {
                throw new appError_1.default('Role already exists. Use the matrix checklist to update it.', 400);
            }
            const role = await role_model_1.default.create({
                roleName: roleName.toLowerCase(),
                permissions: permissions || []
            });
            res.status(201).json({
                status: 'success',
                message: 'New role created successfully',
                data: { role }
            });
        });
        /**
         * Delete a custom role configuration (Admin)
         */
        this.deleteRolePermissions = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const role = await role_model_1.default.findByIdAndDelete(req.params.id);
            if (!role) {
                throw new appError_1.default('Role config not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'Role deleted successfully'
            });
        });
        /**
         * Get single user details by ID (Admin)
         */
        this.getUserById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findById(req.params.id);
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { user }
            });
        });
        /**
         * Create a new user (Admin)
         */
        this.createUser = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { name, email, phoneNumber, role, status, customRole } = req.body;
            if (!name || !email || !role) {
                throw new appError_1.default('Please specify name, email, and role', 400);
            }
            // Check if user with email or phone already exists
            const existing = await user_model_1.default.findOne({
                $or: [
                    { email: email.toLowerCase() },
                    ...(phoneNumber ? [{ phoneNumber }] : [])
                ]
            });
            if (existing) {
                if (existing.email.toLowerCase() === email.toLowerCase()) {
                    throw new appError_1.default(`A user with this email address (${email}) already exists.`, 400);
                }
                if (phoneNumber && existing.phoneNumber === phoneNumber) {
                    throw new appError_1.default(`A user with this phone number (${phoneNumber}) already exists.`, 400);
                }
            }
            const targetCustomRole = customRole ? customRole.toLowerCase() : (role === 'admin' ? 'super-admin' : undefined);
            // Generate or use provided password
            const userPassword = req.body.password && req.body.password.trim() !== ''
                ? req.body.password.trim()
                : `GoEat#${crypto_1.default.randomBytes(6).toString('hex').toUpperCase()}9!`;
            const user = await user_model_1.default.create({
                name,
                email: email.toLowerCase(),
                password: userPassword,
                phoneNumber: phoneNumber || undefined,
                role,
                status: status || user_model_1.UserStatus.ACTIVE,
                customRole: targetCustomRole,
                isVerified: true
            });
            // Send credentials email to the manually created user
            try {
                await email_util_1.default.sendTemplateEmail(email.toLowerCase(), 'CREDENTIALS_ALERT', 'Your GoEatOne Account Access Credentials', {
                    name,
                    role,
                    customRole: targetCustomRole || role,
                    loginUrl: process.env.ADMIN_PORTAL_URL || 'https://admin.goeat.com',
                    email: email.toLowerCase(),
                    password: userPassword
                }, 'secure');
            }
            catch (mailErr) {
                console.error('Failed to send manually created user credentials email:', mailErr);
            }
            res.status(201).json({
                status: 'success',
                message: 'User created successfully',
                data: { user }
            });
        });
        /**
         * Update user details (Admin)
         */
        this.updateUser = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const updateData = { ...req.body };
            // Enforce Super Admin only for status updates (suspending / activating users)
            if (updateData.status && updateData.status !== undefined) {
                const isSuperAdmin = req.user && req.user.role === 'admin' && (!req.user.customRole || req.user.customRole === 'super-admin');
                if (!isSuperAdmin) {
                    throw new appError_1.default('Only Super Admins can suspend or activate users', 403);
                }
            }
            // Enforce Super Admin only for changing user roles or custom roles
            if ((updateData.role && updateData.role !== undefined) || (updateData.customRole && updateData.customRole !== undefined)) {
                const isSuperAdmin = req.user && req.user.role === 'admin' && (!req.user.customRole || req.user.customRole === 'super-admin');
                if (!isSuperAdmin) {
                    throw new appError_1.default('Only Super Admins can change user roles or permission scopes', 403);
                }
            }
            if (updateData.customRole) {
                updateData.customRole = updateData.customRole.toLowerCase();
            }
            const user = await user_model_1.default.findByIdAndUpdate(req.params.id, updateData, { returnDocument: 'after', runValidators: true });
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            // If role or customRole was updated, send notification email
            if (req.body.role || req.body.customRole) {
                try {
                    await email_util_1.default.sendTemplateEmail(user.email, 'CREDENTIALS_ALERT', 'Your GoEatOne Account Access Role Has Been Updated', {
                        name: user.name,
                        role: user.role,
                        customRole: user.customRole || user.role,
                        loginUrl: process.env.ADMIN_PORTAL_URL || 'https://admin.goeat.com',
                        email: user.email,
                    }, 'secure');
                }
                catch (mailErr) {
                    console.error('Failed to send user role update notification email:', mailErr);
                }
            }
            res.status(200).json({
                status: 'success',
                message: 'User updated successfully',
                data: { user }
            });
        });
        /**
         * Get all referral details (Admin)
         */
        this.getAllReferrals = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const referredUsers = await user_model_1.default.find({ referredBy: { $exists: true, $ne: null } })
                .populate('referredBy', 'name email role referralCode')
                .sort({ createdAt: -1 });
            const topReferrers = await user_model_1.default.find({ referralCount: { $gt: 0 } })
                .sort({ referralCount: -1 })
                .limit(10);
            res.status(200).json({
                status: 'success',
                data: {
                    referredUsers,
                    topReferrers
                }
            });
        });
        /**
         * Delete user (Admin)
         */
        this.deleteUser = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = await user_model_1.default.findByIdAndDelete(req.params.id);
            if (!user) {
                throw new appError_1.default('User not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'User deleted successfully'
            });
        });
        /**
         * Get all user account deletion requests
         */
        this.getAccountDeletionRequests = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { status } = req.query;
            const filter = {};
            if (status && status !== 'all')
                filter.status = status;
            const requests = await accountDeletionRequest_model_1.default.find(filter)
                .populate('user', 'name email phoneNumber role status isDeleted deletedAt country countryCode profileImage createdAt lastLoginAt')
                .sort({ requestedAt: -1 });
            res.status(200).json({
                status: 'success',
                results: requests.length,
                data: { requests },
            });
        });
        /**
         * Get a single account deletion request by ID (includes the retained user record)
         */
        this.getAccountDeletionRequest = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const request = await accountDeletionRequest_model_1.default.findById(req.params.id)
                .populate('user', 'name email phoneNumber role status isDeleted deletedAt country countryCode profileImage createdAt lastLoginAt');
            if (!request) {
                throw new appError_1.default('Account deletion request not found', 404);
            }
            res.status(200).json({
                status: 'success',
                data: { request },
            });
        });
        /**
         * Update the status of an account deletion request (e.g. cancel a pending request)
         */
        this.updateAccountDeletionRequestStatus = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { status, adminNotes } = req.body;
            if (status && !Object.values(accountDeletionRequest_model_1.DeletionRequestStatus).includes(status)) {
                throw new appError_1.default('Invalid status value', 400);
            }
            const request = await accountDeletionRequest_model_1.default.findById(id);
            if (!request) {
                throw new appError_1.default('Account deletion request not found', 404);
            }
            if (status)
                request.status = status;
            if (typeof adminNotes === 'string')
                request.adminNotes = adminNotes;
            await request.save();
            res.status(200).json({
                status: 'success',
                message: `Account deletion request status updated to ${request.status}`,
                data: { request },
            });
        });
        /**
         * Get all customer reviews across the platform with regional filtering
         */
        this.getAllReviews = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { rating, restaurantId } = req.query;
            const filter = {};
            if (rating)
                filter.rating = Number(rating);
            if (restaurantId) {
                filter.restaurant = restaurantId;
            }
            else {
                const regionFilter = this.getRegionFilter(req);
                if (Object.keys(regionFilter).length > 0) {
                    const regionRestaurants = await restaurant_model_1.default.find(regionFilter).select('_id');
                    filter.restaurant = { $in: regionRestaurants.map((r) => r._id) };
                }
            }
            const reviews = await review_model_1.default.find(filter)
                .populate('user', 'name email profileImage')
                .populate('restaurant', 'name country countryCode isNigeria isUk isItaly')
                .populate('order', '_id totalAmount')
                .sort({ createdAt: -1 });
            res.status(200).json({
                status: 'success',
                results: reviews.length,
                data: { reviews }
            });
        });
        /**
         * Get a single review by ID
         */
        this.getReviewById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const review = await review_model_1.default.findById(req.params.id)
                .populate('user', 'name email profileImage')
                .populate('restaurant', 'name address')
                .populate('order', '_id totalAmount createdAt');
            if (!review)
                throw new appError_1.default('Review not found', 404);
            res.status(200).json({
                status: 'success',
                data: { review }
            });
        });
        /**
         * Delete a review (Admin moderation)
         */
        this.deleteReview = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const review = await review_model_1.default.findByIdAndDelete(req.params.id);
            if (!review)
                throw new appError_1.default('Review not found', 404);
            res.status(200).json({
                status: 'success',
                message: 'Review removed successfully'
            });
        });
        /**
         * Get platform settings (singleton — auto-creates with defaults if not yet saved)
         */
        this.getSettings = (0, catchAsync_1.catchAsync)(async (req, res) => {
            let settings = await setting_model_1.default.findOne();
            if (!settings) {
                settings = await setting_model_1.default.create({});
            }
            res.status(200).json({
                status: 'success',
                data: { settings: this.sanitizeSettingsForAdmin(settings) }
            });
        });
        /**
         * Upload a PNG-only custom hero food image for the web app landing page
         */
        this.uploadLandingHeroImage = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const file = req.file;
            if (!file) {
                throw new appError_1.default('Please select a PNG image file to upload.', 400);
            }
            const isPngMime = file.mimetype === 'image/png';
            const isPngExt = path_1.default.extname(file.originalname || '').toLowerCase() === '.png';
            const buf = file.buffer;
            const hasPngSignature = Boolean(buf) &&
                buf.length >= 8 &&
                buf[0] === 0x89 &&
                buf[1] === 0x50 &&
                buf[2] === 0x4e &&
                buf[3] === 0x47 &&
                buf[4] === 0x0d &&
                buf[5] === 0x0a &&
                buf[6] === 0x1a &&
                buf[7] === 0x0a;
            if (!isPngMime || !isPngExt || !hasPngSignature) {
                throw new appError_1.default('Only valid PNG (.png) images are allowed for the landing hero.', 400);
            }
            let imageUrl = '';
            if ((0, upload_1.shouldUseCloudinary)()) {
                try {
                    const result = await new Promise((resolve, reject) => {
                        const stream = cloudinary_1.v2.uploader.upload_stream({ resource_type: 'image', format: 'png', folder: 'goeat/landing-hero' }, (err, uploaded) => {
                            if (err || !uploaded)
                                return reject(err || new Error('Cloudinary upload failed'));
                            resolve(uploaded);
                        });
                        stream.end(buf);
                    });
                    imageUrl = result.secure_url;
                }
                catch {
                    // Fallback to local storage
                }
            }
            if (!imageUrl) {
                const local = await (0, upload_1.saveFileLocally)(file, req);
                imageUrl = local.secure_url;
            }
            let settings = await setting_model_1.default.findOne();
            if (!settings) {
                settings = await setting_model_1.default.create({});
            }
            const currentLandingHero = settings.landingHero || {};
            const existingImages = Array.isArray(currentLandingHero.images) ? currentLandingHero.images : [];
            const labelInput = typeof req.body?.label === 'string' && req.body.label.trim() ? req.body.label.trim() : '';
            const label = labelInput ||
                path_1.default.basename(file.originalname || 'Hero Dish', '.png').replace(/[-_]+/g, ' ');
            const replaceKey = typeof req.body?.replaceKey === 'string' ? req.body.replaceKey.trim() : '';
            const newEntry = {
                key: replaceKey || `custom-${Date.now()}-${Math.round(Math.random() * 1000)}`,
                label,
                url: imageUrl,
            };
            const nextImages = replaceKey && existingImages.some((img) => img.key === replaceKey)
                ? existingImages.map((img) => img.key === replaceKey
                    ? { ...img, url: imageUrl, label: labelInput || label }
                    : img)
                : [...existingImages, newEntry];
            const mode = req.body?.mode === 'override' ? 'override' : 'gallery';
            settings.landingHero = {
                ...currentLandingHero,
                customOverrideUrl: mode === 'override' ? imageUrl : null,
                images: nextImages,
            };
            await settings.save();
            res.status(200).json({
                status: 'success',
                data: {
                    imageUrl,
                    addedImage: newEntry,
                    landingHero: settings.landingHero,
                },
            });
        });
        /**
         * Switch global backend environment (production vs development) for web and mobile apps
         */
        this.updateRuntimeConfig = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { activeBackendEnv, productionApiUrl, developmentApiUrl } = req.body || {};
            if (activeBackendEnv !== 'production' && activeBackendEnv !== 'development') {
                throw new appError_1.default("activeBackendEnv must be 'production' or 'development'.", 400);
            }
            const defaultProd = 'https://api.goeatone.com/api/v1';
            const defaultDev = 'https://go-eat-server-z96s.onrender.com/api/v1';
            const update = { activeBackendEnv };
            if (typeof productionApiUrl === 'string' && productionApiUrl.trim()) {
                update.productionApiUrl = productionApiUrl.trim().replace(/\/$/, '');
            }
            if (typeof developmentApiUrl === 'string' && developmentApiUrl.trim()) {
                update.developmentApiUrl = developmentApiUrl.trim().replace(/\/$/, '');
            }
            const settings = await setting_model_1.default.findOneAndUpdate({}, { $set: update }, { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true });
            const resolvedProd = String(settings?.productionApiUrl || defaultProd).replace(/\/$/, '');
            const resolvedDev = String(settings?.developmentApiUrl || defaultDev).replace(/\/$/, '');
            const activeApiUrl = activeBackendEnv === 'development' ? resolvedDev : resolvedProd;
            const activeSocketUrl = activeApiUrl.replace(/\/api\/v1\/?$/, '');
            res.status(200).json({
                status: 'success',
                data: {
                    activeBackendEnv,
                    productionApiUrl: resolvedProd,
                    developmentApiUrl: resolvedDev,
                    activeApiUrl,
                    activeSocketUrl,
                },
            });
        });
        /**
         * Update platform settings (upserts singleton)
         */
        this.updateSettings = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const allowed = [
                'appName', 'supportEmail', 'commissionRate', 'maxDeliveryDistance',
                'maintenanceMode', 'enableNotifications', 'minOrderAmount',
                'ngnPerGbp', 'ngnPerEur', 'ngnPerUsd',
                'listingLimitPayg', 'listingLimitPlus', 'listingLimitUnlimited', 'foundingPartnerDefaultMonths',
                'subscriptionPlans',
                'deliveryBaseFee', 'deliveryFeePerKm', 'deliveryFeeCalculationMode', 'fixedDeliveryFee',
                'serviceFee', 'smallOrderFee',
                'smallOrderFeeThreshold', 'batchPickupThresholdKm', 'multiOutletExtraStopFee',
                'riderBasePayout', 'riderPerKmPayout', 'riderPayoutSchedule', 'riderPayoutDayOfWeek', 'defaultPaymentProvider',
                'enableBachs', 'enablePaystack', 'enableFlutterwave', 'enableStripe', 'enableMonnify', 'forceGlobalPaymentProvider', 'forceSubscriptionPaymentProvider',
                'bachsApiKey', 'bachsSecretKey', 'bachsWebhookSecret', 'bachsMode',
                'stripePublicKey', 'stripeSecretKey', 'stripeWebhookSecret', 'stripeMode',
                'monnifyApiKey', 'monnifySecretKey', 'monnifyContractCode', 'monnifyWalletAccountNumber', 'monnifyMode',
                'countryPaymentProviders',
                'defaultBankVerificationProvider', 'enableBankVerificationPaystack',
                'enableBankVerificationStripe', 'enableBankVerificationMonnify', 'forceGlobalBankVerificationProvider',
                'countryBankVerificationProviders',
                'firstBiteEnabled', 'firstBiteCampaignTitle', 'firstBiteDescription',
                'firstBiteIsTotallyFree', 'firstBiteMaxFreeAmount',
                'enableFreeDeliveryTiers', 'freeDeliveryTiers',
                'enableExpressDelivery', 'expressDeliverySurcharge',
                'enablePrivacyFirstDelivery',
                'taxRates', 'referralPaymentRates', 'userReferralDiscount',
                'maxWeeklyWithdrawals', 'enforceStrictBankNameMatch',
                'enableStuartDelivery', 'stuartMode',
                'activeBackendEnv', 'productionApiUrl', 'developmentApiUrl',
                'landingHero', 'regionalFees'
            ];
            const writeOnlySecrets = AdminController.SETTINGS_SECRET_KEYS;
            const update = {};
            allowed.forEach(key => {
                if (req.body[key] === undefined)
                    return;
                // A blank secret field means "keep the saved secret"
                if (writeOnlySecrets.includes(key) && String(req.body[key]).trim() === '')
                    return;
                update[key] = req.body[key];
            });
            // Mirror NG regionalFees to legacy top-level fields if explicitly provided
            if (update.regionalFees?.NG && typeof update.regionalFees.NG === 'object') {
                const ng = update.regionalFees.NG;
                const mirrorKeys = [
                    'serviceFee',
                    'minOrderAmount',
                    'smallOrderFee',
                    'smallOrderFeeThreshold',
                    'deliveryFeeCalculationMode',
                    'deliveryBaseFee',
                    'deliveryFeePerKm',
                    'fixedDeliveryFee',
                    'multiOutletExtraStopFee',
                    'expressDeliverySurcharge',
                    'riderBasePayout',
                    'riderPerKmPayout',
                    'firstBiteMaxFreeAmount',
                    'freeDeliveryTiers',
                ];
                mirrorKeys.forEach((k) => {
                    if (ng[k] !== undefined && update[k] === undefined) {
                        update[k] = ng[k];
                    }
                });
            }
            const settings = await setting_model_1.default.findOneAndUpdate({}, { $set: update }, { returnDocument: 'after', upsert: true, runValidators: true });
            res.status(200).json({
                status: 'success',
                message: 'Platform settings updated successfully',
                data: { settings: this.sanitizeSettingsForAdmin(settings) }
            });
        });
        /**
         * Reset ALL platform & regional fees, delivery distance rates, commissions, subscription fees,
         * tax rates, and referral payout rates back to 0 so the admin can configure them from scratch.
         */
        this.resetAllFees = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const zeroRegionalBucket = {
                serviceFee: 0,
                minOrderAmount: 0,
                smallOrderFee: 0,
                smallOrderFeeThreshold: 0,
                deliveryFeeCalculationMode: 'dynamic_distance',
                deliveryBaseFee: 0,
                deliveryFeePerKm: 0,
                fixedDeliveryFee: 0,
                multiOutletExtraStopFee: 0,
                expressDeliverySurcharge: 0,
                riderBasePayout: 0,
                riderPerKmPayout: 0,
                firstBiteMaxFreeAmount: 0,
                freeDeliveryTiers: [],
            };
            const zeroSubscriptionPlans = [
                { market: 'NG', currency: 'NGN', tier: 'payg', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'NG', currency: 'NGN', tier: 'plus', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'NG', currency: 'NGN', tier: 'unlimited', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'UK', currency: 'GBP', tier: 'payg', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'UK', currency: 'GBP', tier: 'plus', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'UK', currency: 'GBP', tier: 'unlimited', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'EU', currency: 'EUR', tier: 'payg', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'EU', currency: 'EUR', tier: 'plus', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
                { market: 'EU', currency: 'EUR', tier: 'unlimited', monthlyFee: 0, commissionRate: 0, foodSalesThreshold: 0, aboveThresholdRate: 0, isActive: true },
            ];
            const zeroTaxRates = [
                { countryCode: 'NG', countryName: 'Nigeria', label: 'VAT', rate: 0, isActive: true },
                { countryCode: 'GB', countryName: 'United Kingdom', label: 'VAT', rate: 0, isActive: true },
                { countryCode: 'IT', countryName: 'Italy', label: 'IVA', rate: 0, isActive: true },
            ];
            const zeroReferralRates = [
                { accountType: 'customer', amount: 0, currency: 'NGN', trigger: 'verification', isActive: true },
                { accountType: 'vendor', amount: 0, currency: 'NGN', trigger: 'activation', isActive: true },
                { accountType: 'rider', amount: 0, currency: 'NGN', trigger: 'verification', isActive: true },
                { accountType: 'home_chef', amount: 0, currency: 'GBP', trigger: 'activation', isActive: true },
            ];
            const settings = await setting_model_1.default.findOneAndUpdate({}, {
                $set: {
                    commissionRate: 0,
                    minOrderAmount: 0,
                    deliveryBaseFee: 0,
                    deliveryFeePerKm: 0,
                    fixedDeliveryFee: 0,
                    serviceFee: 0,
                    smallOrderFee: 0,
                    smallOrderFeeThreshold: 0,
                    multiOutletExtraStopFee: 0,
                    expressDeliverySurcharge: 0,
                    riderBasePayout: 0,
                    riderPerKmPayout: 0,
                    firstBiteMaxFreeAmount: 0,
                    freeDeliveryTiers: [],
                    subscriptionPlans: zeroSubscriptionPlans,
                    taxRates: zeroTaxRates,
                    referralPaymentRates: zeroReferralRates,
                    'userReferralDiscount.enabled': false,
                    'userReferralDiscount.discountPercentage': 0,
                    'userReferralDiscount.maxDiscountAmount': 0,
                    'userReferralDiscount.minOrderAmount': 0,
                    regionalFees: {
                        NG: { ...zeroRegionalBucket },
                        UK: { ...zeroRegionalBucket },
                        IT: { ...zeroRegionalBucket },
                    },
                },
            }, { returnDocument: 'after', upsert: true, runValidators: true });
            res.status(200).json({
                status: 'success',
                message: 'All platform and regional fees have been reset to 0.',
                data: { settings: this.sanitizeSettingsForAdmin(settings) },
            });
        });
        /**
         * Update Top Spot status for a restaurant
         */
        this.updateTopSpot = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { isTopSpot } = req.body;
            const restaurant = await restaurant_model_1.default.findById(id);
            if (!restaurant) {
                throw new appError_1.default('No restaurant found with that ID', 404);
            }
            restaurant.isTopSpot = isTopSpot;
            await restaurant.save();
            res.status(200).json({
                status: 'success',
                data: { restaurant },
            });
        });
        /**
         * Export platform data (orders, users, restaurants, transactions, menu-items, audit-logs, reviews, bookings, promos)
         * as CSV or JSON format.
         */
        this.exportData = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const rawEntity = (Array.isArray(req.params.entity) ? req.params.entity[0] : req.params.entity) ||
                (req.path.includes('/orders')
                    ? 'orders'
                    : req.path.includes('/users')
                        ? 'users'
                        : req.path.includes('/restaurants') || req.path.includes('/outlets')
                            ? 'restaurants'
                            : req.path.includes('/transactions') || req.path.includes('/payments')
                                ? 'transactions'
                                : req.path.includes('/menu-items')
                                    ? 'menu-items'
                                    : req.path.includes('/audit-logs')
                                        ? 'audit-logs'
                                        : req.path.includes('/reviews')
                                            ? 'reviews'
                                            : '');
            const entityStr = String(rawEntity || '').toLowerCase();
            const rawFormat = Array.isArray(req.query.format) ? req.query.format[0] : req.query.format;
            const formatStr = String(rawFormat || 'csv').toLowerCase();
            let records = [];
            let headers = [];
            let rows = [];
            switch (entityStr) {
                case 'orders': {
                    const orders = await order_model_1.default.find()
                        .populate('customer', 'name email phoneNumber')
                        .populate('restaurant', 'name address')
                        .populate('rider', 'name phoneNumber')
                        .sort({ createdAt: -1 })
                        .lean();
                    headers = [
                        'Order ID',
                        'Customer Name',
                        'Customer Email',
                        'Restaurant Name',
                        'Total Amount',
                        'Status',
                        'Payment Status',
                        'Created At',
                    ];
                    rows = orders.map((o) => [
                        o._id?.toString() || '',
                        o.customer?.name || 'N/A',
                        o.customer?.email || 'N/A',
                        o.restaurant?.name || 'N/A',
                        o.totalAmount || 0,
                        o.status || '',
                        o.paymentStatus || '',
                        o.createdAt ? new Date(o.createdAt).toISOString() : '',
                    ]);
                    records = orders;
                    break;
                }
                case 'users': {
                    const users = await user_model_1.default.find().sort({ createdAt: -1 }).lean();
                    headers = [
                        'User ID',
                        'Name',
                        'Email',
                        'Phone Number',
                        'Role',
                        'Status',
                        'Verification Status',
                        'Created At',
                    ];
                    rows = users.map((u) => [
                        u._id?.toString() || '',
                        u.name || '',
                        u.email || '',
                        u.phoneNumber || '',
                        u.role || '',
                        u.status || '',
                        u.verificationStatus || '',
                        u.createdAt ? new Date(u.createdAt).toISOString() : '',
                    ]);
                    records = users;
                    break;
                }
                case 'restaurants':
                case 'outlets': {
                    const restaurants = await restaurant_model_1.default.find()
                        .populate('owner', 'name email phoneNumber')
                        .sort({ createdAt: -1 })
                        .lean();
                    headers = [
                        'Restaurant ID',
                        'Name',
                        'Owner Name',
                        'Owner Email',
                        'Outlet Type',
                        'City',
                        'Phone',
                        'Status',
                        'Verification Status',
                        'Commission Rate',
                        'Rating',
                        'Created At',
                    ];
                    rows = restaurants.map((r) => [
                        r._id?.toString() || '',
                        r.name || '',
                        r.owner?.name || 'N/A',
                        r.owner?.email || 'N/A',
                        r.outletType || 'Restaurant',
                        r.location?.city || r.address || '',
                        r.businessPhone || r.phoneNumber || r.phone || r.phoneContact || r.owner?.phoneNumber || '',
                        r.status || '',
                        r.verificationStatus || '',
                        r.commissionRate || 10,
                        r.rating || 0,
                        r.createdAt ? new Date(r.createdAt).toISOString() : '',
                    ]);
                    records = restaurants;
                    break;
                }
                case 'transactions':
                case 'payments': {
                    const transactions = await transaction_model_1.default.find()
                        .populate('user', 'name email')
                        .sort({ createdAt: -1 })
                        .lean();
                    headers = [
                        'Transaction ID',
                        'Reference',
                        'User Name',
                        'User Email',
                        'Amount',
                        'Type',
                        'Status',
                        'Payment Method',
                        'Created At',
                    ];
                    rows = transactions.map((t) => [
                        t._id?.toString() || '',
                        t.reference || '',
                        t.user?.name || 'N/A',
                        t.user?.email || 'N/A',
                        t.amount || 0,
                        t.type || '',
                        t.status || '',
                        t.paymentMethod || '',
                        t.createdAt ? new Date(t.createdAt).toISOString() : '',
                    ]);
                    records = transactions;
                    break;
                }
                case 'menu-items':
                case 'food-items': {
                    const items = await foodItem_model_1.default.find()
                        .populate('restaurant', 'name')
                        .populate('category', 'name')
                        .sort({ createdAt: -1 })
                        .lean();
                    headers = ['Item ID', 'Name', 'Restaurant', 'Category', 'Price', 'Is Available', 'Created At'];
                    rows = items.map((i) => [
                        i._id?.toString() || '',
                        i.name || '',
                        i.restaurant?.name || 'N/A',
                        i.category?.name || 'N/A',
                        i.price || 0,
                        i.isAvailable ? 'Yes' : 'No',
                        i.createdAt ? new Date(i.createdAt).toISOString() : '',
                    ]);
                    records = items;
                    break;
                }
                case 'audit-logs': {
                    const logs = await auditLog_model_1.default.find().sort({ createdAt: -1 }).lean();
                    headers = ['Log ID', 'Admin Email', 'Action', 'Resource', 'Resource ID', 'IP Address', 'Created At'];
                    rows = logs.map((l) => [
                        l._id?.toString() || '',
                        l.adminEmail || '',
                        l.action || '',
                        l.resource || '',
                        l.resourceId || '',
                        l.ipAddress || '',
                        l.createdAt ? new Date(l.createdAt).toISOString() : '',
                    ]);
                    records = logs;
                    break;
                }
                case 'reviews': {
                    const reviews = await review_model_1.default.find()
                        .populate('customer', 'name email')
                        .populate('restaurant', 'name')
                        .sort({ createdAt: -1 })
                        .lean();
                    headers = ['Review ID', 'Customer Name', 'Restaurant', 'Rating', 'Comment', 'Created At'];
                    rows = reviews.map((r) => [
                        r._id?.toString() || '',
                        r.customer?.name || 'N/A',
                        r.restaurant?.name || 'N/A',
                        r.rating || 0,
                        r.comment || '',
                        r.createdAt ? new Date(r.createdAt).toISOString() : '',
                    ]);
                    records = reviews;
                    break;
                }
                default:
                    throw new appError_1.default(`Unsupported export entity: ${entityStr}. Supported entities are: orders, users, restaurants, transactions, menu-items, audit-logs, reviews.`, 400);
            }
            if (formatStr === 'json') {
                return res.status(200).json({
                    status: 'success',
                    entity: entityStr,
                    count: records.length,
                    data: records,
                });
            }
            // CSV Format helper (neutralizes spreadsheet formula injection)
            const escapeCsvCell = (cell) => {
                if (cell === null || cell === undefined)
                    return '';
                let str = String(cell);
                if (/^[=+\-@\t\r]/.test(str)) {
                    str = `'${str}`;
                }
                if (str.includes(',') ||
                    str.includes('"') ||
                    str.includes('\n') ||
                    str.includes('\r')) {
                    return `"${str.replace(/"/g, '""')}"`;
                }
                return str;
            };
            const csvContent = [
                headers.map(escapeCsvCell).join(','),
                ...rows.map((row) => row.map(escapeCsvCell).join(',')),
            ].join('\n');
            const filename = `goeat_${entityStr}_export_${new Date()
                .toISOString()
                .slice(0, 10)}.csv`;
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.status(200).send(csvContent);
        });
    }
    /**
     * Helper to build Mongoose regional query filter based on admin token, ?country param, or x-country header
     */
    getRegionFilter(req) {
        const rawCountry = req.query.country ||
            req.query.countryCode ||
            req.headers['x-country'] ||
            req.headers['x-country-code'];
        const adminUser = req.user;
        const adminRegion = adminUser?.adminRegion || 'ALL';
        const targetCountry = adminRegion !== 'ALL' && adminRegion !== 'all'
            ? adminRegion
            : rawCountry && rawCountry !== 'ALL' && rawCountry !== 'all'
                ? rawCountry
                : null;
        if (!targetCountry)
            return {};
        const clean = String(targetCountry).trim();
        const upper = clean.toUpperCase();
        if (clean === 'Nigeria' || upper === 'NG')
            return { isNigeria: true };
        if (clean === 'Italy' || upper === 'IT')
            return { isItaly: true };
        if (clean === 'UK' || upper === 'GB' || clean.toLowerCase() === 'united kingdom')
            return { isUk: true };
        return { country: new RegExp(`^${(0, security_util_1.escapeRegex)(clean)}$`, 'i') };
    }
    /**
     * Helper to get active currency symbol based on regional context
     */
    getRegionCurrency(req) {
        const rawCountry = req.query.country ||
            req.query.countryCode ||
            req.headers['x-country'] ||
            req.headers['x-country-code'];
        const adminUser = req.user;
        const adminRegion = adminUser?.adminRegion || 'ALL';
        const target = (adminRegion !== 'ALL' && adminRegion !== 'all' ? adminRegion : rawCountry || '').trim().toUpperCase();
        if (target === 'UK' || target === 'GB' || target === 'UNITED KINGDOM')
            return '£';
        if (target === 'ITALY' || target === 'IT')
            return '€';
        return '₦';
    }
    /**
     * Secrets are write-only from the admin dashboard: never send them back to the browser.
     * The "...Set" flags let the dashboard show that a value is saved.
     */
    sanitizeSettingsForAdmin(settings) {
        const obj = typeof settings?.toObject === 'function' ? settings.toObject() : { ...(settings || {}) };
        const flags = {};
        for (const key of AdminController.SETTINGS_SECRET_KEYS) {
            flags[`${key}Set`] = Boolean(obj[key]);
            delete obj[key];
        }
        return { ...obj, ...flags };
    }
}
/**
 * Server-side secret fields. They are write-only from the admin dashboard:
 * never send them back to the browser. A blank value on save keeps the saved secret.
 */
AdminController.SETTINGS_SECRET_KEYS = [
    'bachsApiKey',
    'bachsSecretKey',
    'bachsWebhookSecret',
    'stripeSecretKey',
    'stripeWebhookSecret',
    'monnifyApiKey',
    'monnifySecretKey',
];
exports.default = new AdminController();
