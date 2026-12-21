import { Router } from 'express';
import { mainController } from '../controllers/mainController';

const router = Router();
router.post('/login', mainController.auth.login);

export default router;
