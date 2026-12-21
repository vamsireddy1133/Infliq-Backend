import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/', authenticate, mainController.order.createOrder);
router.get('/', authenticate, mainController.order.listOrders);
router.get('/:id', authenticate, mainController.order.getOrder);

export default router;
