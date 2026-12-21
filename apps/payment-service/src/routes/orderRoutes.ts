import { Router } from 'express';
import { mainController } from '../controllers/mainController';
import { authenticate } from '../middlewares';

const router = Router();
router.post('/', authenticate, mainController.order.createOrder);
router.get('/', authenticate, mainController.order.listOrders);
router.get('/:id', authenticate, mainController.order.getOrder);
router.post('/:id/verify', authenticate, mainController.order.verifyOrder);
router.post('/:id/refund', authenticate, mainController.order.refundOrder);

export default router;
