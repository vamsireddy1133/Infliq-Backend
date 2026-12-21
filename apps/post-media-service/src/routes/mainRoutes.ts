import { Router } from 'express';
import { publicPostRoutes, internalPostRoutes } from './postRoutes';
import { publicMediaRoutes, internalMediaRoutes } from './mediaRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/posts', publicPostRoutes);
mainRoutes.use('/api/media', publicMediaRoutes);
mainRoutes.use('/internal/posts', internalPostRoutes);
mainRoutes.use('/internal/media', internalMediaRoutes);

export default mainRoutes;
