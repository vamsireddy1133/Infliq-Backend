import { Router } from 'express';
import { mainController } from '../controllers/mainController';

const router = Router();
router.post('/easebuzz', mainController.webhook.easebuzz);

export default router;
