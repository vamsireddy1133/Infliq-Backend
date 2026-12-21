import { Router } from 'express';
import interactionRoutes from './interactionRoutes';
import { publicReportRoutes, internalReportRoutes } from './reportRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/engagement', interactionRoutes);
mainRoutes.use('/api/engagement/reports', publicReportRoutes);
mainRoutes.use('/internal/reports', internalReportRoutes);

export default mainRoutes;
