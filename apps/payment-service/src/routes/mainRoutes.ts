import { Router } from 'express';
import orderRoutes from './orderRoutes';
import webhookRoutes from './webhookRoutes';

const mainRoutes = Router();
mainRoutes.use('/api/payments/orders', orderRoutes);
mainRoutes.use('/api/payments/webhooks', webhookRoutes);

export default mainRoutes;
