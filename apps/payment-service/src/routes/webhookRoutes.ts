import { Router } from 'express';
import { mainController } from '../controllers/mainController';

const router = Router();
router.post('/razorpay', mainController.webhook.razorpay);
router.post('/stripe', mainController.webhook.stripe);

export default router;
