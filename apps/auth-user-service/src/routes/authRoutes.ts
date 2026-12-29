import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { toolsAndSupportController } from '../controllers/toolsAndSupportController';
import { authenticate } from '../middlewares';

const router = Router();

// Registration & Login (Mobile + Web)
router.get('/check-username', mainController.auth.checkUsername);
router.post('/otp/send', mainController.auth.sendOtp);
router.post('/otp/verify', mainController.auth.verifyOtp);
router.post('/firebase/verify-phone', mainController.auth.firebaseVerifyPhone);
router.post('/register', mainController.auth.register);
router.post('/login', mainController.auth.login);
router.post('/login/select-account', mainController.auth.selectAccountLogin);
router.post('/login/2fa/verify', mainController.auth.verify2faLogin);
router.post('/2fa/recovery-codes', authenticate, toolsAndSupportController.generate2faRecoveryCodes);
router.post('/refresh', mainController.auth.refresh);
router.post('/logout', mainController.auth.logout);

// Password Recovery & Change Password
router.post('/forgot-password', mainController.auth.forgotPassword);
router.post('/reset-password', mainController.auth.resetPassword);
router.post('/change-password', authenticate, mainController.security.changePassword);

// Active Sessions ("Where you're logged in")
router.get('/sessions', authenticate, mainController.security.listSessions);
router.delete('/sessions/:sessionId', authenticate, mainController.security.revokeSession);
router.delete('/sessions', authenticate, mainController.security.revokeAllSessions);

export default router;
