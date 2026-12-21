import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();

// Password & Security (2FA, login alerts, recovery info, active sessions)
router.get('/me/security', authenticate, mainController.security.getSecurityOverview);
router.patch('/me/security', authenticate, mainController.security.updateSecurityPreferences);

export default router;
