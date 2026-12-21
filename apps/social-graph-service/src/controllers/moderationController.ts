import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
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
};
