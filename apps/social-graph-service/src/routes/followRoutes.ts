import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate, internalOnly } from '../middlewares';

export const publicFollowRoutes = Router();
publicFollowRoutes.post('/follow/:targetUserId', authenticate, mainController.follow.follow);
publicFollowRoutes.delete('/follow/:targetUserId', authenticate, mainController.follow.unfollow);
publicFollowRoutes.get('/followers/:userId', mainController.follow.getFollowers);
publicFollowRoutes.get('/following/:userId', mainController.follow.getFollowing);
publicFollowRoutes.get('/stats/:userId', mainController.follow.getStats);

export const internalFollowRoutes = Router();
internalFollowRoutes.get('/following-ids/:userId', internalOnly, mainController.follow.getFollowingIdsInternal);
internalFollowRoutes.get('/follower-ids/:userId', internalOnly, mainController.follow.getFollowerIdsInternal);
internalFollowRoutes.get('/follower-count/:userId', internalOnly, mainController.follow.getFollowerCountInternal);
internalFollowRoutes.get('/celebrity-following/:userId', internalOnly, mainController.follow.getCelebrityFollowingInternal);
