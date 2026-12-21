import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { requireAdmin } from '../middlewares';

const router = Router();
router.get('/dashboard', requireAdmin, mainController.moderation.getDashboard);
router.get('/users', requireAdmin, mainController.moderation.listUsers);
router.post('/users/:id/status', requireAdmin, mainController.moderation.updateUserStatus);
router.post('/users/:id/verification', requireAdmin, mainController.moderation.updateUserVerification);
router.get('/verification-requests', requireAdmin, mainController.moderation.listVerificationRequests);
router.post('/verification-requests/:id/review', requireAdmin, mainController.moderation.reviewVerificationRequest);
router.post('/posts/:id/remove', requireAdmin, mainController.moderation.removePost);
router.get('/reports', requireAdmin, mainController.moderation.listReports);
router.post('/reports/:id', requireAdmin, mainController.moderation.resolveReport);
router.get('/audit-logs', requireAdmin, mainController.moderation.listAuditLogs);

export default router;
