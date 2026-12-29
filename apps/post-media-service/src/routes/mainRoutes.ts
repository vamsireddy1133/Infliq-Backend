import { Router } from 'express';
import { analyticsRoutes, debatesRoutes, eventsRoutes, hashtagsRoutes } from './extendedRoutes';
import { publicPostRoutes, internalPostRoutes } from './postRoutes';
import { publicMediaRoutes, internalMediaRoutes } from './mediaRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/posts', publicPostRoutes);
mainRoutes.use('/api/media', publicMediaRoutes);
mainRoutes.use('/api/events', eventsRoutes);
mainRoutes.use('/api/hashtags', hashtagsRoutes);
mainRoutes.use('/api/analytics', analyticsRoutes);
mainRoutes.use('/api/debates', debatesRoutes);
mainRoutes.use('/internal/posts', internalPostRoutes);
mainRoutes.use('/internal/media', internalMediaRoutes);

export default mainRoutes;
