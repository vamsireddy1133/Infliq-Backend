import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { extendedFeaturesController } from '../controllers/extendedFeaturesController';
import { authenticate } from '../middlewares';

export const eventsRoutes = Router();
eventsRoutes.get('/', optionalAuth(), extendedFeaturesController.listEvents);
eventsRoutes.post('/', authenticate, extendedFeaturesController.createEvent);
eventsRoutes.get('/:id', optionalAuth(), extendedFeaturesController.getEvent);
eventsRoutes.post('/:id/book', authenticate, extendedFeaturesController.bookEvent);
eventsRoutes.delete('/:id/book', authenticate, extendedFeaturesController.cancelEventBooking);

export const hashtagsRoutes = Router();
hashtagsRoutes.get('/trending', optionalAuth(), extendedFeaturesController.trendingHashtags);
hashtagsRoutes.get('/:tag/posts', optionalAuth(), extendedFeaturesController.postsByHashtag);
hashtagsRoutes.post('/:tag/follow', authenticate, extendedFeaturesController.followHashtag);
hashtagsRoutes.delete('/:tag/follow', authenticate, extendedFeaturesController.unfollowHashtag);

export const analyticsRoutes = Router();
analyticsRoutes.get('/overview', authenticate, extendedFeaturesController.analyticsOverview);
analyticsRoutes.get('/posts/:postId', authenticate, extendedFeaturesController.analyticsPost);

export const debatesRoutes = Router();
debatesRoutes.get('/', optionalAuth(), extendedFeaturesController.listDebates);
debatesRoutes.post('/', authenticate, extendedFeaturesController.createDebate);
debatesRoutes.get('/:id', optionalAuth(), extendedFeaturesController.getDebate);
debatesRoutes.post('/:id/vote', authenticate, extendedFeaturesController.voteDebate);
debatesRoutes.post('/:id/comments', authenticate, extendedFeaturesController.commentDebate);
