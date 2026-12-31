import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import adminController from '../controllers/admin.controller';
import referralController from '../controllers/referral.controller';
import homeChefController from '../controllers/homeChef.controller';
import accountingController from '../controllers/accounting.controller';
import foundingPartnerController from '../controllers/foundingPartner.controller';
import promoBannerController from '../controllers/promoBanner.controller';
import { upload } from '../utils/upload';
import { protect, restrictTo, checkPermission } from '../middleware/auth.middleware';
import { UserRole } from '../models/user.model';

const router = Router();

const adminAuthLimiter = rateLimit({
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
router.post('/auth/login', adminAuthLimiter, adminController.adminLogin);


// Enforce auth & restrict all endpoints to platform Admins and Staff members
router.use(protect);
router.use(restrictTo(UserRole.ADMIN, UserRole.STAFF));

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
router.post('/auth/reset-password', adminAuthLimiter, adminController.adminResetPassword);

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
router.post('/auth/refresh-token', adminController.refreshAdminToken);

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
router.post('/marketing/trigger-campaign', protect, restrictTo(UserRole.ADMIN), adminController.triggerPromotionalCampaign);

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
router.get('/platform-stats', adminController.getPlatformStats);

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
router.get('/export/:entity', checkPermission(), adminController.exportData);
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
router.get('/orders/export', checkPermission('orders.read'), adminController.exportData);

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
router.get('/users/export', checkPermission('users.read'), adminController.exportData);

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
router.get('/restaurants/export', checkPermission('restaurants.read'), adminController.exportData);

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
router.get('/outlets/export', checkPermission('restaurants.read'), adminController.exportData);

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
router.get('/transactions/export', checkPermission('transactions.read'), adminController.exportData);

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
router.get('/payments/export', checkPermission('transactions.read'), adminController.exportData);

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
router.get('/menu-items/export', checkPermission('restaurants.read'), adminController.exportData);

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
router.get('/audit-logs/export', checkPermission(), adminController.exportData);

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
router.get('/reviews/export', checkPermission('users.read'), adminController.exportData);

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
router.get('/users', checkPermission('users.read'), adminController.getAllUsers);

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
router.get('/users/:id', checkPermission('users.read'), adminController.getUserById);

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
router.post('/users/:id/status', checkPermission('users.suspend'), adminController.updateUserStatus);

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
router.get('/restaurants', checkPermission('restaurants.crud', 'restaurants.approve'), adminController.getAllRestaurants);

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
router.get('/orders', checkPermission('orders.read', 'orders.dispatch', 'orders.accept'), adminController.getAllOrders);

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
router.post('/restaurants/:id/status', checkPermission('restaurants.approve', 'restaurants.suspend'), adminController.updateRestaurantStatus);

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
router.put('/restaurants/:id/top-spot', checkPermission('restaurants.crud', 'restaurants.approve'), adminController.updateTopSpot);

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
router.get('/restaurants/:id', checkPermission('restaurants.crud'), adminController.getRestaurantById);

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
router.patch(
  '/restaurants/:id',
  checkPermission('restaurants.crud'),
  upload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
    { name: 'ownerImage', maxCount: 1 },
  ]),
  adminController.updateRestaurantDetails
);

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
router.get('/restaurants/:id/orders', checkPermission('orders.read'), adminController.getRestaurantOrders);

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

router.post('/restaurants/manual-signup', checkPermission('restaurants.crud', 'restaurants.onboard'), upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'cover', maxCount: 1 }]), adminController.manuallyCreateRestaurant);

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
router.get('/orders/:id', checkPermission('orders.read'), adminController.getOrderById);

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
router.patch('/orders/:id/status', checkPermission('orders.accept', 'orders.dispatch'), adminController.updateOrderStatus);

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
router.get('/menu-items', checkPermission('restaurants.crud', 'restaurants.onboard'), adminController.getAllMenuItems);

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


router.get('/menu-items/:id', checkPermission('restaurants.crud', 'restaurants.onboard'), adminController.getMenuItemById);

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
router.post('/menu-items', checkPermission('restaurants.crud', 'restaurants.onboard'), upload.single('image'), adminController.createMenuItem);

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
router.patch('/menu-items/:id', checkPermission('restaurants.crud', 'restaurants.onboard'), upload.single('image'), adminController.updateMenuItem);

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
router.delete('/menu-items/:id', checkPermission('restaurants.crud'), adminController.deleteMenuItem);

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
router.get('/bookings', checkPermission('orders.read'), adminController.getAllBookings);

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
router.get('/bookings/:id', checkPermission('orders.read'), adminController.getBookingById);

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
router.patch('/bookings/:id/status', checkPermission('orders.accept'), adminController.updateBookingStatus);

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
router.get('/transactions', checkPermission('payouts.manage'), adminController.getAllTransactions);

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
router.get('/transactions/:id', checkPermission('payouts.manage'), adminController.getTransactionById);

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
router.patch('/transactions/:id/status', checkPermission('payouts.manage'), adminController.updateTransactionStatus);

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
router.get('/promos', checkPermission('promo.manage'), adminController.getAllPromos);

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
router.post('/promos', checkPermission('promo.manage'), adminController.createPromo);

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
router.patch('/promos/:id/status', checkPermission('promo.manage'), adminController.updatePromoStatus);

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
router.delete('/promos/:id', checkPermission('promo.manage'), adminController.deletePromo);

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
router.get('/promos/banner', checkPermission('promo.manage'), promoBannerController.getAdminBanner);
router.put('/promos/banner', checkPermission('promo.manage'), promoBannerController.updateBanner);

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
router.get('/notifications', checkPermission('notifications.broadcast'), adminController.getAllNotifications);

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
router.post('/notifications/broadcast', checkPermission('notifications.broadcast'), adminController.broadcastNotification);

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
router.post('/users', checkPermission('users.create'), adminController.createUser);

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
router.patch('/users/:id', checkPermission('users.update'), adminController.updateUser);
router.delete('/users/:id', checkPermission('users.delete'), adminController.deleteUser);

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
router.get('/account-deletion-requests', checkPermission('users.view'), adminController.getAccountDeletionRequests);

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
router.get('/account-deletion-requests/:id', checkPermission('users.view'), adminController.getAccountDeletionRequest);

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
router.patch('/account-deletion-requests/:id', checkPermission('users.view'), adminController.updateAccountDeletionRequestStatus);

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
router.get('/roles-permissions', checkPermission(), adminController.getRolesPermissions);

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
router.post('/roles-permissions', checkPermission(), adminController.createRolePermissions);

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
router.patch('/roles-permissions/:id', checkPermission(), adminController.updateRolePermissions);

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
router.delete('/roles-permissions/:id', checkPermission(), adminController.deleteRolePermissions);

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
router.get('/audit-logs', checkPermission(), adminController.getAuditLogs);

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
router.get('/system-logs', checkPermission(), adminController.getSystemLogs);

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
router.get('/referrals', checkPermission('analytics.view'), adminController.getAllReferrals);

// Referrals & Field Marketers
router.get('/referrals/marketers', checkPermission('analytics.view', 'users.read'), referralController.listMarketers);
router.post('/referrals/marketers', checkPermission('analytics.view', 'users.create', 'users.update'), referralController.createMarketer);
router.patch('/referrals/marketers/:id', checkPermission('analytics.view', 'users.update'), referralController.updateMarketer);
router.patch('/referrals/marketers/:id/toggle', checkPermission('analytics.view', 'users.update'), referralController.toggleMarketer);
router.get('/referrals/registrations', checkPermission('analytics.view', 'users.read'), referralController.listRegistrations);
router.patch('/referrals/registrations/:id/status', checkPermission('analytics.view', 'payouts.manage', 'users.update'), referralController.updatePaymentStatus);
router.patch('/referrals/registrations/:id/attribution', checkPermission('analytics.view', 'payouts.manage', 'users.update'), referralController.correctAttribution);
router.get('/referrals/rates', checkPermission('analytics.view'), referralController.getRates);
router.put('/referrals/rates', checkPermission('analytics.view'), referralController.updateRates);
router.get('/referrals/export', checkPermission('analytics.view', 'payouts.manage'), referralController.exportReferrals);

// Home Chef applications
router.get('/home-chef/applications', checkPermission('restaurants.crud', 'restaurants.approve', 'users.read'), homeChefController.listApplications);
router.get('/home-chef/applications/:id', checkPermission('restaurants.crud', 'restaurants.approve', 'users.read'), homeChefController.getApplication);
router.patch('/home-chef/applications/:id/status', checkPermission('restaurants.crud', 'restaurants.approve'), homeChefController.updateApplicationStatus);
router.post('/home-chef/applications/:id/approve', checkPermission('restaurants.crud', 'restaurants.approve'), homeChefController.approveAndCreateOutlet);

// Accounting summary
router.get('/accounting/summary', checkPermission('analytics.view', 'payouts.manage'), accountingController.getSummary);
router.get('/accounting/export', checkPermission('analytics.view', 'payouts.manage'), accountingController.exportSummary);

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
router.get('/reviews', checkPermission('users.read', 'restaurants.crud'), adminController.getAllReviews);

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
router.get('/reviews/:id', checkPermission('users.read'), adminController.getReviewById);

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
router.delete('/reviews/:id', checkPermission('users.delete'), adminController.deleteReview);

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
router.get('/settings', checkPermission(), adminController.getSettings);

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
router.patch('/settings', checkPermission(), adminController.updateSettings);
router.post('/settings/reset-fees', checkPermission(), adminController.resetAllFees);

const landingHeroPngUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'image/png' && file.originalname.toLowerCase().endsWith('.png')) {
      cb(null, true);
    } else {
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
router.post(
  '/landing-hero/upload',
  checkPermission(),
  landingHeroPngUpload.single('image'),
  adminController.uploadLandingHeroImage
);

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
router.patch(
  '/runtime-config',
  checkPermission(),
  adminController.updateRuntimeConfig
);

// Founding Partners Programme controls
router.get(
  '/restaurants/:id/founding-partner',
  protect,
  restrictTo(UserRole.ADMIN),
  checkPermission('restaurants.crud'),
  foundingPartnerController.getStatus
);
router.post(
  '/restaurants/:id/founding-partner/activate',
  protect,
  restrictTo(UserRole.ADMIN),
  checkPermission('restaurants.crud'),
  foundingPartnerController.activate
);
router.post(
  '/restaurants/:id/founding-partner/extend',
  protect,
  restrictTo(UserRole.ADMIN),
  checkPermission('restaurants.crud'),
  foundingPartnerController.extend
);
router.post(
  '/restaurants/:id/founding-partner/end',
  protect,
  restrictTo(UserRole.ADMIN),
  checkPermission('restaurants.crud'),
  foundingPartnerController.end
);

export default router;
