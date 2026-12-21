import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { WebhookEventModel } from '../models/webhookEvent';
import { verifyRazorpaySignature, verifyStripeSignature } from '../services/signatureService';

export const webhookController = {
  async razorpay(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody || Buffer.from('');
      verifyRazorpaySignature(rawBody, String(req.headers['x-razorpay-signature'] || ''));

      const eventId = String(req.headers['x-razorpay-event-id'] || crypto.randomUUID());
      const eventType = String(req.body?.event || 'unknown');
      const providerOrderId = req.body?.payload?.payment?.entity?.order_id || null;
      const providerPaymentId = req.body?.payload?.payment?.entity?.id || null;

      const nextStatus =
        eventType === 'payment.captured'
          ? 'captured'
          : eventType === 'payment.failed'
            ? 'failed'
            : eventType === 'refund.processed'
              ? 'refunded'
              : null;

      await WebhookEventModel.recordAndApply({
        provider: 'razorpay',
        eventId,
        eventType,
        providerOrderId,
        providerPaymentId,
        nextStatus,
        payload: req.body || {},
      });

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  },

  async stripe(req: Request, res: Response, next: NextFunction) {
    try {
      verifyStripeSignature(String(req.headers['stripe-signature'] || ''));

      const eventId = String(req.body?.id || crypto.randomUUID());
      const eventType = String(req.body?.type || 'unknown');
      const providerOrderId = req.body?.data?.object?.id || null;

      const nextStatus =
        eventType === 'payment_intent.succeeded'
          ? 'captured'
          : eventType === 'payment_intent.payment_failed'
            ? 'failed'
            : eventType === 'charge.refunded'
              ? 'refunded'
              : null;

      await WebhookEventModel.recordAndApply({
        provider: 'stripe',
        eventId,
        eventType,
        providerOrderId,
        nextStatus,
        payload: req.body || {},
      });

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  },
};
