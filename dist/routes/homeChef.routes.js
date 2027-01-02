"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const homeChef_controller_1 = __importDefault(require("../controllers/homeChef.controller"));
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
// Public / optional auth: Home Chef programme application, post-submission account setup & tracking
router.post('/applications', auth_middleware_1.optionalAuth, homeChef_controller_1.default.submitApplication);
router.post('/applications/:reference/create-account', homeChef_controller_1.default.createAccountForApplication);
router.post('/applications/:reference/verify-account', homeChef_controller_1.default.verifyAccountForApplication);
router.post('/applications/:reference/resend-otp', homeChef_controller_1.default.resendAccountOtp);
router.get('/applications/track/:reference', homeChef_controller_1.default.trackApplication);
router.get('/applications/track', homeChef_controller_1.default.trackApplication);
// Signed-in applicant
router.get('/applications/mine', auth_middleware_1.protect, homeChef_controller_1.default.getMyApplication);
// Home Chef outlet settings (delivery options, insurance, availability)
router.patch('/outlets/:restaurantId/settings', auth_middleware_1.protect, homeChef_controller_1.default.updateOutletSettings);
exports.default = router;
