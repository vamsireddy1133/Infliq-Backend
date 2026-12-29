import { Router } from 'express';
import { adminConsoleController } from '../controllers/adminConsoleController';
import { mainController } from '../controllers/mainController';
import { requireAdmin } from '../middlewares';

const router = Router();
router.get('/dashboard', requireAdmin, adminConsoleController.getDashboardFull);

// Users & Creators
router.get('/users', requireAdmin, mainController.moderation.listUsers);
router.post('/users', requireAdmin, adminConsoleController.createCreator);
router.post('/users/:id/status', requireAdmin, mainController.moderation.updateUserStatus);
router.post('/users/:id/verification', requireAdmin, mainController.moderation.updateUserVerification);
router.delete('/users/:id', requireAdmin, adminConsoleController.deleteUser);
router.get('/verification-requests', requireAdmin, mainController.moderation.listVerificationRequests);
router.post('/verification-requests/:id/review', requireAdmin, mainController.moderation.reviewVerificationRequest);

// Feed, Buzz & Stories Moderation
router.get('/moderation/posts', requireAdmin, adminConsoleController.listModerationPosts);
router.patch('/moderation/posts/:id', requireAdmin, adminConsoleController.moderatePost);
router.post('/posts/:id/remove', requireAdmin, mainController.moderation.removePost);
router.get('/reports', requireAdmin, mainController.moderation.listReports);
router.post('/reports/:id', requireAdmin, mainController.moderation.resolveReport);

// Shorts & Vision Hub
router.get('/videos', requireAdmin, adminConsoleController.listVideos);
router.patch('/videos/:id', requireAdmin, adminConsoleController.updateVideoReview);

// Live Streams Monitor
router.get('/live-streams', requireAdmin, adminConsoleController.listLiveStreams);
router.post('/live-streams/:id/terminate', requireAdmin, adminConsoleController.terminateLiveStream);

// Explore & Events + Trending Hashtags
router.get('/events', requireAdmin, adminConsoleController.listAdminEvents);
router.patch('/events/:id/status', requireAdmin, adminConsoleController.toggleEventStatus);
router.get('/hashtags', requireAdmin, adminConsoleController.listAdminHashtags);
router.patch('/hashtags/:tag/pin', requireAdmin, adminConsoleController.toggleHashtagPin);

// Communities Directory
router.get('/communities', requireAdmin, adminConsoleController.listAdminCommunities);
router.patch('/communities/:id/verify', requireAdmin, adminConsoleController.toggleCommunityVerify);

// Billing: Plans & Invoices
router.get('/billing/plans', requireAdmin, adminConsoleController.listSubscriptionPlans);
router.patch('/billing/plans/:id', requireAdmin, adminConsoleController.updateSubscriptionPlan);
router.get('/billing/invoices', requireAdmin, adminConsoleController.listInvoices);
router.patch('/billing/invoices/:id/status', requireAdmin, adminConsoleController.updateInvoiceStatus);

// Platform Settings & Audit Logs
router.get('/settings/feature-flags', requireAdmin, adminConsoleController.listFeatureFlags);
router.patch('/settings/feature-flags', requireAdmin, adminConsoleController.updateFeatureFlag);
router.get('/audit-logs', requireAdmin, mainController.moderation.listAuditLogs);

export default router;
