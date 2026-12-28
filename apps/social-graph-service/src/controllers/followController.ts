import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger, redis } from '../config';
import { FollowModel } from '../models/follow';
import { ModerationModel } from '../models/moderation';

export const followController = {
  async follow(req: Request, res: Response, next: NextFunction) {
    try {
      const followerId = req.user!.sub;
      const followingId = req.params.targetUserId;
      if (followerId === followingId) throw new HttpError(400, 'Cannot follow yourself', 'BAD_REQUEST');

      const blocked = await ModerationModel.isBlockedBetween(followerId, followingId);
      if (blocked) throw new HttpError(403, 'Cannot follow blocked account', 'BLOCKED');

      await FollowModel.follow(followerId, followingId);
      kafkaProducer
        .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, followingId, 'user.followed', {
          actorId: followerId,
          recipientId: followingId,
        })
        .catch((err) => logger.warn('Failed to publish user.followed', { error: err instanceof Error ? err.message : String(err) }));
      res.json({ success: true, following: true, targetUserId: followingId });
    } catch (err) {
      next(err);
    }
  },

  async unfollow(req: Request, res: Response, next: NextFunction) {
    try {
      await FollowModel.unfollow(req.user!.sub, req.params.targetUserId);
      res.json({ success: true, following: false, targetUserId: req.params.targetUserId });
    } catch (err) {
      next(err);
    }
  },

  async getFollowers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await FollowModel.getFollowers(req.params.userId, limit, offset);
      const ids = rows.map((r) => String(r.follower_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({
        success: true,
        followers: ids.map((id) => summaries.get(id) || { id, username: 'unknown', name: '', avatar: null, isVerified: false, accountStatus: 'active' }),
      });
    } catch (err) {
      next(err);
    }
  },

  async getFollowing(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await FollowModel.getFollowing(req.params.userId, limit, offset);
      const ids = rows.map((r) => String(r.following_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({
        success: true,
        following: ids.map((id) => summaries.get(id) || { id, username: 'unknown', name: '', avatar: null, isVerified: false, accountStatus: 'active' }),
      });
    } catch (err) {
      next(err);
    }
  },

  async getStats(req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await FollowModel.getStats(req.params.userId);
      res.json({ success: true, userId: req.params.userId, ...stats });
    } catch (err) {
      next(err);
    }
  },

  async getFollowingIdsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await FollowModel.getFollowingIds(req.params.userId);
      res.json({ ids: rows.map((r) => String(r.following_id)) });
    } catch (err) {
      next(err);
    }
  },

  async getFollowerIdsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await FollowModel.getFollowerIds(req.params.userId);
      res.json({ ids: rows.map((r) => String(r.follower_id)) });
    } catch (err) {
      next(err);
    }
  },

  async getFollowerCountInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const count = await FollowModel.getFollowerCount(req.params.userId);
      res.json({ userId: req.params.userId, count });
    } catch (err) {
      next(err);
    }
  },

  async getCelebrityFollowingInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const threshold = Math.max(Number(req.query.threshold || 10000), 1);
      const ids = await FollowModel.getCelebrityFollowingIds(req.params.userId, threshold);
      res.json({ ids });
    } catch (err) {
      next(err);
    }
  },
};
