import { Queue, Worker, type Processor } from 'bullmq';
import { getBullRedisOptions } from './redis';
import type { MediaJobPayload } from './types';

export const MEDIA_QUEUE_NAME = 'infliq-media-processing';

export function createMediaQueue(redisUrl?: string): Queue<MediaJobPayload> {
  return new Queue<MediaJobPayload>(MEDIA_QUEUE_NAME, {
    connection: getBullRedisOptions(redisUrl),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 500,
      removeOnFail: 1000,
    },
  });
}

export function createMediaWorker(
  processor: Processor<MediaJobPayload>,
  redisUrl?: string
): Worker<MediaJobPayload> {
  return new Worker<MediaJobPayload>(MEDIA_QUEUE_NAME, processor, {
    connection: getBullRedisOptions(redisUrl),
    concurrency: Number(process.env.MEDIA_WORKER_CONCURRENCY || 4),
  });
}
