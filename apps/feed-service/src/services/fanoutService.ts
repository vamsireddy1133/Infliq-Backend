import { INTERNAL_TOKEN, logger, POSTS_SERVICE_URL, redis, SOCIAL_SERVICE_URL, subscriber } from '../config';
import { TimelineModel } from '../models/timeline';

export function startFanoutSubscriber(): void {
  subscriber.subscribe('events:post.created').catch((err) =>
    logger.warn('Failed to subscribe to post.created', { error: err.message })
  );

  subscriber.on('message', async (_channel, message) => {
    try {
      const { postId, authorId, createdAt } = JSON.parse(message) as {
        postId: string;
        authorId: string;
        createdAt: number;
      };
      const res = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/follower-ids/${authorId}`, {
        headers: { 'x-internal-token': INTERNAL_TOKEN },
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return;
      const { ids } = (await res.json()) as { ids: string[] };
      await TimelineModel.pushToTimelines([authorId, ...(ids || [])], postId, createdAt);
    } catch (err) {
      logger.warn('Feed fan-out error', { error: err instanceof Error ? err.message : String(err) });
    }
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
