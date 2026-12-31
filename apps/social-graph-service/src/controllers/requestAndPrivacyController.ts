import type { Request, Response, NextFunction } from 'express';
import { assertUuid, getInternalServiceToken, getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { db, kafkaProducer, logger, redis } from '../config';
import { ModerationModel } from '../models/moderation';
import { RequestAndPrivacyModel, updateSocialPrivacySchema } from '../models/requestAndPrivacy';

const AUTH_SERVICE_URL = (process.env.AUTH_SERVICE_URL || 'http://localhost:3001').replace(/\/$/, '');

function formatPrivacy(row: Record<string, unknown>) {
  return {
    privateAccount: Boolean(row.private_account),
    showActivityStatus: Boolean(row.show_activity_status),
    connectContacts: Boolean(row.connect_contacts),
    whoCanMessage: String(row.who_can_message || 'everyone'),
    whoCanComment: String(row.who_can_comment || 'everyone'),
    whoCanTag: String(row.who_can_tag || 'everyone'),
  };
}

export const requestAndPrivacyController = {
  async sendRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const requesterId = req.user!.sub;
      const recipientId = assertUuid(req.params.targetUserId, 'targetUserId');
      if (requesterId === recipientId) throw new HttpError(400, 'Cannot request yourself', 'BAD_REQUEST');

      const blocked = await ModerationModel.isBlockedBetween(requesterId, recipientId);
      if (blocked) throw new HttpError(403, 'Cannot send request to blocked account', 'BLOCKED');

      const existing = await RequestAndPrivacyModel.findPendingBetween(requesterId, recipientId);
      const request = existing || (await RequestAndPrivacyModel.createRequest(requesterId, recipientId));
      if (!existing) {
        kafkaProducer
          .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, recipientId, 'follow.requested', {
            actorId: requesterId,
            recipientId,
          })
          .catch((err) => logger.warn('Failed to publish follow.requested', { error: err instanceof Error ? err.message : String(err) }));
      }
      res.status(201).json({ success: true, request });
    } catch (err) {
      next(err);
    }
  },

  async cancelRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const requesterId = req.user!.sub;
      const recipientId = assertUuid(req.params.targetUserId, 'targetUserId');
      const deleted = await db('follow_requests')
        .where({ requester_id: requesterId, recipient_id: recipientId, status: 'pending' })
        .del();
      if (!deleted) throw new HttpError(404, 'Pending follow request not found', 'NOT_FOUND');
      res.json({ success: true, cancelled: true });
    } catch (err) {
      next(err);
    }
  },

  async listIncoming(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await RequestAndPrivacyModel.listIncoming(req.user!.sub);
      const requesterIds = rows.map((r) => String(r.requester_id));
      const summaries = await getUserSummaries(redis, requesterIds);
      res.json({
        success: true,
        count: rows.length,
        requests: rows.map((r) => ({ ...r, requester: summaries.get(String(r.requester_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },

  async listOutgoing(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await RequestAndPrivacyModel.listOutgoing(req.user!.sub);
      const recipientIds = rows.map((r) => String(r.recipient_id));
      const summaries = await getUserSummaries(redis, recipientIds);
      res.json({
        success: true,
        count: rows.length,
        requests: rows.map((r) => ({ ...r, recipient: summaries.get(String(r.recipient_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },

  async acceptRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const requestId = assertUuid(req.params.requestId, 'requestId');
      const record = await RequestAndPrivacyModel.findRequestById(requestId);
      if (!record || record.recipient_id !== req.user!.sub) {
        throw new HttpError(404, 'Follow request not found', 'NOT_FOUND');
      }
      if (record.status !== 'pending') {
        throw new HttpError(409, `Follow request is already ${record.status}`, 'CONFLICT');
      }
      await RequestAndPrivacyModel.acceptRequest(record.id, record.requester_id, record.recipient_id);
      kafkaProducer
        .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, String(record.requester_id), 'follow.accepted', {
          actorId: String(record.recipient_id),
          recipientId: String(record.requester_id),
        })
        .catch((err) => logger.warn('Failed to publish follow.accepted', { error: err instanceof Error ? err.message : String(err) }));
      res.json({ success: true, status: 'accepted' });
    } catch (err) {
      next(err);
    }
  },

  async rejectRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const requestId = assertUuid(req.params.requestId, 'requestId');
      const record = await RequestAndPrivacyModel.findRequestById(requestId);
      if (!record || record.recipient_id !== req.user!.sub) {
        throw new HttpError(404, 'Follow request not found', 'NOT_FOUND');
      }
      if (record.status !== 'pending') {
        throw new HttpError(409, `Follow request is already ${record.status}`, 'CONFLICT');
      }
      await RequestAndPrivacyModel.rejectRequest(record.id);
      res.json({ success: true, status: 'rejected' });
    } catch (err) {
      next(err);
    }
  },

  async getPrivacy(req: Request, res: Response, next: NextFunction) {
    try {
      const row = await RequestAndPrivacyModel.getOrCreatePrivacy(req.user!.sub);
      res.json({ success: true, privacy: formatPrivacy(row) });
    } catch (err) {
      next(err);
    }
  },

  async updatePrivacy(req: Request, res: Response, next: NextFunction) {
    try {
      const p = updateSocialPrivacySchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (p.privateAccount !== undefined) fields.private_account = p.privateAccount;
      if (p.showActivityStatus !== undefined) fields.show_activity_status = p.showActivityStatus;
      if (p.connectContacts !== undefined) fields.connect_contacts = p.connectContacts;
      if (p.whoCanMessage !== undefined) fields.who_can_message = p.whoCanMessage;
      if (p.whoCanComment !== undefined) fields.who_can_comment = p.whoCanComment;
      if (p.whoCanTag !== undefined) fields.who_can_tag = p.whoCanTag;

      // Post visibility reads the account record, so report failure instead of showing a private account that is still public
      if (p.privateAccount !== undefined) {
        const synced = await fetch(`${AUTH_SERVICE_URL}/internal/users/${req.user!.sub}/privacy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-internal-token': getInternalServiceToken() },
          body: JSON.stringify({ isPrivate: p.privateAccount }),
          signal: AbortSignal.timeout(5000),
        })
          .then((r) => r.ok)
          .catch(() => false);
        if (!synced) {
          logger.error('Failed to sync privacy to auth-user-service', { userId: req.user!.sub });
          throw new HttpError(503, 'Could not update account privacy. Please try again.', 'PRIVACY_UPDATE_FAILED');
        }
      }
      const updated = await RequestAndPrivacyModel.updatePrivacy(req.user!.sub, fields);

      res.json({ success: true, privacy: formatPrivacy(updated) });
    } catch (err) {
      next(err);
    }
  },
};
