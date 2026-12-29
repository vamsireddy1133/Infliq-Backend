import crypto from 'crypto';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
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

export async function initMultipartUpload(s3Key: string, mimeType: string): Promise<string> {
  const res = await s3.send(
    new CreateMultipartUploadCommand({
      Bucket: S3_BUCKET,
      Key: s3Key,
      ContentType: mimeType,
    })
  );
  if (!res.UploadId) throw new Error('Failed to initialize S3 multipart upload');
  return res.UploadId;
}

export async function createPresignedPartUrl(
  s3Key: string,
  uploadId: string,
  partNumber: number,
  expiresIn = 3600
): Promise<string> {
  return getSignedUrl(
    s3,
    new UploadPartCommand({
      Bucket: S3_BUCKET,
      Key: s3Key,
      UploadId: uploadId,
      PartNumber: partNumber,
    }),
    { expiresIn }
  );
}

export async function completeMultipartUpload(
  s3Key: string,
  uploadId: string,
  parts: Array<{ partNumber: number; eTag: string }>
): Promise<void> {
  const sorted = [...parts]
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((p) => ({ PartNumber: p.partNumber, ETag: p.eTag }));

  await s3.send(
    new CompleteMultipartUploadCommand({
      Bucket: S3_BUCKET,
      Key: s3Key,
      UploadId: uploadId,
      MultipartUpload: { Parts: sorted },
    })
  );
}

export async function abortMultipartUpload(s3Key: string, uploadId: string): Promise<void> {
  await s3.send(
    new AbortMultipartUploadCommand({
      Bucket: S3_BUCKET,
      Key: s3Key,
      UploadId: uploadId,
    })
  );
}
