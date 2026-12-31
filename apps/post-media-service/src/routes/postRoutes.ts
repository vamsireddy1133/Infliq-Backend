import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { extendedFeaturesController } from '../controllers/extendedFeaturesController';
import { mainController } from '../controllers/mainController';
import { visionController } from '../controllers/visionController';
import { authenticate, internalOnly } from '../middlewares';

export const publicPostRoutes = Router();
publicPostRoutes.post('/', authenticate, mainController.post.create);
publicPostRoutes.get('/', optionalAuth(), mainController.post.list);
publicPostRoutes.get('/search', optionalAuth(), mainController.post.search);
publicPostRoutes.get('/stories', optionalAuth(), mainController.post.listStories);
publicPostRoutes.get('/stories/archive', authenticate, mainController.post.listStoryArchive);

// Story Highlights (#8)
publicPostRoutes.post('/highlights', authenticate, extendedFeaturesController.createHighlight);
publicPostRoutes.get('/highlights/user/:userId', optionalAuth(), extendedFeaturesController.listUserHighlights);
publicPostRoutes.patch('/highlights/:id', authenticate, extendedFeaturesController.updateHighlight);
publicPostRoutes.delete('/highlights/:id', authenticate, extendedFeaturesController.deleteHighlight);

// Post Drafts (#12) & Scheduled Posts (#15)
publicPostRoutes.get('/drafts', authenticate, extendedFeaturesController.listDrafts);
publicPostRoutes.post('/drafts', authenticate, extendedFeaturesController.createDraft);
publicPostRoutes.patch('/drafts/:id', authenticate, extendedFeaturesController.updateDraft);
publicPostRoutes.delete('/drafts/:id', authenticate, extendedFeaturesController.deleteDraft);
publicPostRoutes.get('/scheduled', authenticate, extendedFeaturesController.listScheduled);
publicPostRoutes.post('/scheduled', authenticate, extendedFeaturesController.createScheduled);
publicPostRoutes.delete('/scheduled/:id', authenticate, extendedFeaturesController.deleteScheduled);

publicPostRoutes.get('/shorts', optionalAuth(), mainController.post.listShorts);
publicPostRoutes.get('/vision', optionalAuth(), mainController.post.listVision);
publicPostRoutes.get('/ghost-notes', optionalAuth(), mainController.post.listGhostNotes);
publicPostRoutes.get('/archived', authenticate, mainController.post.listArchived);
publicPostRoutes.get('/:id', optionalAuth(), mainController.post.getById);
publicPostRoutes.patch('/:id', authenticate, mainController.post.update);
publicPostRoutes.post('/:id/view', optionalAuth(), mainController.post.recordView);
publicPostRoutes.get('/:id/viewers', authenticate, mainController.post.listViewers);
publicPostRoutes.delete('/:id', authenticate, mainController.post.remove);

export const internalPostRoutes = Router();
internalPostRoutes.get('/query', internalOnly, mainController.post.queryInternal);
internalPostRoutes.post('/visible', internalOnly, mainController.post.visibleInternal);
internalPostRoutes.post('/access', internalOnly, mainController.post.accessInternal);
internalPostRoutes.post('/accessible-ids', internalOnly, mainController.post.accessibleIdsInternal);
internalPostRoutes.post('/batch', internalOnly, mainController.post.batchInternal);
internalPostRoutes.post('/by-authors', internalOnly, mainController.post.byAuthorsInternal);
internalPostRoutes.patch('/:id/remove', internalOnly, mainController.post.removeInternal);
internalPostRoutes.post('/backfill-vision', internalOnly, visionController.backfillVisionMedia);
