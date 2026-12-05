import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { UserRole } from '../models/user.model';
import foundingPartnerController from '../controllers/foundingPartner.controller';

const router = Router();

router.use(protect);

// A partner's own listing allowance and programme status
router.get('/me', restrictTo(UserRole.VENDOR, UserRole.ADMIN), foundingPartnerController.getMyAllowance);

// Product visibility controls
router.patch(
  '/products/visibility',
  restrictTo(UserRole.VENDOR),
  foundingPartnerController.bulkSetVisibility
);
router.patch(
  '/products/:productId/visibility',
  restrictTo(UserRole.VENDOR),
  foundingPartnerController.setProductVisibility
);

export default router;
