import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();

// Likes & Reactions
router.post('/posts/:postId/like', authenticate, mainController.interaction.likePost);
router.delete('/posts/:postId/like', authenticate, mainController.interaction.unlikePost);
router.get('/posts/:postId/likes', optionalAuth(), mainController.interaction.listLikers);
router.post('/posts/:postId/react', authenticate, mainController.interaction.reactPost);
router.delete('/posts/:postId/react', authenticate, mainController.interaction.unreactPost);

// Saves, Likes History, Reposts & Shares
router.post('/posts/:postId/save', authenticate, mainController.interaction.savePost);
router.delete('/posts/:postId/save', authenticate, mainController.interaction.unsavePost);
router.get('/saved', authenticate, mainController.interaction.listSaved);
router.get('/liked', authenticate, mainController.interaction.listLiked);
router.post('/posts/:postId/repost', authenticate, mainController.interaction.repostPost);
router.delete('/posts/:postId/repost', authenticate, mainController.interaction.unrepostPost);
router.post('/posts/:postId/share', authenticate, mainController.interaction.sharePost);

// Comments & Replies ("Comments", Vision "Sort by")
router.post('/posts/:postId/comments', authenticate, mainController.interaction.addComment);
router.get('/posts/:postId/comments', optionalAuth(), mainController.interaction.listComments);
router.delete('/comments/:commentId', authenticate, mainController.interaction.deleteComment);
router.post('/comments/:commentId/like', authenticate, mainController.interaction.likeComment);
router.delete('/comments/:commentId/like', authenticate, mainController.interaction.unlikeComment);

// Dedicated Story Comments / Replies
router.post('/stories/:storyId/comments', authenticate, mainController.interaction.addStoryComment);
router.get('/stories/:storyId/comments', optionalAuth(), mainController.interaction.listStoryComments);
router.delete('/stories/:storyId/comments/:commentId', authenticate, mainController.interaction.deleteStoryComment);

// Batch metrics & Tools -> "Your activity"
router.post('/posts/metrics', optionalAuth(), mainController.interaction.batchMetrics);
router.get('/activity', authenticate, mainController.interaction.myActivity);

export default router;
