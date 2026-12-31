import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { socialExtendedController } from '../controllers/socialExtendedController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/', authenticate, mainController.community.create);
router.get('/', optionalAuth(), mainController.community.list);
router.get('/filters', mainController.community.filters);
router.get('/mine', authenticate, mainController.community.myCommunities);
router.get('/bookmarked', authenticate, socialExtendedController.listBookmarkedCommunities);
router.get('/:id', optionalAuth(), mainController.community.getById);
router.patch('/:id', authenticate, mainController.community.update);
router.delete('/:id', authenticate, mainController.community.remove);
router.post('/:id/join', authenticate, mainController.community.join);
router.delete('/:id/leave', authenticate, mainController.community.leave);
router.post('/:id/bookmark', authenticate, socialExtendedController.bookmarkCommunity);
router.delete('/:id/bookmark', authenticate, socialExtendedController.unbookmarkCommunity);
router.post('/:id/requests', authenticate, socialExtendedController.requestJoinCommunity);
router.delete('/:id/requests/me', authenticate, socialExtendedController.cancelMyCommunityRequest);
router.get('/:id/requests', authenticate, socialExtendedController.listCommunityRequests);
router.post('/:id/requests/:reqId/approve', authenticate, socialExtendedController.approveCommunityRequest);
router.post('/:id/requests/:reqId/reject', authenticate, socialExtendedController.rejectCommunityRequest);
router.get('/:id/members', optionalAuth(), mainController.community.listMembers);
router.patch('/:id/members/:userId/role', authenticate, socialExtendedController.updateMemberRole);
router.delete('/:id/members/:userId', authenticate, socialExtendedController.kickCommunityMember);

export default router;
