import { Router } from 'express';
import { notificationController } from '../controllers/notificationController';
import { authenticate, internalOnly } from '../middlewares';

export const publicNotificationRoutes = Router();
publicNotificationRoutes.get('/', authenticate, notificationController.list);
publicNotificationRoutes.get('/unread-count', authenticate, notificationController.unreadCount);
publicNotificationRoutes.get('/stream', authenticate, notificationController.stream);
publicNotificationRoutes.patch('/read-all', authenticate, notificationController.markAllRead);
publicNotificationRoutes.patch('/:id/read', authenticate, notificationController.markRead);
publicNotificationRoutes.delete('/:id', authenticate, notificationController.remove);
publicNotificationRoutes.post('/devices', authenticate, notificationController.registerDevice);
publicNotificationRoutes.delete('/devices', authenticate, notificationController.unregisterDevice);
publicNotificationRoutes.post('/test-push', authenticate, notificationController.testPush);

export const internalNotificationRoutes = Router();
internalNotificationRoutes.post('/send', internalOnly, notificationController.sendInternal);
