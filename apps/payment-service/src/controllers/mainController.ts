import { orderController } from './orderController';
import { webhookController } from './webhookController';

export const mainController = {
  order: orderController,
  webhook: webhookController,
};
