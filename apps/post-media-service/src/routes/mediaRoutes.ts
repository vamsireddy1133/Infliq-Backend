import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicMediaRoutes = Router();
publicMediaRoutes.post('/presign', authenticate, mainController.media.presign);
publicMediaRoutes.post('/:mediaId/complete', authenticate, mainController.media.completeUpload);

export const internalMediaRoutes = Router();
internalMediaRoutes.post('/:mediaId/status', internalOnly, mainController.media.updateStatusInternal);
