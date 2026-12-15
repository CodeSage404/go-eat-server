import { Router } from 'express';
import homeChefController from '../controllers/homeChef.controller';
import { protect, optionalAuth } from '../middleware/auth.middleware';

const router = Router();

// Public / optional auth: Home Chef programme application and tracking
router.post('/applications', optionalAuth, homeChefController.submitApplication);
router.get('/applications/track/:reference', homeChefController.trackApplication);
router.get('/applications/track', homeChefController.trackApplication);

// Signed-in applicant
router.get('/applications/mine', protect, homeChefController.getMyApplication);

// Home Chef outlet settings (delivery options, insurance, availability)
router.patch('/outlets/:restaurantId/settings', protect, homeChefController.updateOutletSettings);

export default router;
