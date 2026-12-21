import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.get('/home', authenticate, mainController.feed.getHomeFeed);

export default router;
