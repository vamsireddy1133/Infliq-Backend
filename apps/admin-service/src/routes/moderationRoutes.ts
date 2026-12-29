import { Router } from 'express';
import { adminConsoleController } from '../controllers/adminConsoleController';
import { mainController } from '../controllers/mainController';
import { opsController } from '../controllers/opsController';
import { settingsContentController } from '../controllers/settingsContentController';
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

// Settings CMS Content Management (Privacy Policy, Terms of Use, Community Guidelines, FAQs, Help Topics, About INFLIQ)
router.get('/content/policies', requireAdmin, settingsContentController.listPoliciesAdmin);
router.get('/content/policies/:slug', requireAdmin, settingsContentController.getPolicyAdmin);
router.post('/content/policies', requireAdmin, settingsContentController.createPolicy);
router.patch('/content/policies/:slug', requireAdmin, settingsContentController.updatePolicy);
router.delete('/content/policies/:slug', requireAdmin, settingsContentController.deletePolicy);

router.get('/content/faqs', requireAdmin, settingsContentController.listFaqsAdmin);
router.post('/content/faqs', requireAdmin, settingsContentController.createFaq);
router.patch('/content/faqs/:id', requireAdmin, settingsContentController.updateFaq);
router.delete('/content/faqs/:id', requireAdmin, settingsContentController.deleteFaq);

router.get('/content/help-topics', requireAdmin, settingsContentController.listHelpTopicsAdmin);
router.post('/content/help-topics', requireAdmin, settingsContentController.createHelpTopic);
router.patch('/content/help-topics/:id', requireAdmin, settingsContentController.updateHelpTopic);
router.delete('/content/help-topics/:id', requireAdmin, settingsContentController.deleteHelpTopic);

router.get('/content/about', requireAdmin, settingsContentController.getAboutAdmin);
router.patch('/content/about', requireAdmin, settingsContentController.updateAbout);

// App Config (maintenance mode / force update) & In-App Banners
router.get('/content/app-config', requireAdmin, opsController.getConfigAdmin);
router.patch('/content/app-config', requireAdmin, opsController.updateConfig);
router.get('/content/banners', requireAdmin, opsController.listBannersAdmin);
router.post('/content/banners', requireAdmin, opsController.createBanner);
router.patch('/content/banners/:id', requireAdmin, opsController.updateBanner);
router.delete('/content/banners/:id', requireAdmin, opsController.deleteBanner);

// Support Tickets Inbox, Account Deletion & Data Export Queues
router.get('/support/tickets', requireAdmin, opsController.listTickets);
router.patch('/support/tickets/:id', requireAdmin, opsController.updateTicket);
router.get('/account-requests/deletions', requireAdmin, opsController.listDeletionRequests);
router.patch('/account-requests/deletions/:id', requireAdmin, opsController.processDeletionRequest);
router.get('/account-requests/exports', requireAdmin, opsController.listExportRequests);
router.patch('/account-requests/exports/:id', requireAdmin, opsController.updateExportRequest);

export default router;
