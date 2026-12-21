import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
import { createOrderSchema, OrderModel } from '../models/order';

export const orderController = {
  async createOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const idempotencyKey = String(req.headers['idempotency-key'] || '').trim() || crypto.randomUUID();
      const input = createOrderSchema.parse(req.body);
      const userId = req.user!.sub;

      const existing = await OrderModel.findByIdempotencyKey(idempotencyKey);
      if (existing) {
        res.json({ success: true, order: existing, idempotentReplay: true });
        return;
      }

      const providerOrderId = `${input.provider}_${crypto.randomBytes(12).toString('hex')}`;
      const order = await OrderModel.create({
        user_id: userId,
        idempotency_key: idempotencyKey,
        provider: input.provider,
        provider_order_id: providerOrderId,
        amount_minor: input.amountMinor,
        currency: input.currency,
        purpose: input.purpose,
        metadata: JSON.stringify(input.metadata),
      });

      res.status(201).json({ success: true, order });
    } catch (err) {
      next(err);
    }
  },

  async listOrders(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const orders = await OrderModel.listByUser(req.user!.sub, limit);
      res.json({ success: true, orders });
    } catch (err) {
      next(err);
    }
  },

  async getOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const order = await OrderModel.findByIdAndUser(req.params.id, req.user!.sub);
      if (!order) throw new HttpError(404, 'Order not found', 'NOT_FOUND');
      res.json({ success: true, order });
    } catch (err) {
      next(err);
    }
  },
};
