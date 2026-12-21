import { createMediaWorker } from '@infliq/shared';
import { logger } from './config';
import { notifyMediaStatus, processMediaJob } from './services/mediaProcessorService';

const worker = createMediaWorker(async (job) => processMediaJob(job.data));

worker.on('ready', () => logger.info('media-worker ready and listening on BullMQ'));
worker.on('failed', async (job, err) => {
  logger.error('Media job failed', { jobId: job?.id, mediaId: job?.data?.mediaId, error: err.message });
  if (job?.data?.mediaId && job.attemptsMade >= (job.opts.attempts || 3)) {
    await notifyMediaStatus(job.data.mediaId, { status: 'failed' }).catch(() => {});
  }
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    worker.close().finally(() => process.exit(0));
  });
}
