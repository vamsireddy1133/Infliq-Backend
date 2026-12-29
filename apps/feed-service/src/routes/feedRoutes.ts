import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.get('/home', authenticate, mainController.feed.getHomeFeed);
router.get('/verified', optionalAuth(), mainController.feed.getVerifiedFeed);
router.get('/global-pulse', optionalAuth(), mainController.feed.getGlobalPulseFeed);
router.get('/ghost-notes', optionalAuth(), mainController.feed.getGhostNotesFeed);
router.get('/explore', optionalAuth(), mainController.feed.getExploreFeed);
router.get('/shorts', optionalAuth(), mainController.feed.getShortsFeed);
router.get('/vision', optionalAuth(), mainController.feed.getVisionFeed);

export default router;
