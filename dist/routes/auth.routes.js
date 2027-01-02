"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_controller_1 = __importDefault(require("../controllers/auth.controller"));
const rateLimiter_1 = require("../middleware/rateLimiter");
const router = (0, express_1.Router)();
// Specialized Signup Routes
/**
 * @openapi
 * /api/v1/auth/signup/user:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Signup as Customer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phoneNumber, password]
 *             properties:
 *               phoneNumber:
 *                 type: string
 *               password:
 *                 type: string
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               referralCode:
 *                 type: string
 *               country:
 *                 type: string
 *                 example: Nigeria
 *               countryCode:
 *                 type: string
 *                 example: NG
 *               isNigeria:
 *                 type: boolean
 *                 example: true
 *               isItaly:
 *                 type: boolean
 *                 example: false
 *               isUk:
 *                 type: boolean
 *                 example: false
 *     responses:
 *       201:
 *         description: Account created, verification OTP sent.
 */
router.post('/signup/user', rateLimiter_1.authLimiter, auth_controller_1.default.signupUser);
/**
 * @openapi
 * /api/v1/auth/signup/courier:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Signup as Courier (Rider)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phoneNumber, password, vehicleType, licenseNumber]
 *             properties:
 *               phoneNumber:
 *                 type: string
 *               password:
 *                 type: string
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               referralCode:
 *                 type: string
 *               vehicleType:
 *                 type: string
 *               licenseNumber:
 *                 type: string
 *     responses:
 *       201:
 *         description: Courier account created.
 */
router.post('/signup/courier', rateLimiter_1.authLimiter, auth_controller_1.default.signupCourier);
/**
 * @openapi
 * /api/v1/auth/rider/register:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Register a new delivery courier (Rider)
 *     description: Initiates courier onboarding registration with contact information, vehicle type, and credentials.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phoneNumber, password, vehicleType]
 *             properties:
 *               phoneNumber:
 *                 type: string
 *               password:
 *                 type: string
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               vehicleType:
 *                 type: string
 *               vehicleNumber:
 *                 type: string
 *     responses:
 *       200:
 *         description: Courier registration initiated, verification OTP sent.
 *       400:
 *         description: Invalid or duplicate courier details.
 */
router.post('/rider/register', rateLimiter_1.authLimiter, auth_controller_1.default.signupCourier);
/**
 * @openapi
 * /api/v1/auth/signup/vendor:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Signup as Vendor (Outlet Owner)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phoneNumber, password, restaurantName, address, businessType]
 *             properties:
 *               phoneNumber:
 *                 type: string
 *               password:
 *                 type: string
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               referralCode:
 *                 type: string
 *               restaurantName:
 *                 type: string
 *               address:
 *                 type: string
 *               businessType:
 *                 type: string
 *     responses:
 *       201:
 *         description: Vendor account created.
 */
router.post('/signup/vendor', rateLimiter_1.authLimiter, auth_controller_1.default.signupVendor);
// Verification Routes
/**
 * @openapi
 * /api/v1/auth/verify-otp:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Verify Account with OTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [otp]
 *             properties:
 *               email:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               otp:
 *                 type: string
 *     responses:
 *       200:
 *         description: Account verified.
 */
router.post('/verify-otp', rateLimiter_1.otpLimiter, auth_controller_1.default.verifyOTP);
/**
 * @openapi
 * /api/v1/auth/resend-otp:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Resend OTP Verification Code
 *     description: Resends a 6-digit OTP verification code via WhatsApp or Email.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *     responses:
 *       200:
 *         description: Verification OTP code resent.
 *       400:
 *         description: Missing identifier parameters.
 */
router.post('/resend-otp', rateLimiter_1.otpLimiter, auth_controller_1.default.resendOTP);
// Shared Routes
/**
 * @openapi
 * /api/v1/auth/login:
 *   post:
 *     tags:
 *       - Auth
 *     summary: User Login
 *     description: Authenticate user and return a JWT token.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [password]
 *             properties:
 *               email:
 *                 type: string
 *                 example: user@example.com
 *               phoneNumber:
 *                 type: string
 *                 example: "08012345678"
 *               password:
 *                 type: string
 *                 example: password123
 *               role:
 *                 type: string
 *                 enum: [customer, vendor, rider, admin]
 *                 description: Expected user role to prevent cross-portal access
 *                 example: customer
 *               deviceId:
 *                 type: string
 *                 description: Unique client device ID for security verification
 *                 example: "dev-a8b2-44c1"
 *               deviceName:
 *                 type: string
 *                 description: Name or platform of device (e.g. iPhone 15, Pixel 8)
 *                 example: "iPhone 15 Pro"
 *     responses:
 *       200:
 *         description: Login successful
 *       401:
 *         description: Incorrect credentials
 *       403:
 *         description: Forbidden - Role mismatch (e.g. Vendor trying to access Customer app)
 */
router.post('/login', rateLimiter_1.authLimiter, auth_controller_1.default.login);
/**
 * @openapi
 * /api/v1/auth/forgot-password:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Request Password Reset OTP
 *     description: Sends an OTP to the user's email or phone number for password reset. Supports strict portal role enforcement (e.g. vendor, customer).
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               role:
 *                 type: string
 *                 description: Optional role filter to verify account type (e.g. vendor, customer)
 *     responses:
 *       200:
 *         description: OTP sent successfully
 *       400:
 *         description: Missing identifier
 *       403:
 *         description: Account role mismatch (e.g. partner email entered in customer modal, or customer email entered in partner portal)
 *       404:
 *         description: User not found
 */
router.post('/forgot-password', rateLimiter_1.authLimiter, auth_controller_1.default.forgotPassword);
/**
 * @openapi
 * /api/v1/auth/reset-password:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Reset Password using OTP
 *     description: Resets the user's password using the OTP sent to their email or phone.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [otp, newPassword]
 *             properties:
 *               email:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               role:
 *                 type: string
 *                 description: Optional role filter to verify account type
 *               otp:
 *                 type: string
 *               newPassword:
 *                 type: string
 *     responses:
 *       200:
 *         description: Password reset successful
 *       400:
 *         description: Invalid or expired OTP code or missing fields
 *       403:
 *         description: Account role mismatch
 *       404:
 *         description: User not found
 */
router.post('/reset-password', rateLimiter_1.authLimiter, auth_controller_1.default.resetPassword);
/**
 * @openapi
 * /api/v1/auth/google:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Google Social Login
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token:
 *                 type: string
 *                 description: Google ID Token
 *               role:
 *                 type: string
 *                 enum: [customer, vendor, rider]
 *     responses:
 *       200:
 *         description: Social login successful.
 */
router.post('/google', auth_controller_1.default.googleLogin);
/**
 * @openapi
 * /api/v1/auth/social:
 *   post:
 *     tags:
 *       - Auth
 *     summary: General Social Login (Google / Apple)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token:
 *                 type: string
 *                 description: Social ID or access token
 *               type:
 *                 type: string
 *                 enum: [google, apple]
 *                 default: google
 *               role:
 *                 type: string
 *                 enum: [customer, vendor, rider]
 *     responses:
 *       200:
 *         description: Social login successful.
 */
router.post('/social', (req, res, next) => {
    if (req.body.type === 'apple') {
        return auth_controller_1.default.appleLogin(req, res, next);
    }
    return auth_controller_1.default.googleLogin(req, res, next);
});
/**
 * @openapi
 * /api/v1/auth/apple:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Apple Social Login
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token:
 *                 type: string
 *                 description: Apple ID Token
 *               role:
 *                 type: string
 *                 enum: [customer, vendor, rider]
 *     responses:
 *       200:
 *         description: Social login successful.
 */
router.post('/apple', auth_controller_1.default.appleLogin);
/**
 * @openapi
 * /api/v1/auth/apple/start:
 *   get:
 *     tags:
 *       - Auth
 *     summary: Initiate Apple OAuth Web Flow (for Android and Web)
 *     description: Redirects user to Apple's OAuth 2.0 authorization endpoint to authenticate with Apple ID.
 *     parameters:
 *       - in: query
 *         name: role
 *         schema:
 *           type: string
 *           enum: [customer, vendor, rider]
 *           default: customer
 *         description: Role of the authenticating user
 *       - in: query
 *         name: redirect_uri
 *         schema:
 *           type: string
 *         description: App deep link callback scheme (e.g. go-eat://apple-auth)
 *     responses:
 *       302:
 *         description: Redirects to Apple ID login page
 */
router.get('/apple/start', auth_controller_1.default.appleAuthStart);
/**
 * @openapi
 * /api/v1/auth/apple/callback:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Apple OAuth Web Callback
 *     description: Receives Apple's form_post payload containing id_token, code, and user profile data, then redirects to the mobile app deep link.
 *     requestBody:
 *       required: false
 *       content:
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             properties:
 *               id_token:
 *                 type: string
 *                 description: Apple ID Token
 *               code:
 *                 type: string
 *                 description: Apple Authorization Code
 *               state:
 *                 type: string
 *                 description: Encoded state string
 *               user:
 *                 type: string
 *                 description: JSON string of user object containing name and email
 *     responses:
 *       200:
 *         description: Returns HTML that redirects to the app deep link scheme
 *       302:
 *         description: Redirects to the mobile app deep link scheme
 */
router.post('/apple/callback', auth_controller_1.default.appleCallback);
router.get('/apple/callback', auth_controller_1.default.appleCallback);
// Protected Profile Routes
const auth_middleware_1 = require("../middleware/auth.middleware");
router.use(auth_middleware_1.protect);
/**
 * @openapi
 * /api/v1/auth/me:
 *   get:
 *     tags:
 *       - User Profile
 *     summary: Get Logged-in User Profile
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile returned.
 */
router.get('/me', auth_controller_1.default.getMe);
/**
 * @openapi
 * /api/v1/auth/update-me:
 *   patch:
 *     tags:
 *       - User Profile
 *     summary: Update Current User Profile
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               phoneNumber:
 *                 type: string
 *               notificationsEnabled:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Profile updated.
 */
router.patch('/update-me', auth_controller_1.default.updateMe);
/**
 * @openapi
 * /api/v1/auth/complete-profile:
 *   post:
 *     tags:
 *       - User Profile
 *     summary: Complete User Profile
 *     description: Allows user to set their fullname (name) and email address after phone registration, and triggers email verification.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 example: Immanuel John
 *               email:
 *                 type: string
 *                 example: user@example.com
 *     responses:
 *       200:
 *         description: Profile successfully completed / email OTP sent.
 */
router.post('/complete-profile', auth_controller_1.default.completeProfile);
/**
 * @openapi
 * /api/v1/auth/change-password:
 *   patch:
 *     tags:
 *       - Security
 *     summary: Change Password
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
 *               newPassword:
 *                 type: string
 *     responses:
 *       200:
 *         description: Password changed.
 */
router.patch('/change-password', auth_controller_1.default.changePassword);
router.post('/logout', auth_controller_1.default.logout);
exports.default = router;
