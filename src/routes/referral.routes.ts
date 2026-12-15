import { Router } from 'express';
import referralController from '../controllers/referral.controller';
import { protect } from '../middleware/auth.middleware';

const router = Router();

// Public: validate a referral code entered on the registration form
router.get('/validate/:code', referralController.validateCode);
router.get('/validate', referralController.validateCode);

// Field marketer portal (authenticated field marketer account)
router.get('/portal', protect, referralController.getPortal);

export default router;
