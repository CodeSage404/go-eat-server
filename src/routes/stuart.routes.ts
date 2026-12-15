import { Router } from 'express';
import stuartController from '../controllers/stuart.controller';

const router = Router();

// Stuart delivery webhooks (secured by the shared webhook secret header)
router.post('/webhook', stuartController.webhook);

export default router;
