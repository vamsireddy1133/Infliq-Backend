import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { redis } from '../config';
import { ModerationModel } from '../models/moderation';
import { RequestAndPrivacyModel, updateSocialPrivacySchema } from '../models/requestAndPrivacy';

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
      const recipientId = req.params.targetUserId;
      if (requesterId === recipientId) throw new HttpError(400, 'Cannot request yourself', 'BAD_REQUEST');

      const blocked = await ModerationModel.isBlockedBetween(requesterId, recipientId);
      if (blocked) throw new HttpError(403, 'Cannot send request to blocked account', 'BLOCKED');

      const request = await RequestAndPrivacyModel.createRequest(requesterId, recipientId);
      res.status(201).json({ success: true, request });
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
      const record = await RequestAndPrivacyModel.findRequestById(req.params.requestId);
      if (!record || record.recipient_id !== req.user!.sub) {
        throw new HttpError(404, 'Follow request not found', 'NOT_FOUND');
      }
      await RequestAndPrivacyModel.acceptRequest(record.id, record.requester_id, record.recipient_id);
      res.json({ success: true, status: 'accepted' });
    } catch (err) {
      next(err);
    }
  },

  async rejectRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const record = await RequestAndPrivacyModel.findRequestById(req.params.requestId);
      if (!record || record.recipient_id !== req.user!.sub) {
        throw new HttpError(404, 'Follow request not found', 'NOT_FOUND');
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

      const updated = await RequestAndPrivacyModel.updatePrivacy(req.user!.sub, fields);
      res.json({ success: true, privacy: formatPrivacy(updated) });
    } catch (err) {
      next(err);
    }
  },
};
