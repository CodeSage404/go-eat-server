"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const sanitize_middleware_1 = __importDefault(require("./middleware/sanitize.middleware"));
const rateLimiter_1 = require("./middleware/rateLimiter");
const http_1 = __importDefault(require("http"));
const socket_io_1 = require("socket.io");
const dotenv_1 = __importDefault(require("dotenv"));
const redis_1 = __importDefault(require("./config/redis"));
const db_1 = __importDefault(require("./config/db"));
const logger_1 = __importDefault(require("./utils/logger"));
const mongoose_1 = __importDefault(require("mongoose"));
const setting_model_1 = __importDefault(require("./models/setting.model"));
const io_1 = require("./io");
const birthday_service_1 = __importDefault(require("./services/birthday.service"));
const auth_routes_1 = __importDefault(require("./routes/auth.routes"));
const restaurant_routes_1 = __importDefault(require("./routes/restaurant.routes"));
const menu_routes_1 = __importDefault(require("./routes/menu.routes"));
const order_routes_1 = __importDefault(require("./routes/order.routes"));
const user_routes_1 = __importDefault(require("./routes/user.routes"));
const review_routes_1 = __importDefault(require("./routes/review.routes"));
const search_routes_1 = __importDefault(require("./routes/search.routes"));
const payment_routes_1 = __importDefault(require("./routes/payment.routes"));
const promo_routes_1 = __importDefault(require("./routes/promo.routes"));
const analytics_routes_1 = __importDefault(require("./routes/analytics.routes"));
const support_routes_1 = __importDefault(require("./routes/support.routes"));
const upload_routes_1 = __importDefault(require("./routes/upload.routes"));
const upload_1 = require("./utils/upload");
const wallet_routes_1 = __importDefault(require("./routes/wallet.routes"));
const admin_routes_1 = __importDefault(require("./routes/admin.routes"));
const foundingPartner_routes_1 = __importDefault(require("./routes/foundingPartner.routes"));
const location_routes_1 = __importDefault(require("./routes/location.routes"));
const category_routes_1 = __importDefault(require("./routes/category.routes"));
const food_item_routes_1 = __importDefault(require("./routes/food-item.routes"));
const cookie_routes_1 = __importDefault(require("./routes/cookie.routes"));
const cart_routes_1 = __importDefault(require("./routes/cart.routes"));
const onboarding_routes_1 = __importDefault(require("./routes/onboarding.routes"));
const document_routes_1 = __importDefault(require("./routes/document.routes"));
const staff_routes_1 = __importDefault(require("./routes/staff.routes"));
const notification_routes_1 = __importDefault(require("./routes/notification.routes"));
const activity_routes_1 = __importDefault(require("./routes/activity.routes"));
const voice_routes_1 = __importDefault(require("./routes/voice.routes"));
const zego_routes_1 = __importDefault(require("./routes/zego.routes"));
const rider_verification_routes_1 = __importDefault(require("./routes/rider-verification.routes"));
const partnerApplication_routes_1 = __importDefault(require("./routes/partnerApplication.routes"));
const incident_routes_1 = __importDefault(require("./routes/incident.routes"));
const customMealRequest_routes_1 = __importDefault(require("./routes/customMealRequest.routes"));
const job_routes_1 = __importDefault(require("./routes/job.routes"));
const subscription_routes_1 = __importDefault(require("./routes/subscription.routes"));
const securityReport_routes_1 = __importDefault(require("./routes/securityReport.routes"));
const catalogImport_routes_1 = __importDefault(require("./routes/catalogImport.routes"));
const legalDocument_routes_1 = __importDefault(require("./routes/legalDocument.routes"));
const stuart_routes_1 = __importDefault(require("./routes/stuart.routes"));
const referral_routes_1 = __importDefault(require("./routes/referral.routes"));
const homeChef_routes_1 = __importDefault(require("./routes/homeChef.routes"));
const blog_routes_1 = __importDefault(require("./routes/blog.routes"));
const activity_service_1 = __importDefault(require("./services/activity.service"));
const foundingPartner_service_1 = __importDefault(require("./services/foundingPartner.service"));
const marketing_service_1 = __importDefault(require("./services/marketing.service"));
const accountDeletion_service_1 = __importDefault(require("./services/accountDeletion.service"));
const keepAlive_1 = require("./utils/keepAlive");
const swagger_ui_express_1 = __importDefault(require("swagger-ui-express"));
const swagger_1 = require("./config/swagger");
dotenv_1.default.config();
class App {
    constructor() {
        this.app = (0, express_1.default)();
        this.server = http_1.default.createServer(this.app);
        const defaultAllowedOrigins = [
            // Apple posts the Sign in with Apple callback (response_mode=form_post) from this origin
            'https://appleid.apple.com',
            'https://goeatone.com',
            'https://www.goeatone.com',
            'https://api.goeatone.com',
            'https://go-eat-webapp.vercel.app',
            'https://go-eat-admin.vercel.app',
            'https://goeat.ng',
            'https://admin.goeat.ng',
            'https://vendor.goeat.ng',
            'http://localhost:3000',
            'http://localhost:8081',
            'http://localhost:19006',
            'http://localhost:5173',
        ];
        const allowedOrigins = process.env.ALLOWED_ORIGINS
            ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim())
            : defaultAllowedOrigins;
        const isOriginAllowed = (origin) => {
            // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
            if (!origin)
                return true;
            // Sign in with Apple posts its form_post callback from appleid.apple.com.
            // Always allow it, even when ALLOWED_ORIGINS overrides the defaults.
            if (origin === 'https://appleid.apple.com') {
                return true;
            }
            if (allowedOrigins.includes(origin)) {
                return true;
            }
            // Allow production goeatone.com domains & vercel.app previews
            if (/^https:\/\/([a-zA-Z0-9-]+\.)*goeatone\.com$/.test(origin) ||
                /^https:\/\/go-eat-[a-zA-Z0-9-]+\.vercel\.app$/.test(origin)) {
                return true;
            }
            // Allow localhost in non-production environments
            if (process.env.NODE_ENV !== 'production') {
                if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
                    return true;
                }
            }
            return false;
        };
        this.io = new socket_io_1.Server(this.server, {
            cors: {
                origin: (origin, callback) => {
                    if (isOriginAllowed(origin)) {
                        return callback(null, true);
                    }
                    return callback(new Error('Blocked by CORS policy'), false);
                },
                methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
                credentials: true,
            },
        });
        this.config(isOriginAllowed);
        this.database();
        this.routes();
        this.sockets();
        this.handleErrors();
        activity_service_1.default.startInactivityCron();
        foundingPartner_service_1.default.startExpiryCron();
        marketing_service_1.default.startCampaignCron();
        accountDeletion_service_1.default.startDeletionCron();
    }
    database() {
        (0, db_1.default)();
    }
    config(isOriginAllowed) {
        // Trust reverse proxy headers (e.g. Render, Cloudflare, load balancers)
        this.app.set('trust proxy', 1);
        // Capture rawBody for cryptographic webhook signatures (Stripe, Paystack)
        this.app.use(express_1.default.json({
            limit: '10mb',
            verify: (req, _res, buf) => {
                req.rawBody = buf;
            },
        }));
        this.app.use(express_1.default.urlencoded({ extended: true, limit: '10mb' }));
        this.app.use(sanitize_middleware_1.default);
        this.app.use((0, cors_1.default)({
            origin: (origin, callback) => {
                if (!origin || isOriginAllowed(origin)) {
                    return callback(null, origin || true);
                }
                return callback(new Error('Blocked by CORS policy'));
            },
            credentials: true,
            methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'],
            allowedHeaders: [
                'Content-Type',
                'Authorization',
                'X-Requested-With',
                'Accept',
                'Origin',
                'x-country',
                'x-country-code',
                'x-region',
                'x-region-code',
                'x-latitude',
                'x-longitude',
                'x-platform',
                'x-device-id',
                'x-device-name',
                'x-expected-role',
                'stripe-signature',
                'x-paystack-signature',
                'verif-hash',
            ],
        }));
        this.app.use((0, helmet_1.default)());
        this.app.use((0, morgan_1.default)('dev'));
        // Secure static uploads serving against Stored XSS
        this.app.use('/uploads', (_req, res, next) => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
            // Uploaded assets are shown by the admin site and mobile apps on other origins.
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            next();
        }, express_1.default.static(upload_1.uploadDir));
        // Serve static email template assets (logos, badges, illustrations)
        const emailAssetsDir = fs_1.default.existsSync(path_1.default.join(__dirname, 'templates/assets'))
            ? path_1.default.join(__dirname, 'templates/assets')
            : path_1.default.join(__dirname, '../src/templates/assets');
        this.app.use('/email-assets', (_req, res, next) => {
            res.setHeader('Cache-Control', 'public, max-age=86400');
            next();
        }, express_1.default.static(emailAssetsDir));
    }
    routes() {
        // Health Check
        this.app.get('/api/health', (req, res) => {
            res.status(200).json({
                status: 'success',
                message: 'Welcome to Go-eat API',
                redis: redis_1.default.isOpen ? 'connected' : 'disconnected',
                mongodb: mongoose_1.default.connection.readyState === 1 ? 'connected' : 'disconnected',
                timestamp: new Date().toISOString()
            });
        });
        this.app.get('/api/v1/timer', (req, res) => {
            // 1 month (30 days) + 30 days = 60 days total countdown duration
            const totalDays = 60;
            const targetDate = new Date(Date.now() + totalDays * 24 * 60 * 60 * 1000).toISOString();
            res.status(200).json({
                success: true,
                data: {
                    totalDays,
                    targetDate,
                    serverTime: new Date().toISOString()
                }
            });
        });
        this.app.get('/api/v1/landing-hero', async (_req, res) => {
            const defaultImages = [
                { key: 'burger', label: 'Gourmet Burger', url: '/images/hero-burger.png' },
                { key: 'ramen', label: 'Signature Ramen', url: '/images/hero-ramen.png' },
                { key: 'pizza', label: 'Artisan Pizza', url: '/images/hero-pizza.png' },
                { key: 'spaghetti', label: 'Classic Spaghetti', url: '/images/hero-spaghetti.png' },
            ];
            try {
                const settings = await setting_model_1.default.findOne().lean();
                const cfg = settings?.landingHero || {};
                const hasCustomImages = Array.isArray(cfg.images) && cfg.images.length > 0;
                const images = hasCustomImages ? cfg.images : defaultImages;
                let days = 0;
                let minutes = 0;
                if (cfg.rotationIntervalDays !== undefined || cfg.rotationIntervalMinutes !== undefined) {
                    days = Math.max(0, Number(cfg.rotationIntervalDays || 0));
                    minutes = Math.max(0, Number(cfg.rotationIntervalMinutes || 0));
                }
                else {
                    const legacyVal = Math.max(1, Number(cfg.rotationIntervalValue ?? 14));
                    if (cfg.rotationIntervalUnit === 'minutes') {
                        minutes = legacyVal;
                    }
                    else {
                        days = legacyVal;
                    }
                }
                if (days === 0 && minutes === 0) {
                    const legacyVal = Math.max(1, Number(cfg.rotationIntervalValue ?? 14));
                    if (cfg.rotationIntervalUnit === 'minutes') {
                        minutes = legacyVal;
                    }
                    else {
                        days = legacyVal;
                    }
                }
                const totalIntervalMinutes = Math.max(1, days * 1440 + minutes);
                const unit = minutes > 0 && days === 0 ? 'minutes' : 'days';
                const value = unit === 'minutes' ? totalIntervalMinutes : Math.max(1, days);
                const intervalMs = totalIntervalMinutes * 60 * 1000;
                const startDate = cfg.rotationStartDate ? new Date(cfg.rotationStartDate) : new Date('2026-12-16T00:00:00.000Z');
                const elapsedMs = Math.max(0, Date.now() - startDate.getTime());
                const slotIndex = Math.floor(elapsedMs / intervalMs) % images.length;
                const scheduled = images[slotIndex] || defaultImages[0];
                const customOverrideUrl = cfg.customOverrideUrl || null;
                return res.status(200).json({
                    status: 'success',
                    data: {
                        activeUrl: customOverrideUrl || scheduled.url,
                        activeLabel: customOverrideUrl ? 'Custom Hero Dish' : scheduled.label,
                        isCustomOverride: Boolean(customOverrideUrl),
                        customOverrideUrl,
                        slotIndex,
                        rotationIntervalUnit: unit,
                        rotationIntervalValue: value,
                        rotationIntervalDays: days,
                        rotationIntervalMinutes: minutes,
                        rotationDays: days,
                        rotationMinutes: minutes,
                        totalIntervalMinutes,
                        usingDefaultImages: !hasCustomImages,
                        rotationStartDate: startDate.toISOString(),
                        images,
                    },
                });
            }
            catch {
                return res.status(200).json({
                    status: 'success',
                    data: {
                        activeUrl: defaultImages[0].url,
                        activeLabel: defaultImages[0].label,
                        isCustomOverride: false,
                        customOverrideUrl: null,
                        slotIndex: 0,
                        rotationIntervalUnit: 'days',
                        rotationIntervalValue: 14,
                        rotationIntervalDays: 14,
                        rotationIntervalMinutes: 0,
                        rotationDays: 14,
                        rotationMinutes: 0,
                        totalIntervalMinutes: 14 * 1440,
                        usingDefaultImages: true,
                        rotationStartDate: '2026-12-16T00:00:00.000Z',
                        images: defaultImages,
                    },
                });
            }
        });
        this.app.get('/api/v1/runtime-config', async (_req, res) => {
            const defaultProd = 'https://api.goeatone.com/api/v1';
            const defaultDev = 'https://api.goeatone.com/api/v1';
            res.setHeader('Cache-Control', 'no-store, max-age=0');
            try {
                const settings = await setting_model_1.default.findOne()
                    .select('activeBackendEnv productionApiUrl developmentApiUrl')
                    .lean();
                const activeBackendEnv = settings?.activeBackendEnv === 'development' ? 'development' : 'production';
                const productionApiUrl = String(settings?.productionApiUrl || defaultProd).replace(/\/$/, '');
                const developmentApiUrl = String(settings?.developmentApiUrl || defaultDev).replace(/\/$/, '');
                const activeApiUrl = activeBackendEnv === 'development' ? developmentApiUrl : productionApiUrl;
                const activeSocketUrl = activeApiUrl.replace(/\/api\/v1\/?$/, '');
                return res.status(200).json({
                    status: 'success',
                    data: {
                        activeBackendEnv,
                        productionApiUrl,
                        developmentApiUrl,
                        activeApiUrl,
                        activeSocketUrl,
                    },
                });
            }
            catch {
                return res.status(200).json({
                    status: 'success',
                    data: {
                        activeBackendEnv: 'production',
                        productionApiUrl: defaultProd,
                        developmentApiUrl: defaultDev,
                        activeApiUrl: defaultProd,
                        activeSocketUrl: defaultProd.replace(/\/api\/v1\/?$/, ''),
                    },
                });
            }
        });
        // 🛡️ Global Rate Limiting on API endpoints
        this.app.use('/api/v1', rateLimiter_1.apiLimiter);
        this.app.use('/api/v1/auth', auth_routes_1.default);
        this.app.use('/api/v1/restaurants', restaurant_routes_1.default);
        this.app.use('/api/v1/restaurants/:restaurantId/menu', menu_routes_1.default);
        this.app.use('/api/v1/orders', order_routes_1.default);
        this.app.use('/api/v1/users', user_routes_1.default);
        this.app.use('/api/v1/reviews', review_routes_1.default);
        this.app.use('/api/v1/search', search_routes_1.default);
        this.app.use('/api/v1/payments', payment_routes_1.default);
        this.app.use('/api/v1/promos', promo_routes_1.default);
        this.app.use('/api/v1/analytics', analytics_routes_1.default);
        this.app.use('/api/v1/support', support_routes_1.default);
        this.app.use('/api/v1/upload', upload_routes_1.default);
        this.app.use('/api/v1/wallets', wallet_routes_1.default);
        this.app.use('/api/v1/admin', admin_routes_1.default);
        this.app.use('/api/v1/founding-partner', foundingPartner_routes_1.default);
        this.app.use('/api/v1/location', location_routes_1.default);
        this.app.use('/api/v1/categories', category_routes_1.default);
        this.app.use('/api/v1/food-items', food_item_routes_1.default);
        this.app.use('/api/v1/cookies', cookie_routes_1.default);
        this.app.use('/api/v1/cart', cart_routes_1.default);
        this.app.use('/api/v1/onboarding', onboarding_routes_1.default);
        this.app.use('/api/v1/documents', document_routes_1.default);
        this.app.use('/api/v1/staff', staff_routes_1.default);
        this.app.use('/api/v1/notifications', notification_routes_1.default);
        this.app.use('/api/v1/activity', activity_routes_1.default);
        this.app.use('/api/v1/voice', voice_routes_1.default);
        this.app.use('/api/v1/zego', zego_routes_1.default);
        this.app.use('/api/v1/riders', rider_verification_routes_1.default);
        this.app.use('/api/v1/partners', partnerApplication_routes_1.default);
        this.app.use('/api/v1/incidents', incident_routes_1.default);
        this.app.use('/api/v1/custom-requests', customMealRequest_routes_1.default);
        this.app.use('/api/v1/jobs', job_routes_1.default);
        this.app.use('/api/v1/subscriptions', subscription_routes_1.default);
        this.app.use('/api/v1/security', securityReport_routes_1.default);
        this.app.use('/api/v1/catalog', catalogImport_routes_1.default);
        this.app.use('/api/v1/legal-documents', legalDocument_routes_1.default);
        this.app.use('/api/v1/stuart', stuart_routes_1.default);
        this.app.use('/api/v1/referrals', referral_routes_1.default);
        this.app.use('/api/v1/home-chef', homeChef_routes_1.default);
        this.app.use('/api/v1/blogs', blog_routes_1.default);
        // Documentation Routes
        this.app.use('/api-docs', swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(swagger_1.swaggerSpec));
        this.app.get('/redoc', (req, res) => {
            res.send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Go-eat API Documentation</title>
            <!-- needed for adaptive design -->
            <meta charset="utf-8"/>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <link href="https://fonts.googleapis.com/css?family=Montserrat:300,400,700|Roboto:300,400,700" rel="stylesheet">
            <style>
              body {
                margin: 0;
                padding: 0;
              }
            </style>
          </head>
          <body>
            <redoc spec-url='/swagger.json'></redoc>
            <script src="https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js"> </script>
          </body>
        </html>
      `);
        });
        this.app.get('/swagger.json', (req, res) => {
            res.setHeader('Content-Type', 'application/json');
            res.send(swagger_1.swaggerSpec);
        });
        this.app.get('/', (req, res) => {
            res.json({ message: 'Welcome to Go-eat API' });
        });
    }
    sockets() {
        (0, io_1.handleSocketEvents)(this.io);
    }
    handleErrors() {
        this.app.use((req, res) => {
            res.status(404).json({
                status: 'error',
                message: 'Resource not found'
            });
        });
        this.app.use((err, req, res, next) => {
            logger_1.default.error(err.stack || err.message);
            // Handle MongoDB 11000 Duplicate Key Errors gracefully
            if (err.code === 11000 || (err.name === 'MongoServerError' && err.code === 11000)) {
                const field = Object.keys(err.keyValue || {})[0] || 'field';
                const value = err.keyValue ? err.keyValue[field] : '';
                const fieldLabel = field === 'phoneNumber' ? 'phone number' : field === 'email' ? 'email address' : field;
                return res.status(400).json({
                    status: 'fail',
                    message: `An account with this ${fieldLabel} (${value}) already exists. Please use a different ${fieldLabel}.`
                });
            }
            // Handle Mongoose Validation Error
            if (err.name === 'ValidationError') {
                const fieldLabels = {
                    'emergencyContact.phone': 'emergency contact phone number',
                    'emergencyContact.name': 'emergency contact name',
                    'residentialAddress': 'residential address',
                    'phoneNumber': 'phone number',
                    'dob': 'date of birth',
                    'fullName': 'full name',
                    'emailAddress': 'email address',
                    'documents.guarantorInfo': 'guarantor information',
                    'ninVerification.nin': 'NIN number',
                    'vehicle.registrationNumber': 'vehicle registration plate',
                };
                const errorItems = Object.values(err.errors || {});
                const missingFields = [];
                const otherErrors = [];
                for (const item of errorItems) {
                    const path = item.path || '';
                    const label = fieldLabels[path] || path.replace(/([A-Z])/g, ' $1').toLowerCase();
                    if (item.kind === 'required' || (item.message && item.message.includes('is required'))) {
                        missingFields.push(label);
                    }
                    else if (item.name === 'CastError' || (item.message && item.message.includes('Cast to'))) {
                        otherErrors.push(`Invalid format for ${label}`);
                    }
                    else if (item.message) {
                        const cleaned = item.message.replace(/Path `([^`]+)` is required\.?/g, (_, p) => {
                            return `Please provide ${fieldLabels[p] || p}`;
                        });
                        otherErrors.push(cleaned);
                    }
                }
                let cleanMessage = '';
                if (missingFields.length > 0) {
                    cleanMessage = `Please provide the following required details: ${missingFields.join(', ')}.`;
                }
                if (otherErrors.length > 0) {
                    cleanMessage = cleanMessage ? `${cleanMessage} ${otherErrors.join('. ')}` : otherErrors.join('. ');
                }
                if (!cleanMessage) {
                    cleanMessage = 'Please complete all required fields with valid information.';
                }
                return res.status(400).json({
                    status: 'fail',
                    message: cleanMessage,
                });
            }
            // Handle JWT Token Errors
            if (err.name === 'JsonWebTokenError') {
                return res.status(401).json({
                    status: 'fail',
                    message: 'Invalid token. Please log in again.'
                });
            }
            if (err.name === 'TokenExpiredError') {
                return res.status(401).json({
                    status: 'fail',
                    message: 'Your session has expired! Please log in again.'
                });
            }
            const statusCode = err.statusCode || 500;
            const status = err.status || 'error';
            res.status(statusCode).json({
                status,
                message: err.message || 'Internal Server Error',
                ...(process.env.NODE_ENV === 'development' && { error: err.message, stack: err.stack })
            });
        });
    }
    listen(port) {
        this.server.listen(port, () => {
            logger_1.default.info(`🚀 Server running in ${process.env.NODE_ENV} mode on port ${port}`);
            (0, keepAlive_1.startKeepAlivePing)();
            birthday_service_1.default.startBirthdayCron();
        });
    }
}
exports.default = new App();
