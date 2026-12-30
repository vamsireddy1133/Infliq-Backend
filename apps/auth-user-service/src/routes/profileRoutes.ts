import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicProfileRoutes = Router();
publicProfileRoutes.get('/', optionalAuth(), mainController.profile.listPublicUsers);
publicProfileRoutes.get('/me', authenticate, mainController.profile.getMe);
publicProfileRoutes.patch('/me', authenticate, mainController.profile.updateMe);
publicProfileRoutes.get('/search', optionalAuth(), mainController.profile.searchPublicUsers);
publicProfileRoutes.get('/by-username/:username', mainController.profile.getByUsername);
publicProfileRoutes.get('/:id', mainController.profile.getPublicProfile);

export const internalProfileRoutes = Router();
internalProfileRoutes.post('/summaries', internalOnly, mainController.profile.batchSummaries);
internalProfileRoutes.get('/verification-requests', internalOnly, mainController.profile.listVerificationRequestsInternal);
internalProfileRoutes.patch('/verification-requests/:id', internalOnly, mainController.profile.reviewVerificationRequestInternal);
internalProfileRoutes.get('/', internalOnly, mainController.profile.listUsersInternal);
internalProfileRoutes.get('/:id/preferences', internalOnly, mainController.profile.getPreferencesInternal);
internalProfileRoutes.patch('/:id/privacy', internalOnly, mainController.profile.updatePrivacyInternal);
internalProfileRoutes.patch('/:id/status', internalOnly, mainController.profile.updateStatusInternal);
internalProfileRoutes.patch('/:id/verification', internalOnly, mainController.profile.updateVerificationInternal);
