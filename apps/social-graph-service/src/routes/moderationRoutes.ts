import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/block/:targetUserId', authenticate, mainController.moderation.block);
router.delete('/block/:targetUserId', authenticate, mainController.moderation.unblock);
router.get('/blocked', authenticate, mainController.moderation.listBlocked);
router.post('/mute/:targetUserId', authenticate, mainController.moderation.mute);
router.delete('/mute/:targetUserId', authenticate, mainController.moderation.unmute);
router.get('/muted', authenticate, mainController.moderation.listMuted);

export default router;
