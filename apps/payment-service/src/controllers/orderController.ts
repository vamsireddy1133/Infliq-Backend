import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
import { createOrderSchema, OrderModel, verifyPaymentSchema } from '../models/order';
import { initiateEasebuzzPayment } from '../services/easebuzzService';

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

      const txnid = `INF${Date.now()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const easebuzz = await initiateEasebuzzPayment({
        txnid,
        amountMinor: input.amountMinor,
        productinfo: input.purpose,
        firstname: input.firstname,
        email: input.email,
        phone: input.phone,
        surl: input.surl,
        furl: input.furl,
      });

      const order = await OrderModel.create({
        user_id: userId,
        idempotency_key: idempotencyKey,
        provider: 'easebuzz',
        provider_order_id: txnid,
        amount_minor: input.amountMinor,
        currency: input.currency,
        purpose: input.purpose,
        metadata: JSON.stringify(input.metadata),
      });

      res.status(201).json({
        success: true,
        order,
        checkout: {
          provider: 'easebuzz',
          txnid,
          accessKey: easebuzz.accessKey,
          paymentUrl: easebuzz.paymentUrl,
          live: easebuzz.live,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async verifyOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const { easepayid, status } = verifyPaymentSchema.parse(req.body);
      const order = await OrderModel.findByIdAndUser(req.params.id, req.user!.sub);
      if (!order) throw new HttpError(404, 'Order not found', 'NOT_FOUND');

      const nextStatus = status === 'success' ? 'captured' : 'failed';
      const updated = await OrderModel.markStatus(order.id, nextStatus, easepayid);
      res.json({ success: true, order: updated });
    } catch (err) {
      next(err);
    }
  },

  async refundOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const order = await OrderModel.findByIdAndUser(req.params.id, req.user!.sub);
      if (!order) throw new HttpError(404, 'Order not found', 'NOT_FOUND');
      if (order.status !== 'captured') {
        throw new HttpError(400, 'Only captured orders can be refunded', 'INVALID_STATE');
      }
      const updated = await OrderModel.markStatus(order.id, 'refunded');
      res.json({ success: true, order: updated });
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
