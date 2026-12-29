import { Router } from 'express';
import { opsController } from '../controllers/opsController';
import adminAuthRoutes from './adminAuthRoutes';
import moderationRoutes from './moderationRoutes';
import publicContentRoutes from './publicContentRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/admin', adminAuthRoutes);
mainRoutes.use('/api/admin', moderationRoutes);
mainRoutes.use('/api/content', publicContentRoutes);

// Public HTML pages for Google Play / App Store listing URLs
mainRoutes.get('/legal', opsController.legalIndexPage);
mainRoutes.get('/legal/:slug', opsController.legalPolicyPage);
mainRoutes.get('/delete-account', opsController.deleteAccountPage);

export default mainRoutes;
