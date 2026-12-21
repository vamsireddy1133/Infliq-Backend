import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.get('/home', authenticate, mainController.feed.getHomeFeed);
router.get('/verified', mainController.feed.getVerifiedFeed);
router.get('/global-pulse', mainController.feed.getGlobalPulseFeed);
router.get('/ghost-notes', mainController.feed.getGhostNotesFeed);
router.get('/explore', mainController.feed.getExploreFeed);
router.get('/shorts', mainController.feed.getShortsFeed);
router.get('/vision', mainController.feed.getVisionFeed);

export default router;
