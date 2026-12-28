import { Router } from 'express';
import { internalNotificationRoutes, publicNotificationRoutes } from './notificationRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/notifications', publicNotificationRoutes);
mainRoutes.use('/internal/notifications', internalNotificationRoutes);

export default mainRoutes;
