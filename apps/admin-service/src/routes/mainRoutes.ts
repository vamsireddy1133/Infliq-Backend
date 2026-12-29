import { Router } from 'express';
import adminAuthRoutes from './adminAuthRoutes';
import moderationRoutes from './moderationRoutes';
import publicContentRoutes from './publicContentRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/admin', adminAuthRoutes);
mainRoutes.use('/api/admin', moderationRoutes);
mainRoutes.use('/api/content', publicContentRoutes);

export default mainRoutes;
