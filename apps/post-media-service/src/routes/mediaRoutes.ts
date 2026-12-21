import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicMediaRoutes = Router();
publicMediaRoutes.post('/presign', authenticate, mainController.media.presign);
publicMediaRoutes.post('/:mediaId/complete', authenticate, mainController.media.completeUpload);
publicMediaRoutes.get('/:mediaId', authenticate, mainController.media.getStatus);

export const internalMediaRoutes = Router();
internalMediaRoutes.post('/:mediaId/status', internalOnly, mainController.media.updateStatusInternal);
