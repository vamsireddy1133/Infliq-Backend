import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { KAFKA_TOPICS, type MediaJobPayload } from '@infliq/shared';
import { CDN_BASE_URL, kafkaProducer, logger, s3, S3_BUCKET } from '../config';
import { isFfmpegAvailable, transcodeVideoToHlsAndThumb } from './ffmpegService';

export async function processMediaJob(data: MediaJobPayload) {
  logger.info('Processing media job', { mediaId: data.mediaId, kind: data.kind, s3Key: data.s3Key });

  const hasAwsCreds = Boolean(
    (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) ||
    process.env.NODE_ENV === 'production'
  );
  if (hasAwsCreds) {
    await s3.send(new HeadObjectCommand({ Bucket: S3_BUCKET, Key: data.s3Key }));
  }

  const cdnUrl = `${CDN_BASE_URL}/${data.s3Key}`;
  let thumbnailUrl = cdnUrl;
  let hlsUrl: string | undefined;
  let durationSeconds: number | null = null;

  if (data.kind === 'video') {
    if (hasAwsCreds && (await isFfmpegAvailable())) {
      const result = await transcodeVideoToHlsAndThumb({
        mediaId: data.mediaId,
        s3Key: data.s3Key,
      });
      thumbnailUrl = `${CDN_BASE_URL}/${result.thumbnailKey}`;
      hlsUrl = `${CDN_BASE_URL}/${result.hlsKey}`;
      durationSeconds = result.durationSeconds;
    } else {
      // Never fabricate non-existent HLS/thumbnail URLs — fall back to raw cdnUrl
      thumbnailUrl = cdnUrl;
      hlsUrl = undefined;
    }
  }

  await kafkaProducer.publishEvent(KAFKA_TOPICS.MEDIA_EVENTS, data.mediaId, 'media.processing.completed', {
    mediaId: data.mediaId,
    ownerId: data.ownerId,
    cdnUrl,
    thumbnailUrl,
    ...(hlsUrl ? { hlsUrl } : {}),
    ...(durationSeconds ? { durationSeconds } : {}),
  });

  logger.info('Media job complete and published to Kafka media.events', { mediaId: data.mediaId, cdnUrl, hlsUrl, durationSeconds });
  return { mediaId: data.mediaId, cdnUrl, thumbnailUrl, hlsUrl, durationSeconds };
}
