import { Router } from 'express';
import { optionalAuth } from '@infliq/shared';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/', authenticate, mainController.community.create);
router.get('/', mainController.community.list);
router.get('/mine', authenticate, mainController.community.myCommunities);
router.get('/:id', optionalAuth(), mainController.community.getById);
router.patch('/:id', authenticate, mainController.community.update);
router.delete('/:id', authenticate, mainController.community.remove);
router.post('/:id/join', authenticate, mainController.community.join);
router.delete('/:id/leave', authenticate, mainController.community.leave);
router.get('/:id/members', optionalAuth(), mainController.community.listMembers);

export default router;
