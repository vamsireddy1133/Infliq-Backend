import { setUserSummary, type UserSummary } from '@infliq/shared';
import { logger, redis } from '../config';

export async function syncUserSummaryCache(summary: UserSummary): Promise<void> {
  await setUserSummary(redis, summary).catch((err) =>
    logger.warn('Failed to sync Redis user:summary cache', { userId: summary.id, error: err.message })
  );
}
