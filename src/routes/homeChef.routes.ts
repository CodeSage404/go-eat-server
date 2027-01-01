import { Router } from 'express';
import homeChefController from '../controllers/homeChef.controller';
import { protect, optionalAuth } from '../middleware/auth.middleware';

const router = Router();

// Public / optional auth: Home Chef programme application, post-submission account setup & tracking
router.post('/applications', optionalAuth, homeChefController.submitApplication);
router.post('/applications/:reference/create-account', homeChefController.createAccountForApplication);
router.post('/applications/:reference/verify-account', homeChefController.verifyAccountForApplication);
router.post('/applications/:reference/resend-otp', homeChefController.resendAccountOtp);
router.get('/applications/track/:reference', homeChefController.trackApplication);
router.get('/applications/track', homeChefController.trackApplication);

// Signed-in applicant
router.get('/applications/mine', protect, homeChefController.getMyApplication);

// Home Chef outlet settings (delivery options, insurance, availability)
router.patch('/outlets/:restaurantId/settings', protect, homeChefController.updateOutletSettings);

export default router;
