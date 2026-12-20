import { Router } from 'express';
import referralController from '../controllers/referral.controller';
import { protect } from '../middleware/auth.middleware';

const router = Router();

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
router.get('/validate/:code', referralController.validateCode);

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
router.get('/validate', referralController.validateCode);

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
router.get('/me', protect, referralController.getMyReferral);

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
router.get('/portal', protect, referralController.getPortal);

export default router;
