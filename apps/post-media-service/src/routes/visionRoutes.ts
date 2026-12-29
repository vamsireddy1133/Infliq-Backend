import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { visionController } from '../controllers/visionController';
import { authenticate } from '../middlewares';

const visionRoutes = Router();
visionRoutes.post('/', authenticate, visionController.create);
visionRoutes.get('/', optionalAuth(), visionController.list);
visionRoutes.get('/continue-watching', authenticate, visionController.continueWatching);
visionRoutes.get('/:id', optionalAuth(), visionController.getById);
visionRoutes.post('/:id/progress', authenticate, visionController.saveProgress);

export default visionRoutes;
