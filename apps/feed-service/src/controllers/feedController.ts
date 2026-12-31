import type { Request, Response, NextFunction } from 'express';
import { createPostViewerFilter, getUserSummaries } from '@infliq/shared';
import { ENGAGEMENT_SERVICE_URL, redis, SOCIAL_SERVICE_URL } from '../config';
import { TimelineModel } from '../models/timeline';
import {
  fetchBlockedIds,
  fetchCachedChannelPosts,
  fetchFollowedCelebrityPosts,
  fetchMutedIds,
  fetchPostsBatch,
  rebuildHomeTimeline,
} from '../services/fanoutService';

// Runs after the shared channel caches, which hold posts for every viewer
const onlyViewable = createPostViewerFilter(redis, SOCIAL_SERVICE_URL);

async function fetchEngagementMetrics(
  postIds: string[],
  authHeader?: string
): Promise<Record<string, Record<string, unknown>>> {
  if (postIds.length === 0) return {};
  try {
    const res = await fetch(`${ENGAGEMENT_SERVICE_URL}/api/engagement/posts/metrics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authHeader ? { Authorization: authHeader } : {}),
      },
      body: JSON.stringify({ postIds: postIds.slice(0, 100) }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return {};
    const data = (await res.json()) as { metrics?: Record<string, Record<string, unknown>> };
    return data.metrics || {};
  } catch {
    return {};
  }
}

async function hydrateFeedPosts(
  posts: Array<Record<string, unknown>>,
  viewerId?: string,
  authHeader?: string
) {
  if (posts.length === 0) return [];
  const authorIds = posts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
  const postIds = posts.map((p) => String(p.id));
  const [summaries, metricsMap] = await Promise.all([
    getUserSummaries(redis, authorIds),
    fetchEngagementMetrics(postIds, authHeader),
  ]);

  return posts.map((p) => {
    const isAnon = Boolean(p.is_anonymous);
    const isOwner = Boolean(viewerId && String(p.author_id) === viewerId);
    const metrics = metricsMap[String(p.id)] || {
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      savesCount: 0,
      repostsCount: 0,
      isLiked: false,
      isSaved: false,
      isReposted: false,
    };
    return {
      ...p,
      author_id: isAnon && !isOwner ? null : p.author_id,
      author: isAnon ? null : summaries.get(String(p.author_id)) || null,
      ...metrics,
    };
  });
}

export const feedController = {
  async getHomeFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const refresh = req.query.refresh === 'true';

      if (refresh && offset === 0) {
        await TimelineModel.clearTimeline(userId);
      }

      const [timelineExists, cachedPostIds, blockedSet, mutedSet] = await Promise.all([
        TimelineModel.exists(userId),
        TimelineModel.getPostIds(userId, offset, limit),
        fetchBlockedIds(userId),
        fetchMutedIds(userId),
      ]);

      // Fix infinite scroll loop: only rebuild when offset === 0 and timeline is cold
      let basePosts: Array<Record<string, unknown>> = [];
      let source = 'hybrid_redis_cache';
      let followingCount: number | undefined;

      if (cachedPostIds.length > 0) {
        basePosts = await fetchPostsBatch(cachedPostIds);
      } else if (offset === 0 && !timelineExists) {
        const rebuilt = await rebuildHomeTimeline(userId, limit);
        basePosts = rebuilt.posts;
        followingCount = rebuilt.followingCount;
        source = 'rebuilt';
      } else if (timelineExists) {
        // Past end of following timeline -> return empty page cleanly
        res.json({
          success: true,
          source: 'end_of_timeline',
          hasMore: false,
          nextOffset: offset,
          posts: [],
        });
        return;
      }

      const celebrityPosts = offset === 0 ? await fetchFollowedCelebrityPosts(userId, limit) : [];

      const mergedMap = new Map<string, Record<string, unknown>>();
      for (const p of [...basePosts, ...celebrityPosts]) {
        const authorId = String(p.author_id || '');
        if (authorId && authorId !== userId && (blockedSet.has(authorId) || mutedSet.has(authorId))) continue;
        if (p.visibility === 'private' && authorId !== userId) continue;
        if (p.is_anonymous && authorId !== userId) continue;
        mergedMap.set(String(p.id), p);
      }

      let posts = Array.from(mergedMap.values())
        .sort((a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime())
        .slice(0, limit);
      // Paging follows the stored timeline, so hidden posts must not end the feed early
      const timelineCount = posts.length;
      posts = await onlyViewable(posts, userId);

      // Instagram-style "For You" suggested public feed backfill for new/low-follow accounts
      // so posting 1 own post doesn't collapse the entire For You feed down to 1 item
      let isSuggestedFallback = false;
      if ((timelineCount === 0 && !timelineExists) || (offset === 0 && posts.length < limit && (followingCount ?? 0) === 0)) {
        const { posts: publicPosts } = await fetchCachedChannelPosts({
          cacheKey: `feed:channel:explore:all:${offset}:${limit}`,
          limit,
          offset,
          bypassCache: refresh,
        });
        const seenIds = new Set(posts.map((p) => String(p.id)));
        const candidates = publicPosts.filter((p) => {
          const id = String(p.id);
          if (seenIds.has(id)) return false;
          const authorId = String(p.author_id || '');
          if (authorId && authorId !== userId && (blockedSet.has(authorId) || mutedSet.has(authorId))) return false;
          if (p.visibility !== 'public' && authorId !== userId) return false;
          if (p.is_anonymous && authorId !== userId) return false;
          if (p.type === 'story') return false;
          return true;
        });
        const suggested = await onlyViewable(candidates, userId);
        if (suggested.length > 0) {
          posts = [...posts, ...suggested].slice(0, limit);
          source = posts.length === suggested.length ? 'suggested_for_you' : 'following_plus_suggested';
          isSuggestedFallback = true;
        }
      }

      res.json({
        success: true,
        source,
        isSuggestedFallback,
        hasMore: Math.max(timelineCount, posts.length) === limit,
        nextOffset: offset + Math.max(timelineCount, posts.length),
        ...(followingCount !== undefined ? { followingCount } : {}),
        posts: await hydrateFeedPosts(posts, userId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },

  async getVerifiedFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const bypassCache = req.query.refresh === 'true';
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:channel:verified:${offset}:${limit}`,
        feedChannel: 'verified',
        limit,
        offset,
        bypassCache,
      });
      const viewerId = req.user?.sub;
      const blockedSet = viewerId ? await fetchBlockedIds(viewerId) : new Set<string>();
      const visible = await onlyViewable(
        posts.filter((p) => !blockedSet.has(String(p.author_id || ''))),
        viewerId
      );
      res.json({
        success: true,
        source: cached ? 'redis_cache' : 'upstream',
        hasMore: posts.length === limit,
        posts: await hydrateFeedPosts(visible, viewerId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },

  async getGlobalPulseFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const city = req.query.city ? String(req.query.city).trim() : undefined;
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
      const radius = req.query.radius !== undefined ? Number(req.query.radius) : undefined;
      const bypassCache = req.query.refresh === 'true' || Boolean(city || lat !== undefined);
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:channel:global_pulse:${city || 'all'}:${lat ?? 'n'}:${lng ?? 'n'}:${radius ?? 'n'}:${offset}:${limit}`,
        feedChannel: 'global_pulse',
        city,
        lat,
        lng,
        radius,
        limit,
        offset,
        bypassCache,
      });
      const viewerId = req.user?.sub;
      const blockedSet = viewerId ? await fetchBlockedIds(viewerId) : new Set<string>();
      const visible = await onlyViewable(
        posts.filter((p) => !blockedSet.has(String(p.author_id || ''))),
        viewerId
      );
      res.json({
        success: true,
        source: cached ? 'redis_cache' : 'upstream',
        hasMore: posts.length === limit,
        posts: await hydrateFeedPosts(visible, viewerId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },

  async getGhostNotesFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const bypassCache = req.query.refresh === 'true';
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:channel:ghost_note:${offset}:${limit}`,
        feedChannel: 'ghost_note',
        limit,
        offset,
        bypassCache,
      });
      const viewerId = req.user?.sub;
      const blockedSet = viewerId ? await fetchBlockedIds(viewerId) : new Set<string>();
      const visible = await onlyViewable(
        posts.filter((p) => !blockedSet.has(String(p.author_id || ''))),
        viewerId
      );
      res.json({
        success: true,
        source: cached ? 'redis_cache' : 'upstream',
        hasMore: posts.length === limit,
        posts: await hydrateFeedPosts(visible, viewerId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },

  async getExploreFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 24), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const hashtag = req.query.hashtag ? String(req.query.hashtag) : undefined;
      const tab = req.query.tab ? String(req.query.tab) : undefined;
      const bypassCache = req.query.refresh === 'true';

      const feedChannel =
        tab === 'verified'
          ? 'verified'
          : tab === 'ghost_note'
            ? 'ghost_note'
            : tab === 'global_pulse'
              ? 'global_pulse'
              : undefined;

      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:explore:${tab || 'all'}:${category || 'all'}:${hashtag || 'none'}:${offset}:${limit}`,
        feedChannel,
        category,
        hashtag,
        limit,
        offset,
        bypassCache,
      });
      const viewerId = req.user?.sub;
      const blockedSet = viewerId ? await fetchBlockedIds(viewerId) : new Set<string>();
      const visible = await onlyViewable(
        posts.filter((p) => !blockedSet.has(String(p.author_id || ''))),
        viewerId
      );
      res.json({
        success: true,
        source: cached ? 'redis_cache' : 'upstream',
        hasMore: posts.length === limit,
        posts: await hydrateFeedPosts(visible, viewerId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },

  async getShortsFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const bypassCache = req.query.refresh === 'true';
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:shorts:${offset}:${limit}`,
        type: 'short',
        limit,
        offset,
        bypassCache,
      });
      const viewerId = req.user?.sub;
      const blockedSet = viewerId ? await fetchBlockedIds(viewerId) : new Set<string>();
      const visible = await onlyViewable(
        posts.filter((p) => !blockedSet.has(String(p.author_id || ''))),
        viewerId
      );
      res.json({
        success: true,
        source: cached ? 'redis_cache' : 'upstream',
        hasMore: posts.length === limit,
        shorts: await hydrateFeedPosts(visible, viewerId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },

  async getVisionFeed(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const bypassCache = req.query.refresh === 'true';
      const { posts, cached } = await fetchCachedChannelPosts({
        cacheKey: `feed:vision:${category || 'all'}:${offset}:${limit}`,
        type: 'vision',
        category,
        limit,
        offset,
        bypassCache,
      });
      const viewerId = req.user?.sub;
      const blockedSet = viewerId ? await fetchBlockedIds(viewerId) : new Set<string>();
      const visible = await onlyViewable(
        posts.filter((p) => !blockedSet.has(String(p.author_id || ''))),
        viewerId
      );
      res.json({
        success: true,
        source: cached ? 'redis_cache' : 'upstream',
        hasMore: posts.length === limit,
        videos: await hydrateFeedPosts(visible, viewerId, req.headers.authorization),
      });
    } catch (err) {
      next(err);
    }
  },
};
