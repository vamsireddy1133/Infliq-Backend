import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();

// Follow / Friend Requests
router.post('/requests/:targetUserId', authenticate, mainController.requestAndPrivacy.sendRequest);
router.delete('/requests/:targetUserId', authenticate, mainController.requestAndPrivacy.cancelRequest);
router.get('/requests/new', authenticate, mainController.requestAndPrivacy.listIncoming);
router.get('/requests/incoming', authenticate, mainController.requestAndPrivacy.listIncoming);
router.get('/requests/outgoing', authenticate, mainController.requestAndPrivacy.listOutgoing);
router.post('/requests/:requestId/accept', authenticate, mainController.requestAndPrivacy.acceptRequest);
router.post('/requests/:requestId/reject', authenticate, mainController.requestAndPrivacy.rejectRequest);

// Friends & Social Privacy Preferences
router.get('/privacy', authenticate, mainController.requestAndPrivacy.getPrivacy);
router.patch('/privacy', authenticate, mainController.requestAndPrivacy.updatePrivacy);

export default router;
