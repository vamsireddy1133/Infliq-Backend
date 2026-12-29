import type { Request, Response, NextFunction } from 'express';
import { assertUuid, getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger, redis } from '../config';
import { FollowModel } from '../models/follow';
import { ModerationModel } from '../models/moderation';
import { RequestAndPrivacyModel } from '../models/requestAndPrivacy';

async function isAccountPrivate(userId: string): Promise<boolean> {
  const privacy = await RequestAndPrivacyModel.getOrCreatePrivacy(userId);
  if (privacy?.private_account) return true;
  const summaries = await getUserSummaries(redis, [userId]);
  return Boolean(summaries.get(userId)?.isPrivate);
}

async function assertCanViewSocialList(viewerId: string | undefined, targetUserId: string): Promise<void> {
  if (viewerId && viewerId === targetUserId) return;
  if (viewerId) {
    const blocked = await ModerationModel.isBlockedBetween(viewerId, targetUserId);
    if (blocked) throw new HttpError(403, 'Access denied', 'BLOCKED');
  }
  const priv = await isAccountPrivate(targetUserId);
  if (priv) {
    if (!viewerId) throw new HttpError(403, 'This account is private', 'PRIVATE_ACCOUNT');
    const following = await FollowModel.isFollowing(viewerId, targetUserId);
    if (!following) throw new HttpError(403, 'This account is private', 'PRIVATE_ACCOUNT');
  }
}

export const followController = {
  async follow(req: Request, res: Response, next: NextFunction) {
    try {
      const followerId = req.user!.sub;
      const followingId = assertUuid(req.params.targetUserId, 'targetUserId');
      if (followerId === followingId) throw new HttpError(400, 'Cannot follow yourself', 'BAD_REQUEST');

      const blocked = await ModerationModel.isBlockedBetween(followerId, followingId);
      if (blocked) throw new HttpError(403, 'Cannot follow blocked account', 'BLOCKED');

      const alreadyFollowing = await FollowModel.isFollowing(followerId, followingId);
      if (alreadyFollowing) {
        res.json({ success: true, following: true, requested: false, targetUserId: followingId });
        return;
      }

      // Instagram rule: following a private account creates a pending follow request
      const priv = await isAccountPrivate(followingId);
      if (priv) {
        const existingPending = await RequestAndPrivacyModel.findPendingBetween(followerId, followingId);
        const request = existingPending || (await RequestAndPrivacyModel.createRequest(followerId, followingId));
        if (!existingPending) {
          kafkaProducer
            .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, followingId, 'follow.requested', {
              actorId: followerId,
              recipientId: followingId,
            })
            .catch((err) => logger.warn('Failed to publish follow.requested', { error: err instanceof Error ? err.message : String(err) }));
        }
        res.status(201).json({ success: true, following: false, requested: true, targetUserId: followingId, request });
        return;
      }

      const isNewFollow = await FollowModel.follow(followerId, followingId);
      if (isNewFollow) {
        kafkaProducer
          .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, followingId, 'user.followed', {
            actorId: followerId,
            recipientId: followingId,
          })
          .catch((err) => logger.warn('Failed to publish user.followed', { error: err instanceof Error ? err.message : String(err) }));
      }
      res.json({ success: true, following: true, requested: false, targetUserId: followingId });
    } catch (err) {
      next(err);
    }
  },

  async unfollow(req: Request, res: Response, next: NextFunction) {
    try {
      const followerId = req.user!.sub;
      const followingId = assertUuid(req.params.targetUserId, 'targetUserId');
      const deleted = await FollowModel.unfollow(followerId, followingId);
      if (deleted) {
        kafkaProducer
          .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, followerId, 'user.unfollowed', {
            actorId: followerId,
            targetUserId: followingId,
          })
          .catch((err) => logger.warn('Failed to publish user.unfollowed', { error: err instanceof Error ? err.message : String(err) }));
      }
      res.json({ success: true, following: false, targetUserId: followingId });
    } catch (err) {
      next(err);
    }
  },

  async getFollowers(req: Request, res: Response, next: NextFunction) {
    try {
      const targetUserId = assertUuid(req.params.userId, 'userId');
      await assertCanViewSocialList(req.user?.sub, targetUserId);

      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const q = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

      const rows = await FollowModel.getFollowers(targetUserId, q ? 200 : limit, q ? 0 : offset);
      const ids = rows.map((r) => String(r.follower_id));
      const summaries = await getUserSummaries(redis, ids);
      let followers = ids.map(
        (id) => summaries.get(id) || { id, username: 'unknown', name: '', avatar: null, isVerified: false, accountStatus: 'active' }
      );
      if (q) {
        followers = followers
          .filter((u) => u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))
          .slice(offset, offset + limit);
      }
      res.json({ success: true, followers });
    } catch (err) {
      next(err);
    }
  },

  async getFollowing(req: Request, res: Response, next: NextFunction) {
    try {
      const targetUserId = assertUuid(req.params.userId, 'userId');
      await assertCanViewSocialList(req.user?.sub, targetUserId);

      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const q = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

      const rows = await FollowModel.getFollowing(targetUserId, q ? 200 : limit, q ? 0 : offset);
      const ids = rows.map((r) => String(r.following_id));
      const summaries = await getUserSummaries(redis, ids);
      let following = ids.map(
        (id) => summaries.get(id) || { id, username: 'unknown', name: '', avatar: null, isVerified: false, accountStatus: 'active' }
      );
      if (q) {
        following = following
          .filter((u) => u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))
          .slice(offset, offset + limit);
      }
      res.json({ success: true, following });
    } catch (err) {
      next(err);
    }
  },

  async getStats(req: Request, res: Response, next: NextFunction) {
    try {
      const targetUserId = assertUuid(req.params.userId, 'userId');
      const viewerId = req.user?.sub;
      const stats = await FollowModel.getStats(targetUserId);

      let isFollowing = false;
      let isRequested = false;
      if (viewerId && viewerId !== targetUserId) {
        const [f, r] = await Promise.all([
          FollowModel.isFollowing(viewerId, targetUserId),
          RequestAndPrivacyModel.findPendingBetween(viewerId, targetUserId),
        ]);
        isFollowing = f;
        isRequested = Boolean(r);
      }

      res.json({ success: true, userId: targetUserId, ...stats, isFollowing, isRequested });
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

  async getBlockedIdsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const ids = await ModerationModel.getAllBlockedIds(req.params.userId);
      res.json({ ids });
    } catch (err) {
      next(err);
    }
  },

  async getMutedIdsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const ids = await ModerationModel.getMutedIds(req.params.userId);
      res.json({ ids });
    } catch (err) {
      next(err);
    }
  },

  async isBlockedInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const userA = String(req.query.userA || '');
      const userB = String(req.query.userB || '');
      if (!userA || !userB) {
        res.json({ blocked: false });
        return;
      }
      const blocked = Boolean(await ModerationModel.isBlockedBetween(userA, userB));
      res.json({ blocked });
    } catch (err) {
      next(err);
    }
  },

  async isFollowingInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const followerId = String(req.query.followerId || '');
      const followingId = String(req.query.followingId || '');
      const following = await FollowModel.isFollowing(followerId, followingId);
      res.json({ following });
    } catch (err) {
      next(err);
    }
  },
};
