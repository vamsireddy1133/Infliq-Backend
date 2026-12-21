import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { redis } from '../config';
import { ModerationModel } from '../models/moderation';

export const moderationController = {
  async block(req: Request, res: Response, next: NextFunction) {
    try {
      const blockerId = req.user!.sub;
      const blockedId = req.params.targetUserId;
      if (blockerId === blockedId) throw new HttpError(400, 'Cannot block yourself', 'BAD_REQUEST');
      await ModerationModel.blockAndSeverFollows(blockerId, blockedId);
      res.json({ success: true, blocked: true });
    } catch (err) {
      next(err);
    }
  },

  async unblock(req: Request, res: Response, next: NextFunction) {
    try {
      await ModerationModel.unblock(req.user!.sub, req.params.targetUserId);
      res.json({ success: true, blocked: false });
    } catch (err) {
      next(err);
    }
  },

  async listBlocked(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await ModerationModel.listBlocked(req.user!.sub);
      const ids = rows.map((r) => String(r.blocked_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({ success: true, blocked: ids.map((id) => summaries.get(id) || { id }) });
    } catch (err) {
      next(err);
    }
  },

  async mute(req: Request, res: Response, next: NextFunction) {
    try {
      await ModerationModel.mute(req.user!.sub, req.params.targetUserId);
      res.json({ success: true, muted: true });
    } catch (err) {
      next(err);
    }
  },

  async unmute(req: Request, res: Response, next: NextFunction) {
    try {
      await ModerationModel.unmute(req.user!.sub, req.params.targetUserId);
      res.json({ success: true, muted: false });
    } catch (err) {
      next(err);
    }
  },

  async listMuted(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await ModerationModel.listMuted(req.user!.sub);
      const ids = rows.map((r) => String(r.muted_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({ success: true, muted: ids.map((id) => summaries.get(id) || { id }) });
    } catch (err) {
      next(err);
    }
  },
};
