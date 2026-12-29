import { Router } from 'express';
import { extendedFeaturesController } from '../controllers/extendedFeaturesController';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicMediaRoutes = Router();
publicMediaRoutes.get('/audio-tracks', extendedFeaturesController.listAudioTracks);
publicMediaRoutes.get('/audio-tracks/trending', extendedFeaturesController.trendingAudioTracks);
publicMediaRoutes.post('/presign', authenticate, mainController.media.presign);
publicMediaRoutes.post('/multipart/init', authenticate, mainController.media.initMultipart);
publicMediaRoutes.post('/multipart/:mediaId/part-url', authenticate, mainController.media.signMultipartPart);
publicMediaRoutes.post('/multipart/:mediaId/complete', authenticate, mainController.media.completeMultipart);
publicMediaRoutes.post('/multipart/:mediaId/abort', authenticate, mainController.media.abortMultipart);
publicMediaRoutes.post('/:mediaId/complete', authenticate, mainController.media.completeUpload);
publicMediaRoutes.get('/:mediaId', authenticate, mainController.media.getStatus);

export const internalMediaRoutes = Router();
internalMediaRoutes.post('/:mediaId/status', internalOnly, mainController.media.updateStatusInternal);
