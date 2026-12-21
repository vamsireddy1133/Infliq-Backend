import { Router } from 'express';
import { publicFollowRoutes, internalFollowRoutes } from './followRoutes';
import moderationRoutes from './moderationRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/social', publicFollowRoutes);
mainRoutes.use('/api/social', moderationRoutes);
mainRoutes.use('/internal/social', internalFollowRoutes);

export default mainRoutes;
