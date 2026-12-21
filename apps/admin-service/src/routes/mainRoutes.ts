import { Router } from 'express';
import adminAuthRoutes from './adminAuthRoutes';
import moderationRoutes from './moderationRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/admin', adminAuthRoutes);
mainRoutes.use('/api/admin', moderationRoutes);

export default mainRoutes;
