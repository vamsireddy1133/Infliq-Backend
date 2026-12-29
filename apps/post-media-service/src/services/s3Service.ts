import crypto from 'crypto';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CDN_BASE_URL, s3, S3_BUCKET } from '../config';

export function buildRawS3Key(ownerId: string, kind: 'image' | 'video', mimeType: string): string {
  const ext = mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || (kind === 'video' ? 'mp4' : 'jpg');
  return `uploads/raw/${ownerId}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
}

export function buildCdnUrl(s3Key: string): string {
  return `${CDN_BASE_URL}/${s3Key}`;
}

export async function createPresignedUploadUrl(
  s3Key: string,
  mimeType: string,
  sizeBytes?: number,
  expiresIn = 300
): Promise<string> {
  return getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: s3Key,
      ContentType: mimeType,
      ...(sizeBytes ? { ContentLength: sizeBytes } : {}),
    }),
    { expiresIn }
  );
}
