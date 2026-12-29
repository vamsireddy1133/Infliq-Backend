import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicPostRoutes = Router();
publicPostRoutes.post('/', authenticate, mainController.post.create);
publicPostRoutes.get('/', optionalAuth(), mainController.post.list);
publicPostRoutes.get('/search', optionalAuth(), mainController.post.search);
publicPostRoutes.get('/stories', optionalAuth(), mainController.post.listStories);
publicPostRoutes.get('/stories/archive', authenticate, mainController.post.listStoryArchive);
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
internalPostRoutes.post('/batch', internalOnly, mainController.post.batchInternal);
internalPostRoutes.post('/by-authors', internalOnly, mainController.post.byAuthorsInternal);
internalPostRoutes.patch('/:id/remove', internalOnly, mainController.post.removeInternal);
