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

  if (data.kind === 'video') {
    if (hasAwsCreds && (await isFfmpegAvailable())) {
      const { thumbnailKey, hlsKey } = await transcodeVideoToHlsAndThumb({
        mediaId: data.mediaId,
        s3Key: data.s3Key,
      });
      thumbnailUrl = `${CDN_BASE_URL}/${thumbnailKey}`;
      hlsUrl = `${CDN_BASE_URL}/${hlsKey}`;
    } else {
      thumbnailUrl = `${CDN_BASE_URL}/processed/${data.mediaId}/thumb.jpg`;
      hlsUrl = `${CDN_BASE_URL}/processed/${data.mediaId}/master.m3u8`;
    }
  }

  await kafkaProducer.publishEvent(KAFKA_TOPICS.MEDIA_EVENTS, data.mediaId, 'media.processing.completed', {
    mediaId: data.mediaId,
    ownerId: data.ownerId,
    cdnUrl,
    thumbnailUrl,
    ...(hlsUrl ? { hlsUrl } : {}),
  });

  logger.info('Media job complete and published to Kafka media.events', { mediaId: data.mediaId, cdnUrl, hlsUrl });
  return { mediaId: data.mediaId, cdnUrl, thumbnailUrl, hlsUrl };
}
