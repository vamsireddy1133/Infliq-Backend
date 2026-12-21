import { Router } from 'express';
import { publicFollowRoutes, internalFollowRoutes } from './followRoutes';
import moderationRoutes from './moderationRoutes';
import requestAndPrivacyRoutes from './requestAndPrivacyRoutes';
import communityRoutes from './communityRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/social', publicFollowRoutes);
mainRoutes.use('/api/social', moderationRoutes);
mainRoutes.use('/api/social', requestAndPrivacyRoutes);
mainRoutes.use('/api/social/communities', communityRoutes);
mainRoutes.use('/internal/social', internalFollowRoutes);

export default mainRoutes;
