"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const referral_controller_1 = __importDefault(require("../controllers/referral.controller"));
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
/**
 * @openapi
 * /api/v1/referrals/validate/{code}:
 *   get:
 *     tags:
 *       - Referrals
 *     summary: Validate a referral code
 *     description: Validates a field marketer or user referral code before signup completes and checks for self-referral.
 *     parameters:
 *       - in: path
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *         description: Referral code to validate
 *       - in: query
 *         name: email
 *         schema:
 *           type: string
 *         description: Prospective registrant email (for self-referral check)
 *       - in: query
 *         name: phone
 *         schema:
 *           type: string
 *         description: Prospective registrant phone number (for self-referral check)
 *     responses:
 *       200:
 *         description: Validation result returned
 */
router.get('/validate/:code', referral_controller_1.default.validateCode);
/**
 * @openapi
 * /api/v1/referrals/validate:
 *   get:
 *     tags:
 *       - Referrals
 *     summary: Validate a referral code via query parameter
 *     description: Validates a field marketer or user referral code passed as ?code=... before signup completes.
 *     parameters:
 *       - in: query
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *         description: Referral code to validate
 *       - in: query
 *         name: email
 *         schema:
 *           type: string
 *       - in: query
 *         name: phone
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Validation result returned
 */
router.get('/validate', referral_controller_1.default.validateCode);
/**
 * @openapi
 * /api/v1/referrals/me:
 *   get:
 *     tags:
 *       - Referrals
 *     summary: Get current user's referral summary and discount policy
 *     description: Returns the authenticated user's unique referral code, shareable link, referred signups, issued discount promos, and active referral discount settings.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Personal referral summary retrieved successfully
 *       401:
 *         description: Unauthorized
 */
router.get('/me', auth_middleware_1.protect, referral_controller_1.default.getMyReferral);
/**
 * @openapi
 * /api/v1/referrals/portal:
 *   get:
 *     tags:
 *       - Referrals
 *     summary: Get field marketer portal data
 *     description: Returns the authenticated field marketer's referral code, share link, referred accounts, earnings, and payout summary.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Field marketer portal data retrieved successfully
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Field marketer profile not found
 */
router.get('/portal', auth_middleware_1.protect, referral_controller_1.default.getPortal);
exports.default = router;
