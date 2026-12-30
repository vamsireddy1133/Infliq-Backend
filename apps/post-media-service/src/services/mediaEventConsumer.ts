import { KAFKA_TOPICS, runKafkaConsumer, type KafkaConsumerHandle } from '@infliq/shared';
import { db, logger, redis } from '../config';
import { MediaModel } from '../models/media';

export async function startMediaEventConsumer(): Promise<KafkaConsumerHandle> {
  return runKafkaConsumer({
    clientId: 'post-media-service',
    groupId: 'post-media-service-group',
    topics: [KAFKA_TOPICS.MEDIA_EVENTS],
    redis,
    logger,
    onEvent: async (envelope) => {
      const payload = envelope.payload as {
        mediaId?: string;
        cdnUrl?: string;
        thumbnailUrl?: string;
        hlsUrl?: string;
        durationSeconds?: number;
        error?: string;
      };
      if (!payload.mediaId) return;

      if (envelope.eventType === 'media.processing.completed') {
        await MediaModel.updateStatus(payload.mediaId, {
          status: 'ready',
          ...(payload.cdnUrl ? { cdn_url: payload.cdnUrl } : {}),
          ...(payload.thumbnailUrl ? { thumbnail_url: payload.thumbnailUrl } : {}),
          ...(payload.hlsUrl ? { hls_url: payload.hlsUrl } : {}),
        });
        if (payload.durationSeconds && Number(payload.durationSeconds) > 0) {
          await db('posts')
            .whereRaw('media_ids::jsonb @> ?::jsonb', [JSON.stringify([payload.mediaId])])
            .andWhere((qb) => qb.whereNull('duration_seconds').orWhere('duration_seconds', '<=', 0))
            .update({ duration_seconds: Math.round(Number(payload.durationSeconds)), updated_at: db.fn.now() })
            .catch(() => {});
        }
        logger.info('Updated media status to ready from Kafka', {
          mediaId: payload.mediaId,
          durationSeconds: payload.durationSeconds ?? null,
        });
      } else if (envelope.eventType === 'media.processing.failed') {
        await MediaModel.updateStatus(payload.mediaId, { status: 'failed' });
        logger.warn('Updated media status to failed from Kafka', {
          mediaId: payload.mediaId,
          error: payload.error,
        });
      }
    },
  });
}
