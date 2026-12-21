import { db, logger, redis } from '../config';

export type MetricField = 'likes_count' | 'comments_count' | 'shares_count' | 'saves_count';

export interface PostCounts {
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  savesCount: number;
}

const METRICS_TTL_SECONDS = 3600; // 1 hour

// Atomic Redis Lua script: increments field ONLY if hash exists, clamps at >= 0, refreshes TTL.
// Returns new integer value, or -1 if hash was missing/expired (signaling caller to hydrate from Postgres).
const CLAMPED_HINCRBY_LUA = `
local key = KEYS[1]
local field = ARGV[1]
local delta = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
if redis.call('EXISTS', key) == 0 then
  return -1
end
local nextVal = redis.call('HINCRBY', key, field, delta)
if nextVal < 0 then
  redis.call('HSET', key, field, 0)
  nextVal = 0
end
redis.call('EXPIRE', key, ttl)
return nextVal
`;

export function metricsKey(postId: string): string {
  return `post:metrics:${postId}`;
}

async function fetchCountsFromPostgres(postIds: string[]): Promise<Map<string, PostCounts>> {
  const result = new Map<string, PostCounts>();
  if (postIds.length === 0) return result;

  const [likes, comments, shares, saves] = await Promise.all([
    db('post_likes').whereIn('post_id', postIds).groupBy('post_id').select('post_id').count('* as count'),
    db('comments').whereIn('post_id', postIds).andWhere({ status: 'active' }).groupBy('post_id').select('post_id').count('* as count'),
    db('post_shares').whereIn('post_id', postIds).groupBy('post_id').select('post_id').count('* as count'),
    db('post_saves').whereIn('post_id', postIds).groupBy('post_id').select('post_id').count('* as count'),
  ]);

  const toMap = (rows: Array<Record<string, unknown>>) =>
    new Map(rows.map((r) => [String(r.post_id), Number(r.count || 0)]));

  const likesMap = toMap(likes);
  const commentsMap = toMap(comments);
  const sharesMap = toMap(shares);
  const savesMap = toMap(saves);

  for (const id of postIds) {
    result.set(id, {
      likesCount: likesMap.get(id) || 0,
      commentsCount: commentsMap.get(id) || 0,
      sharesCount: sharesMap.get(id) || 0,
      savesCount: savesMap.get(id) || 0,
    });
  }
  return result;
}

async function writeCountsToRedis(countsMap: Map<string, PostCounts>): Promise<void> {
  if (countsMap.size === 0) return;
  try {
    const pipeline = redis.pipeline();
    for (const [postId, c] of countsMap.entries()) {
      const key = metricsKey(postId);
      pipeline.hset(key, {
        likes_count: String(c.likesCount),
        comments_count: String(c.commentsCount),
        shares_count: String(c.sharesCount),
        saves_count: String(c.savesCount),
      });
      pipeline.expire(key, METRICS_TTL_SECONDS);
    }
    await pipeline.exec();
  } catch (err) {
    logger.warn('Failed to populate Redis post:metrics cache', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Hydrates engagement counts for a batch of postIds using a single Redis pipeline,
 * querying Postgres ONLY for cache misses and repopulating Redis.
 */
export async function getCachedBatchCounts(postIds: string[]): Promise<Map<string, PostCounts>> {
  const uniqueIds = Array.from(new Set(postIds.filter(Boolean)));
  const result = new Map<string, PostCounts>();
  if (uniqueIds.length === 0) return result;

  const missingIds: string[] = [];
  try {
    const pipeline = redis.pipeline();
    for (const id of uniqueIds) {
      pipeline.hgetall(metricsKey(id));
    }
    const responses = await pipeline.exec();
    uniqueIds.forEach((id, idx) => {
      const entry = responses?.[idx];
      const err = entry?.[0];
      const hash = entry?.[1] as Record<string, string> | undefined;
      if (!err && hash && Object.keys(hash).length > 0) {
        result.set(id, {
          likesCount: Math.max(0, Number(hash.likes_count || 0)),
          commentsCount: Math.max(0, Number(hash.comments_count || 0)),
          sharesCount: Math.max(0, Number(hash.shares_count || 0)),
          savesCount: Math.max(0, Number(hash.saves_count || 0)),
        });
      } else {
        missingIds.push(id);
      }
    });
  } catch {
    missingIds.push(...uniqueIds);
  }

  if (missingIds.length > 0) {
    const fromDb = await fetchCountsFromPostgres(missingIds);
    for (const [id, counts] of fromDb.entries()) {
      result.set(id, counts);
    }
    await writeCountsToRedis(fromDb);
  }

  return result;
}

/**
 * Atomically adjusts a single metric field in Redis (clamped >= 0).
 * If the Redis hash was missing/expired (returns -1), hydrates from Postgres (which already
 * reflects the committed DB change) and populates Redis so the returned count is always accurate.
 */
export async function adjustCachedMetric(
  postId: string,
  field: MetricField,
  delta: number
): Promise<number> {
  try {
    const updated = Number(
      await redis.eval(CLAMPED_HINCRBY_LUA, 1, metricsKey(postId), field, String(delta), String(METRICS_TTL_SECONDS))
    );
    if (updated >= 0) {
      return updated;
    }
  } catch {
    // Fall through to Postgres hydration
  }

  // Cache miss / expired hash -> hydrate accurate counts directly from Postgres and warm Redis
  const fromDb = await fetchCountsFromPostgres([postId]);
  await writeCountsToRedis(fromDb);
  const counts = fromDb.get(postId);
  if (!counts) return 0;
  if (field === 'likes_count') return counts.likesCount;
  if (field === 'comments_count') return counts.commentsCount;
  if (field === 'shares_count') return counts.sharesCount;
  return counts.savesCount;
}
