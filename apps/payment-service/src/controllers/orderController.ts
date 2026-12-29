import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { assertUuid, HttpError } from '@infliq/shared';
import { EASEBUZZ_KEY, EASEBUZZ_SALT } from '../config';
import { createOrderSchema, OrderModel, verifyPaymentSchema } from '../models/order';
import { initiateEasebuzzPayment, verifyEasebuzzReverseHash } from '../services/easebuzzService';

export const orderController = {
  async createOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const rawKey = String(req.headers['idempotency-key'] || '').trim() || crypto.randomUUID();
      // Scope Idempotency-Key strictly to the authenticated user to prevent cross-user replay leaks
      const scopedIdempotencyKey = `${userId}:${rawKey}`;
      const input = createOrderSchema.parse(req.body);

      const existing = await OrderModel.findByIdempotencyKey(scopedIdempotencyKey);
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
        idempotency_key: scopedIdempotencyKey,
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
      const orderId = assertUuid(req.params.id, 'orderId');
      const { easepayid, status } = verifyPaymentSchema.parse(req.body);
      const order = await OrderModel.findByIdAndUser(orderId, req.user!.sub);
      if (!order) throw new HttpError(404, 'Order not found', 'NOT_FOUND');

      if (status === 'success') {
        const providerConfigured = Boolean(EASEBUZZ_KEY && EASEBUZZ_SALT);
        if (process.env.NODE_ENV === 'production' && !providerConfigured) {
          throw new HttpError(
            503,
            'Payment provider keys are not configured; cannot verify payment',
            'PAYMENT_PROVIDER_UNCONFIGURED'
          );
        }
        if (providerConfigured) {
          const hashOk = verifyEasebuzzReverseHash({
            ...req.body,
            txnid: order.provider_order_id,
            status,
          });
          if (!hashOk) {
            throw new HttpError(400, 'Invalid Easebuzz payment signature', 'INVALID_PAYMENT_SIGNATURE');
          }
        }
      }

      const nextStatus = status === 'success' ? 'captured' : 'failed';
      const updated = await OrderModel.markStatus(order.id, nextStatus, easepayid);
      res.json({ success: true, order: updated });
    } catch (err) {
      next(err);
    }
  },

  async refundOrder(req: Request, res: Response, next: NextFunction) {
    try {
      if (req.user!.role !== 'admin' && req.user!.role !== 'moderator') {
        throw new HttpError(403, 'Refunds require admin approval', 'FORBIDDEN');
      }
      const orderId = assertUuid(req.params.id, 'orderId');
      const order = await OrderModel.findByIdAndUser(orderId, req.user!.sub);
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
      const orderId = assertUuid(req.params.id, 'orderId');
      const order = await OrderModel.findByIdAndUser(orderId, req.user!.sub);
      if (!order) throw new HttpError(404, 'Order not found', 'NOT_FOUND');
      res.json({ success: true, order });
    } catch (err) {
      next(err);
    }
  },
};
