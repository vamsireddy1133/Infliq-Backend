import { Router } from 'express';
import { opsController } from '../controllers/opsController';
import { settingsContentController } from '../controllers/settingsContentController';

const router = Router();

// Public View APIs for Mobile App & Web (/settings: FAQ, Help, About, Privacy Policy, Terms of Use, etc.)
router.get('/app-config', opsController.getConfigPublic);
router.get('/banners', opsController.listBannersPublic);
router.get('/settings', settingsContentController.getPublicSettingsBundle);
router.get('/policies', settingsContentController.listPublicPolicies);
router.get('/policies/:slug', settingsContentController.getPublicPolicyBySlug);
router.get('/faqs', settingsContentController.listPublicFaqs);
router.get('/help-topics', settingsContentController.listPublicHelpTopics);
router.get('/help-topics/:slug', settingsContentController.getPublicHelpTopicBySlug);
router.get('/about', settingsContentController.getPublicAbout);

export default router;
