"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const multer_1 = __importDefault(require("multer"));
const admin_controller_1 = __importDefault(require("../controllers/admin.controller"));
const referral_controller_1 = __importDefault(require("../controllers/referral.controller"));
const homeChef_controller_1 = __importDefault(require("../controllers/homeChef.controller"));
const accounting_controller_1 = __importDefault(require("../controllers/accounting.controller"));
const foundingPartner_controller_1 = __importDefault(require("../controllers/foundingPartner.controller"));
const promoBanner_controller_1 = __importDefault(require("../controllers/promoBanner.controller"));
const upload_1 = require("../utils/upload");
const auth_middleware_1 = require("../middleware/auth.middleware");
const user_model_1 = require("../models/user.model");
const router = (0, express_1.Router)();
const adminAuthLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // max 10 attempts per 15 minutes
    message: {
        status: 'fail',
        message: 'Too many admin authentication attempts from this IP, please try again after 15 minutes.',
    },
    standardHeaders: true,
    legacyHeaders: false,
});
// Public Admin Auth Routes
/**
 * @openapi
 * /api/v1/admin/auth/login:
 *   post:
 *     tags:
 *       - Admin Auth
 *     summary: Authenticate admin user
 *     description: Verify admin credentials from env and return a signed JWT.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 example: admin@goeat.com
 *               password:
 *                 type: string
 *                 example: AdminPass123!
 *     responses:
 *       200:
 *         description: Login successful. Token returned.
 *       401:
 *         description: Invalid email or password.
 */
router.post('/auth/login', adminAuthLimiter, admin_controller_1.default.adminLogin);
// Enforce auth & restrict all endpoints to platform Admins and Staff members
router.use(auth_middleware_1.protect);
router.use((0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN, user_model_1.UserRole.STAFF));
// Protected Admin Auth Routes
/**
 * @openapi
 * /api/v1/admin/auth/reset-password:
 *   post:
 *     tags:
 *       - Admin Auth
 *     summary: Reset admin password
 *     description: Update the master password in memory, local env file, and db.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword]
 *             properties:
 *               currentPassword:
 *                 type: string
 *                 example: AdminPass123!
 *               newPassword:
 *                 type: string
 *                 example: NewAdminPass123!
 *     responses:
 *       200:
 *         description: Password successfully updated.
 *       400:
 *         description: Password validation error.
 *       401:
 *         description: Incorrect current password.
 */
router.post('/auth/reset-password', adminAuthLimiter, admin_controller_1.default.adminResetPassword);
/**
 * @openapi
 * /api/v1/admin/auth/refresh-token:
 *   post:
 *     tags:
 *       - Admin Auth
 *     summary: Refresh admin session token
 *     description: Issue a fresh JWT token for the admin session.
 *     responses:
 *       200:
 *         description: Token successfully refreshed.
 */
router.post('/auth/refresh-token', admin_controller_1.default.refreshAdminToken);
/**
 * @openapi
 * /api/v1/admin/marketing/trigger-campaign:
 *   post:
 *     tags:
 *       - Admin Marketing
 *     summary: Trigger On-Demand Bi-Weekly Promotional Campaign
 *     description: Executes an immediate scan and dispatches dynamic rotating marketing push notifications and emails to eligible customers who have reached their 14-day cooldown window.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Promotional campaign executed successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 message:
 *                   type: string
 *                 data:
 *                   type: object
 *                   properties:
 *                     scannedCount:
 *                       type: integer
 *                     pushSentCount:
 *                       type: integer
 *                     emailSentCount:
 *                       type: integer
 *       401:
 *         description: Unauthorized. Admin authentication required.
 *       500:
 *         description: Internal server error.
 */
router.post('/marketing/trigger-campaign', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), admin_controller_1.default.triggerPromotionalCampaign);
/**
 * @openapi
 * /api/v1/admin/platform-stats:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: Retrieve platform wide operations & financial performance metrics (supports regional filtering by country)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: country
 *         schema:
 *           type: string
 *         description: Filter platform statistics by regional country (e.g. Nigeria, Italy, UK, ALL)
 *     responses:
 *       200:
 *         description: Operation statistics returned
 */
router.get('/platform-stats', admin_controller_1.default.getPlatformStats);
/**
 * @openapi
 * /api/v1/admin/export/{entity}:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export platform entity data as downloadable CSV or JSON
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: entity
 *         required: true
 *         schema:
 *           type: string
 *           enum: [orders, users, restaurants, transactions, menu-items, audit-logs, reviews]
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [csv, json]
 *           default: csv
 *     responses:
 *       200:
 *         description: CSV file download or JSON export returned successfully
 */
router.get('/export/:entity', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/orders/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export orders data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/orders/export', (0, auth_middleware_1.checkPermission)('orders.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/users/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export users data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/users/export', (0, auth_middleware_1.checkPermission)('users.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/restaurants/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export restaurants data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/restaurants/export', (0, auth_middleware_1.checkPermission)('restaurants.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/outlets/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export outlets data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/outlets/export', (0, auth_middleware_1.checkPermission)('restaurants.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/transactions/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export transactions data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/transactions/export', (0, auth_middleware_1.checkPermission)('transactions.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/payments/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export payments data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/payments/export', (0, auth_middleware_1.checkPermission)('transactions.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/menu-items/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export menu items data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/menu-items/export', (0, auth_middleware_1.checkPermission)('restaurants.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/audit-logs/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export audit logs data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/audit-logs/export', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/reviews/export:
 *   get:
 *     tags:
 *       - Admin Export
 *     summary: Export reviews data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Export successful
 */
router.get('/reviews/export', (0, auth_middleware_1.checkPermission)('users.read'), admin_controller_1.default.exportData);
/**
 * @openapi
 * /api/v1/admin/users:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: List all registered users (supports regional filtering by country)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: role
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *       - in: query
 *         name: country
 *         schema:
 *           type: string
 *         description: Filter users by regional country (e.g. Nigeria, Italy, UK, ALL)
 *     responses:
 *       200:
 *         description: List of users returned
 */
router.get('/users', (0, auth_middleware_1.checkPermission)('users.read'), admin_controller_1.default.getAllUsers);
/**
 * @openapi
 * /api/v1/admin/users/{id}:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: Retrieve single user profile by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User profile details returned
 */
router.get('/users/:id', (0, auth_middleware_1.checkPermission)('users.read'), admin_controller_1.default.getUserById);
/**
 * @openapi
 * /api/v1/admin/users/{id}/status:
 *   patch:
 *     tags:
 *       - Admin Dashboard
 *     summary: Suspend or reactivate user accounts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [active, suspended]
 *     responses:
 *       200:
 *         description: Status updated
 */
router.post('/users/:id/status', (0, auth_middleware_1.checkPermission)('users.suspend'), admin_controller_1.default.updateUserStatus);
/**
 * @openapi
 * /api/v1/admin/restaurants:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: Retrieve list of all restaurants
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of restaurants returned
 */
router.get('/restaurants', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.approve'), admin_controller_1.default.getAllRestaurants);
/**
 * @openapi
 * /api/v1/admin/orders:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: Retrieve list of all orders across the platform
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of orders returned
 */
router.get('/orders', (0, auth_middleware_1.checkPermission)('orders.read', 'orders.dispatch', 'orders.accept'), admin_controller_1.default.getAllOrders);
/**
 * @openapi
 * /api/v1/admin/restaurants/{id}/status:
 *   patch:
 *     tags:
 *       - Admin Dashboard
 *     summary: Change status of a restaurant (Approve/Suspend)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [active, pending, suspended]
 *     responses:
 *       200:
 *         description: Restaurant status updated successfully
 */
router.post('/restaurants/:id/status', (0, auth_middleware_1.checkPermission)('restaurants.approve', 'restaurants.suspend'), admin_controller_1.default.updateRestaurantStatus);
/**
 * @openapi
 * /api/v1/admin/restaurants/{id}/top-spot:
 *   put:
 *     tags:
 *       - Admin Dashboard
 *     summary: Update Top Spot status for a restaurant
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [isTopSpot]
 *             properties:
 *               isTopSpot:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Top Spot status updated successfully
 */
router.put('/restaurants/:id/top-spot', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.approve'), admin_controller_1.default.updateTopSpot);
// Add these to your admin routes list
// router.get('/restaurants/:id', adminController.getRestaurantById);
// router.get('/restaurants/:id/orders', adminController.getRestaurantOrders);
/**
 * @openapi
 * /api/v1/admin/restaurants/{id}:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: Get profile details of a single restaurant by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The unique MongoDB ID of the restaurant
 *     responses:
 *       200:
 *         description: Restaurant details retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: object
 *                   properties:
 *                     restaurant:
 *                       type: object
 *       404:
 *         description: Restaurant not found
 */
router.get('/restaurants/:id', (0, auth_middleware_1.checkPermission)('restaurants.crud'), admin_controller_1.default.getRestaurantById);
/**
 * @openapi
 * /api/v1/admin/restaurants/{id}:
 *   patch:
 *     tags:
 *       - Admin Dashboard
 *     summary: Update partner / restaurant details by ID (Admin)
 *     description: Allows administrators to update outlet profile fields (name, description, cuisines, phones, address, delivery fee, min order, prep time) and linked owner contact details.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The unique MongoDB ID of the restaurant
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               cuisine:
 *                 type: array
 *                 items:
 *                   type: string
 *               businessPhone:
 *                 type: string
 *               businessEmail:
 *                 type: string
 *               deliveryFee:
 *                 type: number
 *               minOrderAmount:
 *                 type: number
 *               estimatedDeliveryTime:
 *                 type: number
 *               outletType:
 *                 type: string
 *               address:
 *                 type: object
 *                 properties:
 *                   street:
 *                     type: string
 *                   city:
 *                     type: string
 *                   state:
 *                     type: string
 *                   zipCode:
 *                     type: string
 *               ownerName:
 *                 type: string
 *               ownerEmail:
 *                 type: string
 *               ownerPhoneNumber:
 *                 type: string
 *     responses:
 *       200:
 *         description: Partner details updated successfully
 *       400:
 *         description: Invalid request payload
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Restaurant not found
 */
router.patch('/restaurants/:id', (0, auth_middleware_1.checkPermission)('restaurants.crud'), upload_1.upload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
    { name: 'ownerImage', maxCount: 1 },
]), admin_controller_1.default.updateRestaurantDetails);
/**
 * @openapi
 * /api/v1/admin/restaurants/{id}/orders:
 *   get:
 *     tags:
 *       - Admin Dashboard
 *     summary: Get all historical and pending orders for a specific restaurant
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The unique MongoDB ID of the restaurant
 *     responses:
 *       200:
 *         description: Restaurant order history retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 results:
 *                   type: integer
 *                   example: 12
 *                 data:
 *                   type: object
 *                   properties:
 *                     orders:
 *                       type: array
 *                       items:
 *                         type: object
 *       404:
 *         description: Restaurant not found
 */
router.get('/restaurants/:id/orders', (0, auth_middleware_1.checkPermission)('orders.read'), admin_controller_1.default.getRestaurantOrders);
/**
 * @openapi
 * /api/v1/admin/restaurants/manual-signup:
 *   post:
 *     tags:
 *       - Admin Dashboard
 *     summary: Manually create a vendor user and their restaurant profile
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [ownerEmail, ownerPassword, restaurantName, address]
 *             properties:
 *               ownerName:
 *                 type: string
 *               ownerEmail:
 *                 type: string
 *               ownerPhone:
 *                 type: string
 *               ownerPassword:
 *                 type: string
 *               restaurantName:
 *                 type: string
 *               description:
 *                 type: string
 *               address:
 *                 type: object
 *               location:
 *                 type: object
 *               cuisine:
 *                 type: array
 *                 items:
 *                   type: string
 *               openingHours:
 *                 type: object
 *     responses:
 *       201:
 *         description: Vendor and restaurant successfully created
 */
router.post('/restaurants/manual-signup', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.onboard'), upload_1.upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'cover', maxCount: 1 }]), admin_controller_1.default.manuallyCreateRestaurant);
/**
 * @openapi
 * /api/v1/admin/orders/{id}:
 *   get:
 *     tags:
 *       - Admin Orders
 *     summary: Get details of a specific order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Order details returned successfully
 */
router.get('/orders/:id', (0, auth_middleware_1.checkPermission)('orders.read'), admin_controller_1.default.getOrderById);
/**
 * @openapi
 * /api/v1/admin/orders/{id}/status:
 *   patch:
 *     tags:
 *       - Admin Orders
 *     summary: Update status of a specific order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [pending, accepted, preparing, ready, out_for_delivery, delivered, cancelled]
 *     responses:
 *       200:
 *         description: Order status updated successfully
 */
router.patch('/orders/:id/status', (0, auth_middleware_1.checkPermission)('orders.accept', 'orders.dispatch'), admin_controller_1.default.updateOrderStatus);
/**
 * @openapi
 * /api/v1/admin/menu-items:
 *   get:
 *     tags:
 *       - Admin Menu Items
 *     summary: Get all menu items
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of menu items returned successfully
 *   post:
 *     tags:
 *       - Admin Menu Items
 *     summary: Create a new menu item
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, price, restaurantId]
 *             properties:
 *               name:
 *                 type: string
 *               price:
 *                 type: number
 *               restaurantId:
 *                 type: string
 *               description:
 *                 type: string
 *               category:
 *                 type: string
 *               image:
 *                 type: string
 *     responses:
 *       201:
 *         description: Menu item created successfully
 */
router.get('/menu-items', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.onboard'), admin_controller_1.default.getAllMenuItems);
/**
 * @openapi
 * /api/v1/admin/menu-items/{id}:
 *   get:
 *     tags:
 *       - Admin Menu Items
 *     summary: Get details of a specific menu item
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Menu item details returned
 *   patch:
 *     tags:
 *       - Admin Menu Items
 *     summary: Update details of a menu item
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               price:
 *                 type: number
 *               description:
 *                 type: string
 *               category:
 *                 type: string
 *               status:
 *                 type: string
 *     responses:
 *       200:
 *         description: Menu item updated successfully
 *   delete:
 *     tags:
 *       - Admin Menu Items
 *     summary: Delete a menu item permanently
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Menu item deleted successfully
 */
router.get('/menu-items/:id', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.onboard'), admin_controller_1.default.getMenuItemById);
/**
 * @openapi
 * /api/v1/admin/menu-items:
 *   post:
 *     tags:
 *       - Admin Menu Items
 *     summary: Create a new menu item
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Menu item created successfully
 */
router.post('/menu-items', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.onboard'), upload_1.upload.single('image'), admin_controller_1.default.createMenuItem);
/**
 * @openapi
 * /api/v1/admin/menu-items/{id}:
 *   patch:
 *     tags:
 *       - Admin Menu Items
 *     summary: Update details of a menu item
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Menu item updated successfully
 */
router.patch('/menu-items/:id', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.onboard'), upload_1.upload.single('image'), admin_controller_1.default.updateMenuItem);
/**
 * @openapi
 * /api/v1/admin/menu-items/{id}:
 *   delete:
 *     tags:
 *       - Admin Menu Items
 *     summary: Delete a menu item permanently
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Menu item deleted successfully
 */
router.delete('/menu-items/:id', (0, auth_middleware_1.checkPermission)('restaurants.crud'), admin_controller_1.default.deleteMenuItem);
/**
 * @openapi
 * /api/v1/admin/bookings:
 *   get:
 *     tags:
 *       - Admin Bookings
 *     summary: Get list of all restaurant table bookings
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Bookings list returned
 */
router.get('/bookings', (0, auth_middleware_1.checkPermission)('orders.read'), admin_controller_1.default.getAllBookings);
/**
 * @openapi
 * /api/v1/admin/bookings/{id}:
 *   get:
 *     tags:
 *       - Admin Bookings
 *     summary: Get details of a booking
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Booking details returned
 */
router.get('/bookings/:id', (0, auth_middleware_1.checkPermission)('orders.read'), admin_controller_1.default.getBookingById);
/**
 * @openapi
 * /api/v1/admin/bookings/{id}/status:
 *   patch:
 *     tags:
 *       - Admin Bookings
 *     summary: Update status of a booking
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [pending, confirmed, cancelled]
 *     responses:
 *       200:
 *         description: Booking status updated
 */
router.patch('/bookings/:id/status', (0, auth_middleware_1.checkPermission)('orders.accept'), admin_controller_1.default.updateBookingStatus);
/**
 * @openapi
 * /api/v1/admin/transactions:
 *   get:
 *     tags:
 *       - Admin Transactions
 *     summary: Get list of all payment transactions
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Transactions list returned
 */
router.get('/transactions', (0, auth_middleware_1.checkPermission)('payouts.manage'), admin_controller_1.default.getAllTransactions);
/**
 * @openapi
 * /api/v1/admin/transactions/{id}:
 *   get:
 *     tags:
 *       - Admin Transactions
 *     summary: Retrieve single transaction details by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Transaction details returned successfully
 */
router.get('/transactions/:id', (0, auth_middleware_1.checkPermission)('payouts.manage'), admin_controller_1.default.getTransactionById);
/**
 * @openapi
 * /api/v1/admin/transactions/{id}/status:
 *   patch:
 *     tags:
 *       - Admin Transactions
 *     summary: Update status of a payment transaction
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [pending, completed, failed]
 *     responses:
 *       200:
 *         description: Transaction status successfully updated
 */
router.patch('/transactions/:id/status', (0, auth_middleware_1.checkPermission)('payouts.manage'), admin_controller_1.default.updateTransactionStatus);
/**
 * @openapi
 * /api/v1/admin/promos:
 *   get:
 *     tags:
 *       - Admin Promos
 *     summary: Get all promo codes & coupons
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of promo codes returned
 *   post:
 *     tags:
 *       - Admin Promos
 *     summary: Create a new promo/coupon code
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, discountPercentage, expiryDate]
 *             properties:
 *               code:
 *                 type: string
 *               discountPercentage:
 *                 type: number
 *               expiryDate:
 *                 type: string
 *               maxDiscountAmount:
 *                 type: number
 *               minOrderAmount:
 *                 type: number
 *     responses:
 *       201:
 *         description: Promo created
 */
router.get('/promos', (0, auth_middleware_1.checkPermission)('promo.manage'), admin_controller_1.default.getAllPromos);
/**
 * @openapi
 * /api/v1/admin/promos:
 *   post:
 *     tags:
 *       - Admin Promos
 *     summary: Create a new promo/coupon code
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, discountPercentage, expiryDate]
 *             properties:
 *               code:
 *                 type: string
 *               discountPercentage:
 *                 type: number
 *               expiryDate:
 *                 type: string
 *     responses:
 *       201:
 *         description: Promo created
 */
router.post('/promos', (0, auth_middleware_1.checkPermission)('promo.manage'), admin_controller_1.default.createPromo);
/**
 * @openapi
 * /api/v1/admin/promos/{id}/status:
 *   patch:
 *     tags:
 *       - Admin Promos
 *     summary: Toggle promo/coupon status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [isActive]
 *             properties:
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Status updated
 */
router.patch('/promos/:id/status', (0, auth_middleware_1.checkPermission)('promo.manage'), admin_controller_1.default.updatePromoStatus);
/**
 * @openapi
 * /api/v1/admin/promos/{id}:
 *   delete:
 *     tags:
 *       - Admin Promos
 *     summary: Delete a promo/coupon code
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Promo deleted
 */
router.delete('/promos/:id', (0, auth_middleware_1.checkPermission)('promo.manage'), admin_controller_1.default.deletePromo);
/**
 * @openapi
 * /api/v1/admin/promos/banner:
 *   get:
 *     tags:
 *       - Admin Promos
 *     summary: Get home screen promo banner configuration
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Promo banner configuration returned
 *   put:
 *     tags:
 *       - Admin Promos
 *     summary: Update home screen promo banner configuration & toggle active status
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               isActive:
 *                 type: boolean
 *               headline:
 *                 type: string
 *               subtitle:
 *                 type: string
 *               ctaText:
 *                 type: string
 *               ctaLink:
 *                 type: string
 *               voucherText:
 *                 type: string
 *               imageUrl:
 *                 type: string
 *               backgroundColor:
 *                 type: string
 *               backgroundColorDark:
 *                 type: string
 *     responses:
 *       200:
 *         description: Promo banner configuration updated
 */
router.get('/promos/banner', (0, auth_middleware_1.checkPermission)('promo.manage'), promoBanner_controller_1.default.getAdminBanner);
router.put('/promos/banner', (0, auth_middleware_1.checkPermission)('promo.manage'), promoBanner_controller_1.default.updateBanner);
/**
 * @openapi
 * /api/v1/admin/notifications:
 *   get:
 *     tags:
 *       - Admin Notifications
 *     summary: Get notification broadcast log history
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logs returned
 */
router.get('/notifications', (0, auth_middleware_1.checkPermission)('notifications.broadcast'), admin_controller_1.default.getAllNotifications);
/**
 * @openapi
 * /api/v1/admin/notifications/broadcast:
 *   post:
 *     tags:
 *       - Admin Notifications
 *     summary: Send a multi-channel broadcast (Push, Email, SMS)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title, body, channels, recipientType]
 *             properties:
 *               title:
 *                 type: string
 *               body:
 *                 type: string
 *               channels:
 *                 type: array
 *                 items:
 *                   type: string
 *                   enum: [push, email, sms]
 *               recipientType:
 *                 type: string
 *                 enum: [all, role, selected]
 *               targetRole:
 *                 type: string
 *               userIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       201:
 *         description: Notification broadcast successfully queued/sent
 */
router.post('/notifications/broadcast', (0, auth_middleware_1.checkPermission)('notifications.broadcast'), admin_controller_1.default.broadcastNotification);
/**
 * @openapi
 * /api/v1/admin/users:
 *   post:
 *     tags:
 *       - Admin User Management
 *     summary: Create a new platform user account
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password, role]
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               role:
 *                 type: string
 *               status:
 *                 type: string
 *     responses:
 *       201:
 *         description: User created
 */
router.post('/users', (0, auth_middleware_1.checkPermission)('users.create'), admin_controller_1.default.createUser);
/**
 * @openapi
 * /api/v1/admin/users/{id}:
 *   patch:
 *     tags:
 *       - Admin User Management
 *     summary: Update profile details or status of a user
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               role:
 *                 type: string
 *               status:
 *                 type: string
 *     responses:
 *       200:
 *         description: User updated
 *   delete:
 *     tags:
 *       - Admin User Management
 *     summary: Delete a user account permanently
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User deleted
 */
router.patch('/users/:id', (0, auth_middleware_1.checkPermission)('users.update'), admin_controller_1.default.updateUser);
router.delete('/users/:id', (0, auth_middleware_1.checkPermission)('users.delete'), admin_controller_1.default.deleteUser);
/**
 * @openapi
 * /api/v1/admin/account-deletion-requests:
 *   get:
 *     tags:
 *       - Admin User Management
 *     summary: Get all user account deletion requests
 *     description: Retrieve all pending and historical account deletion requests submitted by users with their reasons, feedback, and 24h scheduled wipe timestamps.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, processing, completed, cancelled]
 *         description: Optional status filter.
 *     responses:
 *       200:
 *         description: List of account deletion requests returned successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 results:
 *                   type: integer
 *                   example: 1
 *                 data:
 *                   type: object
 *                   properties:
 *                     requests:
 *                       type: array
 *                       items:
 *                         type: object
 */
router.get('/account-deletion-requests', (0, auth_middleware_1.checkPermission)('users.view'), admin_controller_1.default.getAccountDeletionRequests);
/**
 * @openapi
 * /api/v1/admin/account-deletion-requests/{id}:
 *   get:
 *     tags:
 *       - Admin
 *     summary: Get a single account deletion request (includes retained user record)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Deletion request returned
 *       404:
 *         description: Deletion request not found
 */
router.get('/account-deletion-requests/:id', (0, auth_middleware_1.checkPermission)('users.view'), admin_controller_1.default.getAccountDeletionRequest);
/**
 * @openapi
 * /api/v1/admin/account-deletion-requests/{id}:
 *   patch:
 *     tags:
 *       - Admin
 *     summary: Update an account deletion request status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [pending, processing, completed, cancelled]
 *               adminNotes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Deletion request updated
 *       404:
 *         description: Deletion request not found
 */
router.patch('/account-deletion-requests/:id', (0, auth_middleware_1.checkPermission)('users.view'), admin_controller_1.default.updateAccountDeletionRequestStatus);
/**
 * @openapi
 * /api/v1/admin/roles-permissions:
 *   get:
 *     tags:
 *       - Admin Roles
 *     summary: Get all roles & permissions matrix configs
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Matrix list returned
 */
router.get('/roles-permissions', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.getRolesPermissions);
/**
 * @openapi
 * /api/v1/admin/roles-permissions:
 *   post:
 *     tags:
 *       - Admin Roles
 *     summary: Create a new custom role with access permissions
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [roleName]
 *             properties:
 *               roleName:
 *                 type: string
 *               permissions:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       201:
 *         description: Role config successfully created
 */
router.post('/roles-permissions', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.createRolePermissions);
/**
 * @openapi
 * /api/v1/admin/roles-permissions/{id}:
 *   patch:
 *     tags:
 *       - Admin Roles
 *     summary: Update access permissions list for a role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [permissions]
 *             properties:
 *               permissions:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Permissions updated
 */
router.patch('/roles-permissions/:id', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.updateRolePermissions);
/**
 * @openapi
 * /api/v1/admin/roles-permissions/{id}:
 *   delete:
 *     tags:
 *       - Admin Roles
 *     summary: Delete a role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Role deleted
 */
router.delete('/roles-permissions/:id', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.deleteRolePermissions);
/**
 * @openapi
 * /api/v1/admin/audit-logs:
 *   get:
 *     tags:
 *       - Admin Audits
 *     summary: Retrieve admin audit log events history
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Audit logs list returned
 */
router.get('/audit-logs', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.getAuditLogs);
/**
 * @openapi
 * /api/v1/admin/system-logs:
 *   get:
 *     tags:
 *       - Admin Audits
 *     summary: Retrieve system diagnostic crash and event logs
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: System logs returned
 */
router.get('/system-logs', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.getSystemLogs);
/**
 * @openapi
 * /api/v1/admin/referrals:
 *   get:
 *     tags:
 *       - Admin Referrals
 *     summary: Retrieve referral statistics and lists of referred users
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Referral tree and top referrer leaderboards returned
 */
router.get('/referrals', (0, auth_middleware_1.checkPermission)('analytics.view'), admin_controller_1.default.getAllReferrals);
// Referrals & Field Marketers
router.get('/referrals/marketers', (0, auth_middleware_1.checkPermission)('analytics.view', 'users.read'), referral_controller_1.default.listMarketers);
router.post('/referrals/marketers', (0, auth_middleware_1.checkPermission)('analytics.view', 'users.create', 'users.update'), referral_controller_1.default.createMarketer);
router.patch('/referrals/marketers/:id', (0, auth_middleware_1.checkPermission)('analytics.view', 'users.update'), referral_controller_1.default.updateMarketer);
router.patch('/referrals/marketers/:id/toggle', (0, auth_middleware_1.checkPermission)('analytics.view', 'users.update'), referral_controller_1.default.toggleMarketer);
router.get('/referrals/registrations', (0, auth_middleware_1.checkPermission)('analytics.view', 'users.read'), referral_controller_1.default.listRegistrations);
router.patch('/referrals/registrations/:id/status', (0, auth_middleware_1.checkPermission)('analytics.view', 'payouts.manage', 'users.update'), referral_controller_1.default.updatePaymentStatus);
router.patch('/referrals/registrations/:id/attribution', (0, auth_middleware_1.checkPermission)('analytics.view', 'payouts.manage', 'users.update'), referral_controller_1.default.correctAttribution);
router.get('/referrals/rates', (0, auth_middleware_1.checkPermission)('analytics.view'), referral_controller_1.default.getRates);
router.put('/referrals/rates', (0, auth_middleware_1.checkPermission)('analytics.view'), referral_controller_1.default.updateRates);
router.get('/referrals/export', (0, auth_middleware_1.checkPermission)('analytics.view', 'payouts.manage'), referral_controller_1.default.exportReferrals);
// Home Chef applications
router.get('/home-chef/applications', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.approve', 'users.read'), homeChef_controller_1.default.listApplications);
router.get('/home-chef/applications/:id', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.approve', 'users.read'), homeChef_controller_1.default.getApplication);
router.patch('/home-chef/applications/:id/status', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.approve'), homeChef_controller_1.default.updateApplicationStatus);
router.post('/home-chef/applications/:id/approve', (0, auth_middleware_1.checkPermission)('restaurants.crud', 'restaurants.approve'), homeChef_controller_1.default.approveAndCreateOutlet);
// Accounting summary
router.get('/accounting/summary', (0, auth_middleware_1.checkPermission)('analytics.view', 'payouts.manage'), accounting_controller_1.default.getSummary);
router.get('/accounting/export', (0, auth_middleware_1.checkPermission)('analytics.view', 'payouts.manage'), accounting_controller_1.default.exportSummary);
// Reviews
/**
 * @openapi
 * /api/v1/admin/reviews:
 *   get:
 *     tags:
 *       - Admin Reviews
 *     summary: Get all reviews
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of reviews
 */
router.get('/reviews', (0, auth_middleware_1.checkPermission)('users.read', 'restaurants.crud'), admin_controller_1.default.getAllReviews);
/**
 * @openapi
 * /api/v1/admin/reviews/{id}:
 *   get:
 *     tags:
 *       - Admin Reviews
 *     summary: Get review by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Review details
 */
router.get('/reviews/:id', (0, auth_middleware_1.checkPermission)('users.read'), admin_controller_1.default.getReviewById);
/**
 * @openapi
 * /api/v1/admin/reviews/{id}:
 *   delete:
 *     tags:
 *       - Admin Reviews
 *     summary: Delete a review
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Review deleted
 */
router.delete('/reviews/:id', (0, auth_middleware_1.checkPermission)('users.delete'), admin_controller_1.default.deleteReview);
// Platform Settings
/**
 * @openapi
 * /api/v1/admin/settings:
 *   get:
 *     tags:
 *       - Admin Settings
 *     summary: Get platform settings
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Settings details
 */
router.get('/settings', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.getSettings);
/**
 * @openapi
 * /api/v1/admin/settings:
 *   patch:
 *     tags:
 *       - Admin Settings
 *     summary: Update platform settings
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Settings updated
 */
router.patch('/settings', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.updateSettings);
router.post('/settings/reset-fees', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.resetAllFees);
const landingHeroPngUpload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (file.mimetype === 'image/png' && file.originalname.toLowerCase().endsWith('.png')) {
            cb(null, true);
        }
        else {
            cb(new Error('Only PNG images are allowed for the landing hero.'));
        }
    },
});
/**
 * @openapi
 * /api/v1/admin/landing-hero/upload:
 *   post:
 *     tags:
 *       - Admin Settings
 *     summary: Upload PNG image for landing page hero
 *     description: Accepts a PNG image file only and sets it as the active landing page hero image override.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [image]
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Landing hero PNG uploaded and saved
 *       400:
 *         description: Invalid or non-PNG file provided
 */
router.post('/landing-hero/upload', (0, auth_middleware_1.checkPermission)(), landingHeroPngUpload.single('image'), admin_controller_1.default.uploadLandingHeroImage);
/**
 * @openapi
 * /api/v1/admin/runtime-config:
 *   patch:
 *     tags:
 *       - Admin Settings
 *     summary: Switch global backend API environment
 *     description: Updates the active backend environment (production cPanel vs development Render) served to all web and mobile clients via /api/v1/runtime-config.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [activeBackendEnv]
 *             properties:
 *               activeBackendEnv:
 *                 type: string
 *                 enum: [production, development]
 *               productionApiUrl:
 *                 type: string
 *               developmentApiUrl:
 *                 type: string
 *     responses:
 *       200:
 *         description: Global backend environment updated successfully
 *       400:
 *         description: Invalid activeBackendEnv value
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin privileges required
 */
router.patch('/runtime-config', (0, auth_middleware_1.checkPermission)(), admin_controller_1.default.updateRuntimeConfig);
// Founding Partners Programme controls
router.get('/restaurants/:id/founding-partner', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), (0, auth_middleware_1.checkPermission)('restaurants.crud'), foundingPartner_controller_1.default.getStatus);
router.post('/restaurants/:id/founding-partner/activate', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), (0, auth_middleware_1.checkPermission)('restaurants.crud'), foundingPartner_controller_1.default.activate);
router.post('/restaurants/:id/founding-partner/extend', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), (0, auth_middleware_1.checkPermission)('restaurants.crud'), foundingPartner_controller_1.default.extend);
router.post('/restaurants/:id/founding-partner/end', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), (0, auth_middleware_1.checkPermission)('restaurants.crud'), foundingPartner_controller_1.default.end);
exports.default = router;
