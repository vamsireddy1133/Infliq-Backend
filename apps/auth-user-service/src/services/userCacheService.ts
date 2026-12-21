import { KAFKA_TOPICS, setUserSummary, type UserSummary } from '@infliq/shared';
import { kafkaProducer, logger, redis } from '../config';

export async function syncUserSummaryCache(summary: UserSummary): Promise<void> {
  // 1. Immediate Redis cache update for <5ms local consistency
  await setUserSummary(redis, summary).catch((err) =>
    logger.warn('Failed to sync Redis user:summary cache directly', { userId: summary.id, error: err.message })
  );

  // 2. Durable Kafka user.events broadcast so consumers recover even if Redis blipped
  await kafkaProducer
    .publishEvent(KAFKA_TOPICS.USER_EVENTS, summary.id, 'user.profile.updated', {
      user: summary,
    })
    .catch((err) =>
      logger.warn('Failed to publish user.profile.updated to Kafka', { userId: summary.id, error: err.message })
    );
}
