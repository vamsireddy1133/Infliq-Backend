import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/', authenticate, mainController.community.create);
router.get('/', mainController.community.list);
router.get('/mine', authenticate, mainController.community.myCommunities);
router.get('/:id', mainController.community.getById);
router.post('/:id/join', authenticate, mainController.community.join);
router.delete('/:id/leave', authenticate, mainController.community.leave);
router.get('/:id/members', mainController.community.listMembers);

export default router;
