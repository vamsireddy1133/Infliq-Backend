import { Router } from 'express';
import { mainController } from '../controllers/mainController';

const router = Router();
router.post('/bootstrap', mainController.auth.bootstrap);
router.post('/login', mainController.auth.login);

export default router;
