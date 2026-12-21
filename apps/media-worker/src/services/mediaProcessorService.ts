import { HeadObjectCommand } from '@aws-sdk/client-s3';
import type { MediaJobPayload } from '@infliq/shared';
import { CDN_BASE_URL, INTERNAL_TOKEN, logger, POSTS_SERVICE_URL, s3, S3_BUCKET } from '../config';
import { isFfmpegAvailable, transcodeVideoToHlsAndThumb } from './ffmpegService';

export async function notifyMediaStatus(
  mediaId: string,
  payload: { status: 'processing' | 'ready' | 'failed'; cdnUrl?: string; thumbnailUrl?: string; hlsUrl?: string }
) {
  const res = await fetch(`${POSTS_SERVICE_URL}/internal/media/${mediaId}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': INTERNAL_TOKEN },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Failed to update media status (${res.status})`);
}

export async function processMediaJob(data: MediaJobPayload) {
  logger.info('Processing media job', { mediaId: data.mediaId, kind: data.kind, s3Key: data.s3Key });

  const hasAwsCreds = Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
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
      // Dev fallback when AWS/FFmpeg is not configured on local machine
      thumbnailUrl = `${CDN_BASE_URL}/processed/${data.mediaId}/thumb.jpg`;
      hlsUrl = `${CDN_BASE_URL}/processed/${data.mediaId}/master.m3u8`;
    }
  }

  await notifyMediaStatus(data.mediaId, {
    status: 'ready',
    cdnUrl,
    thumbnailUrl,
    ...(hlsUrl ? { hlsUrl } : {}),
  });

  logger.info('Media job complete', { mediaId: data.mediaId, cdnUrl, hlsUrl });
  return { mediaId: data.mediaId, cdnUrl, thumbnailUrl, hlsUrl };
}
