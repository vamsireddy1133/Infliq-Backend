import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { toolsAndSupportController } from '../controllers/toolsAndSupportController';
import { authenticate } from '../middlewares';

const router = Router();

// Notification Preferences, Language, and Accessibility
router.get('/me/preferences', authenticate, mainController.settings.getAllPreferences);
router.patch('/me/preferences/notifications', authenticate, mainController.settings.updateNotificationPreferences);
router.patch('/me/preferences/language', authenticate, mainController.settings.updateLanguage);
router.patch('/me/preferences/accessibility', authenticate, mainController.settings.updateAccessibility);
router.patch('/me/preferences/data-saver', authenticate, toolsAndSupportController.updateDataSaver);

// Time Spent (#16), Security Emails (#18) & Verified Badge Visibility (#19)
router.get('/me/time-spent', authenticate, toolsAndSupportController.getTimeSpent);
router.post('/me/time-spent', authenticate, toolsAndSupportController.logTimeSpent);
router.get('/me/security/emails', authenticate, toolsAndSupportController.listSecurityEmails);
router.patch('/me/verification-visibility', authenticate, toolsAndSupportController.updateVerificationVisibility);

// Verified Badge Application
router.get('/me/verification-request', authenticate, mainController.settings.getVerificationStatus);
router.post('/me/verification-request', authenticate, mainController.settings.submitVerificationRequest);

// Account Tools (Account type, Data Export, Deactivation / Deletion)
router.patch('/me/account-type', authenticate, mainController.settings.updateAccountType);
router.post('/me/data-export', authenticate, mainController.settings.requestDataExport);
router.get('/me/data-export', authenticate, mainController.settings.listDataExports);
router.post('/me/deactivate', authenticate, mainController.settings.deactivateAccount);
router.post('/me/delete-request', authenticate, mainController.settings.requestAccountDeletion);
router.delete('/me/delete-request', authenticate, mainController.settings.cancelAccountDeletion);

export default router;
