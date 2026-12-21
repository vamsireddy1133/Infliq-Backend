import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries } from '@infliq/shared';
import { redis } from '../config';
import { TimelineModel } from '../models/timeline';
import {
  fetchCachedChannelPosts,
  fetchFollowedCelebrityPosts,
  fetchPostsBatch,
  rebuildHomeTimeline,
} from '../services/fanoutService';

async function hydrateFeedPosts(posts: Array<Record<string, unknown>>) {
  if (posts.length === 0) return [];
  const authorIds = posts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
  const summaries = await getUserSummaries(redis, authorIds);
  return posts.map((p) => ({
    ...p,
    author: p.is_anonymous ? null : summaries.get(String(p.author_id)) || null,
  }));
}

// Covers Mobile & Web Figma feeds: Home, Verified, Global Pulse, Ghost Notes, Explore, Shorts, Vision
export const feedController = {
  async getHomeFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);

      const cachedPostIds = await TimelineModel.getPostIds(userId, offset, limit);
      const [basePosts, celebrityPosts] = await Promise.all([
        cachedPostIds.length > 0 ? fetchPostsBatch(cachedPostIds) : rebuildHomeTimeline(userId, limit),
        offset === 0 ? fetchFollowedCelebrityPosts(userId, limit) : Promise.resolve([]),
      ]);

      // Merge normal fan-out timeline with pulled celebrity posts, deduplicate & sort newest-first
      const mergedMap = new Map<string, Record<string, unknown>>();
      for (const p of [...basePosts, ...celebrityPosts]) {
        mergedMap.set(String(p.id), p);
      }
      const posts = Array.from(mergedMap.values())
        .sort((a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime())
        .slice(0, limit);

      res.json({
        success: true,
        source: cachedPostIds.length > 0 ? 'hybrid_redis_cache' : 'rebuilt',
        posts: await hydrateFeedPosts(posts),
      });
    } catch (err) {
      next(err);
    }
  },

  async getVerifiedFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:channel:verified:${offset}:${limit}`,
        feedChannel: 'verified',
        limit,
        offset,
      });
      res.json({ success: true, source: cached ? 'redis_cache' : 'upstream', posts: await hydrateFeedPosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async getGlobalPulseFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:channel:global_pulse:${offset}:${limit}`,
        feedChannel: 'global_pulse',
        limit,
        offset,
      });
      res.json({ success: true, source: cached ? 'redis_cache' : 'upstream', posts: await hydrateFeedPosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async getGhostNotesFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:channel:ghost_note:${offset}:${limit}`,
        feedChannel: 'ghost_note',
        limit,
        offset,
      });
      res.json({ success: true, source: cached ? 'redis_cache' : 'upstream', posts: await hydrateFeedPosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async getExploreFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 24), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const tab = req.query.tab ? String(req.query.tab) : undefined;
      const feedChannel = tab === 'verified' ? 'verified' : tab === 'ghost_note' ? 'ghost_note' : undefined;

      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:explore:${tab || 'all'}:${category || 'all'}:${offset}:${limit}`,
        feedChannel,
        category,
        limit,
        offset,
      });
      res.json({ success: true, source: cached ? 'redis_cache' : 'upstream', posts: await hydrateFeedPosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async getShortsFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:shorts:${offset}:${limit}`,
        type: 'short',
        limit,
        offset,
      });
      res.json({ success: true, source: cached ? 'redis_cache' : 'upstream', shorts: await hydrateFeedPosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async getVisionFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:vision:${category || 'all'}:${offset}:${limit}`,
        type: 'vision',
        category,
        limit,
        offset,
      });
      res.json({ success: true, source: cached ? 'redis_cache' : 'upstream', videos: await hydrateFeedPosts(posts) });
    } catch (err) {
      next(err);
    }
  },
};
