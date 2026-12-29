import { Router } from 'express';
import { adminConsoleController } from '../controllers/adminConsoleController';
import { mainController } from '../controllers/mainController';
import { requireAdmin } from '../middlewares';

const router = Router();
router.post('/bootstrap', mainController.auth.bootstrap);
router.post('/login', mainController.auth.login);
router.post('/register', adminConsoleController.registerAdmin);
router.post('/recover-password', adminConsoleController.recoverPassword);
router.post('/unlock', requireAdmin, adminConsoleController.unlockSession);
router.get('/me', requireAdmin, adminConsoleController.getMe);
router.patch('/me', requireAdmin, adminConsoleController.updateMe);
router.get('/workspaces', requireAdmin, adminConsoleController.listWorkspaces);
router.get('/search', requireAdmin, adminConsoleController.globalSearch);
router.get('/notifications', requireAdmin, adminConsoleController.listNotifications);
router.patch('/notifications/read-all', requireAdmin, adminConsoleController.markAllNotificationsRead);

export default router;
