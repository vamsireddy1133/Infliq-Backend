import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/block/:targetUserId', authenticate, mainController.moderation.block);
router.delete('/block/:targetUserId', authenticate, mainController.moderation.unblock);
router.post('/mute/:targetUserId', authenticate, mainController.moderation.mute);
router.delete('/mute/:targetUserId', authenticate, mainController.moderation.unmute);

export default router;
