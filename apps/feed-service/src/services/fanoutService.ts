import {
  KAFKA_TOPICS,
  runKafkaConsumer,
  setUserSummary,
  type KafkaConsumerHandle,
  type UserSummary,
} from '@infliq/shared';
import {
  CELEBRITY_FOLLOWER_THRESHOLD,
  INTERNAL_TOKEN,
  logger,
  POSTS_SERVICE_URL,
  redis,
  SOCIAL_SERVICE_URL,
} from '../config';
import { TimelineModel } from '../models/timeline';

async function fetchSocialIds(path: string): Promise<string[]> {
  try {
    const res = await fetch(`${SOCIAL_SERVICE_URL}${path}`, {
      headers: { 'x-internal-token': INTERNAL_TOKEN },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { ids?: string[] };
    return Array.isArray(data.ids) ? data.ids : [];
  } catch {
    return [];
  }
}

async function fetchFollowerCount(authorId: string): Promise<number> {
  const res = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/follower-count/${authorId}`, {
    headers: { 'x-internal-token': INTERNAL_TOKEN },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return 0;
  const data = (await res.json()) as { count?: number };
  return Number(data.count || 0);
}

async function fetchFollowerIds(authorId: string): Promise<string[]> {
  return fetchSocialIds(`/internal/social/follower-ids/${authorId}`);
}

export async function fetchBlockedIds(userId: string): Promise<Set<string>> {
  return new Set(await fetchSocialIds(`/internal/social/blocked-ids/${userId}`));
}

export async function fetchMutedIds(userId: string): Promise<Set<string>> {
  return new Set(await fetchSocialIds(`/internal/social/muted-ids/${userId}`));
}

async function evictPublicFeedCaches(): Promise<void> {
  try {
    const patterns = ['feed:explore:*', 'feed:channel:*', 'feed:shorts:*', 'feed:vision:*'];
    for (const pattern of patterns) {
      const keys = await redis.keys(pattern);
      if (keys.length > 0) await redis.del(...keys);
    }
  } catch {
    // non-fatal
  }
}

export async function startFeedEventConsumer(): Promise<KafkaConsumerHandle> {
  return runKafkaConsumer({
    clientId: 'feed-service',
    groupId: 'feed-service-group',
    topics: [KAFKA_TOPICS.POST_EVENTS, KAFKA_TOPICS.USER_EVENTS, KAFKA_TOPICS.ENGAGEMENT_EVENTS],
    redis,
    logger,
    onEvent: async (envelope) => {
      if (envelope.eventType === 'post.created') {
        const { postId, authorId, createdAt, visibility } = envelope.payload as {
          postId: string;
          authorId: string;
          createdAt: number;
          visibility?: string;
        };
        if (visibility === 'private') return;
        const followerCount = await fetchFollowerCount(authorId);
        if (followerCount >= CELEBRITY_FOLLOWER_THRESHOLD) {
          await TimelineModel.pushToTimelines([authorId], postId, createdAt || Date.now());
          return;
        }
        const followerIds = await fetchFollowerIds(authorId);
        await TimelineModel.pushToTimelines([authorId, ...followerIds], postId, createdAt || Date.now());
        await evictPublicFeedCaches();
        return;
      }

      if (envelope.eventType === 'post.deleted' || envelope.eventType === 'post.archived') {
        const { postId, authorId } = envelope.payload as { postId: string; authorId: string };
        const followerCount = await fetchFollowerCount(authorId);
        if (followerCount >= CELEBRITY_FOLLOWER_THRESHOLD) {
          await TimelineModel.removeFromTimelines([authorId], postId);
        } else {
          const followerIds = await fetchFollowerIds(authorId);
          await TimelineModel.removeFromTimelines([authorId, ...followerIds], postId);
        }
        await evictPublicFeedCaches();
        return;
      }

      if (envelope.eventType === 'user.followed' || envelope.eventType === 'user.unfollowed' || envelope.eventType === 'user.blocked') {
        const payload = envelope.payload as { actorId?: string; targetUserId?: string; recipientId?: string };
        if (payload.actorId) await TimelineModel.clearTimeline(payload.actorId);
        if (envelope.eventType === 'user.blocked' && payload.targetUserId) {
          await TimelineModel.clearTimeline(payload.targetUserId);
        }
        return;
      }

      if (envelope.eventType === 'user.profile.updated') {
        const { user } = envelope.payload as { user?: UserSummary };
        if (user?.id) {
          await setUserSummary(redis, user);
        }
      }
    },
  });
}

export async function fetchFollowedCelebrityPosts(
  userId: string,
  limit: number
): Promise<Array<Record<string, unknown>>> {
  const cacheKey = `feed:celeb-merge:${userId}:${limit}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as Array<Record<string, unknown>>;
  } catch {
    // Proceed to upstream fetch
  }

  try {
    const celebRes = await fetch(
      `${SOCIAL_SERVICE_URL}/internal/social/celebrity-following/${userId}?threshold=${CELEBRITY_FOLLOWER_THRESHOLD}`,
      {
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!celebRes.ok) return [];
    const { ids } = (await celebRes.json()) as { ids?: string[] };
    if (!ids || ids.length === 0) {
      await redis.set(cacheKey, '[]', 'EX', 60).catch(() => {});
      return [];
    }

    const postsRes = await fetch(`${POSTS_SERVICE_URL}/internal/posts/by-authors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-token': INTERNAL_TOKEN },
      body: JSON.stringify({ authorIds: ids.slice(0, 450), limit }),
      signal: AbortSignal.timeout(4000),
    });
    if (!postsRes.ok) return [];
    const data = (await postsRes.json()) as { posts?: Array<Record<string, unknown>> };
    const posts = data.posts || [];
    await redis.set(cacheKey, JSON.stringify(posts), 'EX', 60).catch(() => {});
    return posts;
  } catch {
    return [];
  }
}

export async function fetchPostsBatch(postIds: string[]): Promise<Array<Record<string, unknown>>> {
  if (postIds.length === 0) return [];
  const res = await fetch(`${POSTS_SERVICE_URL}/internal/posts/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': INTERNAL_TOKEN },
    body: JSON.stringify({ postIds: postIds.slice(0, 100) }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { posts: Array<Record<string, unknown>> };
  const byId = new Map(data.posts.map((p) => [String(p.id), p]));
  return postIds.map((id) => byId.get(id)).filter(Boolean) as Array<Record<string, unknown>>;
}

export async function rebuildHomeTimeline(
  userId: string,
  limit: number
): Promise<{ posts: Array<Record<string, unknown>>; followingCount: number }> {
  const [followingIds, blockedSet, mutedSet] = await Promise.all([
    fetchSocialIds(`/internal/social/following-ids/${userId}`),
    fetchBlockedIds(userId),
    fetchMutedIds(userId),
  ]);

  const visibleFollowing = followingIds.filter((id) => !blockedSet.has(id) && !mutedSet.has(id));
  const authorIds = Array.from(new Set([userId, ...visibleFollowing]));

  // Chunk into batches of 450 so users following 500+ accounts never hit post-media-service's max(500) cap
  const allPosts: Array<Record<string, unknown>> = [];
  for (let i = 0; i < authorIds.length; i += 450) {
    const chunk = authorIds.slice(i, i + 450);
    const postsRes = await fetch(`${POSTS_SERVICE_URL}/internal/posts/by-authors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-token': INTERNAL_TOKEN },
      body: JSON.stringify({ authorIds: chunk, limit: Math.min(limit * 2, 100) }),
      signal: AbortSignal.timeout(4000),
    });
    if (postsRes.ok) {
      const data = (await postsRes.json()) as { posts?: Array<Record<string, unknown>> };
      if (data.posts) allPosts.push(...data.posts);
    }
  }

  const deduped = Array.from(new Map(allPosts.map((p) => [String(p.id), p])).values()).sort(
    (a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime()
  );

  TimelineModel.warmTimeline(userId, deduped);
  return { posts: deduped.slice(0, limit), followingCount: followingIds.length };
}

export async function fetchCachedChannelPosts(params: {
  cacheKey: string;
  type?: string;
  feedChannel?: string;
  category?: string;
  hashtag?: string;
  city?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  limit: number;
  offset: number;
  bypassCache?: boolean;
}): Promise<{ posts: Array<Record<string, unknown>>; cached: boolean }> {
  if (!params.bypassCache) {
    try {
      const cached = await redis.get(params.cacheKey);
      if (cached) {
        return { posts: JSON.parse(cached) as Array<Record<string, unknown>>, cached: true };
      }
    } catch {
      // Fall through to upstream
    }
  }

  const qs = new URLSearchParams();
  if (params.type) qs.set('type', params.type);
  if (params.feedChannel) qs.set('feedChannel', params.feedChannel);
  if (params.category) qs.set('category', params.category);
  if (params.hashtag) qs.set('hashtag', params.hashtag);
  if (params.city) qs.set('city', params.city);
  if (typeof params.lat === 'number' && !Number.isNaN(params.lat)) qs.set('lat', String(params.lat));
  if (typeof params.lng === 'number' && !Number.isNaN(params.lng)) qs.set('lng', String(params.lng));
  if (typeof params.radius === 'number' && !Number.isNaN(params.radius)) qs.set('radius', String(params.radius));
  qs.set('limit', String(params.limit));
  qs.set('offset', String(params.offset));

  const res = await fetch(`${POSTS_SERVICE_URL}/internal/posts/query?${qs.toString()}`, {
    headers: { 'x-internal-token': INTERNAL_TOKEN },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return { posts: [], cached: false };
  const data = (await res.json()) as { posts: Array<Record<string, unknown>> };
  const posts = data.posts || [];

  await redis.set(params.cacheKey, JSON.stringify(posts), 'EX', 60).catch(() => {});
  return { posts, cached: false };
}
