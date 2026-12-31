import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicFollowRoutes = Router();
publicFollowRoutes.post('/follow/:targetUserId', authenticate, mainController.follow.follow);
publicFollowRoutes.delete('/follow/:targetUserId', authenticate, mainController.follow.unfollow);
publicFollowRoutes.get('/followers/:userId', optionalAuth(), mainController.follow.getFollowers);
publicFollowRoutes.get('/following/:userId', optionalAuth(), mainController.follow.getFollowing);
publicFollowRoutes.get('/stats/:userId', optionalAuth(), mainController.follow.getStats);

export const internalFollowRoutes = Router();
internalFollowRoutes.get('/following-ids/:userId', internalOnly, mainController.follow.getFollowingIdsInternal);
internalFollowRoutes.get('/follower-ids/:userId', internalOnly, mainController.follow.getFollowerIdsInternal);
internalFollowRoutes.get('/follower-count/:userId', internalOnly, mainController.follow.getFollowerCountInternal);
internalFollowRoutes.get('/celebrity-following/:userId', internalOnly, mainController.follow.getCelebrityFollowingInternal);
internalFollowRoutes.get('/blocked-ids/:userId', internalOnly, mainController.follow.getBlockedIdsInternal);
internalFollowRoutes.get('/muted-ids/:userId', internalOnly, mainController.follow.getMutedIdsInternal);
internalFollowRoutes.get('/is-blocked', internalOnly, mainController.follow.isBlockedInternal);
internalFollowRoutes.get('/is-following', internalOnly, mainController.follow.isFollowingInternal);
internalFollowRoutes.post('/communities/by-ids', internalOnly, mainController.community.byIdsInternal);
internalFollowRoutes.get('/communities/:id/member/:userId', internalOnly, mainController.community.checkMembershipInternal);
