import type { Request, Response, NextFunction } from 'express';
import { assertUuid, getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger, redis } from '../config';
import { ModerationModel } from '../models/moderation';

export const moderationController = {
  async block(req: Request, res: Response, next: NextFunction) {
    try {
      const blockerId = req.user!.sub;
      const blockedId = assertUuid(req.params.targetUserId, 'targetUserId');
      if (blockerId === blockedId) throw new HttpError(400, 'Cannot block yourself', 'BAD_REQUEST');
      await ModerationModel.blockAndSeverFollows(blockerId, blockedId);
      kafkaProducer
        .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, blockerId, 'user.blocked', {
          actorId: blockerId,
          targetUserId: blockedId,
        })
        .catch((err) => logger.warn('Failed to publish user.blocked', { error: err instanceof Error ? err.message : String(err) }));
      res.json({ success: true, blocked: true });
    } catch (err) {
      next(err);
    }
  },

  async unblock(req: Request, res: Response, next: NextFunction) {
    try {
      const blockedId = assertUuid(req.params.targetUserId, 'targetUserId');
      await ModerationModel.unblock(req.user!.sub, blockedId);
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
      const muterId = req.user!.sub;
      const mutedId = assertUuid(req.params.targetUserId, 'targetUserId');
      if (muterId === mutedId) throw new HttpError(400, 'Cannot mute yourself', 'BAD_REQUEST');
      await ModerationModel.mute(muterId, mutedId);
      res.json({ success: true, muted: true });
    } catch (err) {
      next(err);
    }
  },

  async unmute(req: Request, res: Response, next: NextFunction) {
    try {
      const mutedId = assertUuid(req.params.targetUserId, 'targetUserId');
      await ModerationModel.unmute(req.user!.sub, mutedId);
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
