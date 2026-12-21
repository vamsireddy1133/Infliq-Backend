import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/posts/:postId/like', authenticate, mainController.interaction.likePost);
router.delete('/posts/:postId/like', authenticate, mainController.interaction.unlikePost);
router.post('/posts/:postId/save', authenticate, mainController.interaction.savePost);
router.delete('/posts/:postId/save', authenticate, mainController.interaction.unsavePost);
router.post('/posts/:postId/comments', authenticate, mainController.interaction.addComment);
router.get('/posts/:postId/comments', mainController.interaction.listComments);

export default router;
