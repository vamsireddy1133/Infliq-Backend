import type Redis from 'ioredis';
import type { UserSummary } from './types';

const SUMMARY_TTL_SECONDS = 60 * 60 * 24; // 24 hours

export function userSummaryKey(userId: string): string {
  return `user:summary:${userId}`;
}

export async function setUserSummary(redis: Redis, summary: UserSummary): Promise<void> {
  await redis.set(userSummaryKey(summary.id), JSON.stringify(summary), 'EX', SUMMARY_TTL_SECONDS);
}

export async function deleteUserSummary(redis: Redis, userId: string): Promise<void> {
  await redis.del(userSummaryKey(userId));
}

/**
 * Hydrates user summaries using fast Redis MGET (`user:summary:{userId}`)
 * with a graceful HTTP fallback to auth-user-service for any cache misses.
 */
export async function getUserSummaries(
  redis: Redis,
  userIds: string[],
  options?: { authServiceUrl?: string; internalToken?: string }
): Promise<Map<string, UserSummary>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const result = new Map<string, UserSummary>();
  if (uniqueIds.length === 0) return result;

  const missingIds: string[] = [];
  try {
    const keys = uniqueIds.map(userSummaryKey);
    const rawValues = await redis.mget(...keys);
    uniqueIds.forEach((id, idx) => {
      const raw = rawValues[idx];
      if (raw) {
        try {
          result.set(id, JSON.parse(raw) as UserSummary);
          return;
        } catch {
          // Malformed cache entry; fall through to HTTP fallback
        }
      }
      missingIds.push(id);
    });
  } catch {
    // Redis unavailable; gracefully fall back to HTTP for all IDs
    missingIds.push(...uniqueIds);
  }

  if (missingIds.length === 0) return result;

  const authUrl = options?.authServiceUrl || process.env.AUTH_SERVICE_URL || 'http://localhost:3001';
  const internalToken = options?.internalToken || process.env.INTERNAL_SERVICE_TOKEN || 'dev-internal-token';

  try {
    const response = await fetch(`${authUrl}/internal/users/summaries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': internalToken,
      },
      body: JSON.stringify({ userIds: missingIds }),
      signal: AbortSignal.timeout(3000),
    });

    if (response.ok) {
      const payload = (await response.json()) as { users?: UserSummary[] };
      const fetched = payload.users || [];
      const pipeline = redis.pipeline();
      for (const summary of fetched) {
        result.set(summary.id, summary);
        pipeline.set(userSummaryKey(summary.id), JSON.stringify(summary), 'EX', SUMMARY_TTL_SECONDS);
      }
      pipeline.exec().catch(() => {});
    }
  } catch {
    // Graceful degradation: return whatever was hydrated so feed/posts never crash
  }

  return result;
}
