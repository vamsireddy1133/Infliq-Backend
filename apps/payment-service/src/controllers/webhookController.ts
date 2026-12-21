import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
import { WebhookEventModel } from '../models/webhookEvent';
import { verifyEasebuzzReverseHash } from '../services/easebuzzService';

export const webhookController = {
  async easebuzz(req: Request, res: Response, next: NextFunction) {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (!verifyEasebuzzReverseHash(body)) {
        throw new HttpError(401, 'Invalid Easebuzz reverse hash', 'INVALID_SIGNATURE');
      }

      const txnid = body.txnid ? String(body.txnid) : null;
      const easepayid = body.easepayid ? String(body.easepayid) : null;
      const rawStatus = String(body.status || '').toLowerCase();
      const eventId = `${txnid || crypto.randomUUID()}:${rawStatus || 'event'}`;

      const nextStatus =
        rawStatus === 'success'
          ? 'captured'
          : rawStatus === 'failure' || rawStatus === 'usercancelled' || rawStatus === 'dropped'
            ? 'failed'
            : rawStatus === 'refunded'
              ? 'refunded'
              : null;

      await WebhookEventModel.recordAndApply({
        provider: 'easebuzz',
        eventId,
        eventType: `easebuzz.${rawStatus || 'unknown'}`,
        providerOrderId: txnid,
        providerPaymentId: easepayid,
        nextStatus,
        payload: body,
      });

      res.json({ received: true, txnid, status: nextStatus || rawStatus });
    } catch (err) {
      next(err);
    }
  },
};
