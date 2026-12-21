import {
  KAFKA_TOPICS,
  runKafkaConsumer,
  setUserSummary,
  type KafkaConsumerHandle,
  type UserSummary,
} from '@infliq/shared';
import { INTERNAL_TOKEN, logger, POSTS_SERVICE_URL, redis, SOCIAL_SERVICE_URL } from '../config';
import { TimelineModel } from '../models/timeline';

async function fetchFollowerIds(authorId: string): Promise<string[]> {
  const res = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/follower-ids/${authorId}`, {
    headers: { 'x-internal-token': INTERNAL_TOKEN },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch follower IDs for ${authorId} (${res.status})`);
  }
  const { ids } = (await res.json()) as { ids: string[] };
  return ids || [];
}

/**
 * Durable Kafka consumer (`feed-service-group`) replacing fire-and-forget Redis Pub/Sub.
 * Multi-replica feed-service instances share partition load without duplicating fan-out work.
 */
export async function startFeedEventConsumer(): Promise<KafkaConsumerHandle> {
  return runKafkaConsumer({
    clientId: 'feed-service',
    groupId: 'feed-service-group',
    topics: [KAFKA_TOPICS.POST_EVENTS, KAFKA_TOPICS.USER_EVENTS],
    redis,
    logger,
    onEvent: async (envelope) => {
      if (envelope.eventType === 'post.created') {
        const { postId, authorId, createdAt } = envelope.payload as {
          postId: string;
          authorId: string;
          createdAt: number;
        };
        const followerIds = await fetchFollowerIds(authorId);
        await TimelineModel.pushToTimelines([authorId, ...followerIds], postId, createdAt || Date.now());
        return;
      }

      if (envelope.eventType === 'post.deleted' || envelope.eventType === 'post.archived') {
        const { postId, authorId } = envelope.payload as { postId: string; authorId: string };
        const followerIds = await fetchFollowerIds(authorId);
        await TimelineModel.removeFromTimelines([authorId, ...followerIds], postId);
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

export async function fetchPostsBatch(postIds: string[]): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`${POSTS_SERVICE_URL}/internal/posts/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': INTERNAL_TOKEN },
    body: JSON.stringify({ postIds }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { posts: Array<Record<string, unknown>> };
  const byId = new Map(data.posts.map((p) => [String(p.id), p]));
  return postIds.map((id) => byId.get(id)).filter(Boolean) as Array<Record<string, unknown>>;
}

export async function rebuildHomeTimeline(userId: string, limit: number): Promise<Array<Record<string, unknown>>> {
  const followRes = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/following-ids/${userId}`, {
    headers: { 'x-internal-token': INTERNAL_TOKEN },
    signal: AbortSignal.timeout(3000),
  });
  const followingIds = followRes.ok ? ((await followRes.json()) as { ids: string[] }).ids : [];
  const authorIds = Array.from(new Set([userId, ...followingIds]));

  const postsRes = await fetch(`${POSTS_SERVICE_URL}/internal/posts/by-authors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': INTERNAL_TOKEN },
    body: JSON.stringify({ authorIds, limit }),
    signal: AbortSignal.timeout(4000),
  });
  if (!postsRes.ok) return [];
  const data = (await postsRes.json()) as { posts: Array<Record<string, unknown>> };
  const posts = data.posts || [];
  TimelineModel.warmTimeline(userId, posts);
  return posts;
}

export async function fetchCachedChannelPosts(params: {
  cacheKey: string;
  type?: string;
  feedChannel?: string;
  category?: string;
  limit: number;
  offset: number;
}): Promise<{ posts: Array<Record<string, unknown>>; cached: boolean }> {
  try {
    const cachedRaw = await redis.get(params.cacheKey);
    if (cachedRaw) {
      return { posts: JSON.parse(cachedRaw) as Array<Record<string, unknown>>, cached: true };
    }
  } catch {
    // Proceed to upstream fetch
  }

  const qs = new URLSearchParams();
  if (params.type) qs.set('type', params.type);
  if (params.feedChannel) qs.set('feedChannel', params.feedChannel);
  if (params.category) qs.set('category', params.category);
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
