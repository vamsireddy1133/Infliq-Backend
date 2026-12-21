import { createMediaWorker, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger } from './config';
import { processMediaJob } from './services/mediaProcessorService';

const worker = createMediaWorker(async (job) => processMediaJob(job.data));

worker.on('ready', () => logger.info('media-worker ready (BullMQ FFmpeg + Kafka media.events)'));
worker.on('failed', async (job, err) => {
  const maxAttempts = job?.opts.attempts ?? 1;
  logger.error('Media job failed', {
    jobId: job?.id,
    mediaId: job?.data?.mediaId,
    attemptsMade: job?.attemptsMade,
    maxAttempts,
    error: err.message,
  });

  if (job?.data?.mediaId && job.attemptsMade >= maxAttempts) {
    await kafkaProducer
      .publishEvent(KAFKA_TOPICS.MEDIA_EVENTS, job.data.mediaId, 'media.processing.failed', {
        mediaId: job.data.mediaId,
        ownerId: job.data.ownerId,
        error: err.message,
      })
      .catch((kafkaErr) =>
        logger.error('Failed to publish media.processing.failed to Kafka', {
          mediaId: job.data.mediaId,
          error: kafkaErr instanceof Error ? kafkaErr.message : String(kafkaErr),
        })
      );
  }
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    Promise.allSettled([worker.close(), kafkaProducer.disconnect()]).finally(() => process.exit(0));
  });
}
