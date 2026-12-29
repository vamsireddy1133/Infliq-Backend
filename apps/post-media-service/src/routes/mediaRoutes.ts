import { Router } from 'express';
import { extendedFeaturesController } from '../controllers/extendedFeaturesController';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicMediaRoutes = Router();
publicMediaRoutes.get('/audio-tracks', extendedFeaturesController.listAudioTracks);
publicMediaRoutes.get('/audio-tracks/trending', extendedFeaturesController.trendingAudioTracks);
publicMediaRoutes.post('/presign', authenticate, mainController.media.presign);
publicMediaRoutes.post('/:mediaId/complete', authenticate, mainController.media.completeUpload);
publicMediaRoutes.get('/:mediaId', authenticate, mainController.media.getStatus);

export const internalMediaRoutes = Router();
internalMediaRoutes.post('/:mediaId/status', internalOnly, mainController.media.updateStatusInternal);
