import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries } from '@infliq/shared';
import { redis } from '../config';
import { TimelineModel } from '../models/timeline';
import { fetchPostsBatch, rebuildHomeTimeline } from '../services/fanoutService';

export const feedController = {
  async getHomeFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);

      const cachedPostIds = await TimelineModel.getPostIds(userId, offset, limit);
      const posts =
        cachedPostIds.length > 0
          ? await fetchPostsBatch(cachedPostIds)
          : await rebuildHomeTimeline(userId, limit);

      const summaries = await getUserSummaries(redis, posts.map((p) => String(p.author_id)));
      res.json({
        success: true,
        source: cachedPostIds.length > 0 ? 'redis_cache' : 'rebuilt',
        posts: posts.map((p) => ({ ...p, author: summaries.get(String(p.author_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },
};
