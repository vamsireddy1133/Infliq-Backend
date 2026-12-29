import { z } from 'zod';
import { db } from '../config';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB (single-PUT)
const MAX_LONG_VIDEO_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB (Vision multipart upload: 30m - 4h videos)
const MIN_PART_BYTES = 5 * 1024 * 1024; // 5 MB (S3 multipart minimum)
const DEFAULT_PART_BYTES = 10 * 1024 * 1024; // 10 MB

export const multipartInitSchema = z
  .object({
    mimeType: z.string().min(3).max(100),
    sizeBytes: z.number().int().positive().max(MAX_LONG_VIDEO_BYTES),
    partSizeBytes: z.number().int().min(MIN_PART_BYTES).max(100 * 1024 * 1024).default(DEFAULT_PART_BYTES),
  })
  .refine((v) => ALLOWED_VIDEO_MIMES.has(v.mimeType.trim().toLowerCase()), {
    message: 'Unsupported video MIME type (allowed: video/mp4, video/quicktime, video/webm)',
    path: ['mimeType'],
  });

export const multipartCompleteSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        eTag: z.string().min(1).max(200),
      })
    )
    .min(1)
    .max(10000),
});

export const presignSchema = z
  .object({
    kind: z.enum(['image', 'video']),
    mimeType: z.string().min(3).max(100),
    sizeBytes: z.number().int().positive().max(MAX_VIDEO_BYTES),
  })
  .superRefine((val, ctx) => {
    const mime = val.mimeType.trim().toLowerCase();
    if (val.kind === 'image') {
      if (!ALLOWED_IMAGE_MIMES.has(mime)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Unsupported image MIME type' });
      }
      if (val.sizeBytes > MAX_IMAGE_BYTES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sizeBytes'], message: 'Image exceeds 25 MB limit' });
      }
    } else if (!ALLOWED_VIDEO_MIMES.has(mime)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Unsupported video MIME type' });
    }
  });

export const mediaStatusSchema = z.object({
  status: z.enum(['processing', 'ready', 'failed']),
  cdnUrl: z.string().url().optional(),
  thumbnailUrl: z.string().url().optional(),
  hlsUrl: z.string().url().optional(),
});

export const MediaModel = {
  async create(data: {
    owner_id: string;
    kind: string;
    mime_type: string;
    size_bytes: number;
    s3_key: string;
    cdn_url: string;
    upload_id?: string | null;
  }) {
    const [asset] = await db('media_assets')
      .insert({ ...data, status: 'pending_upload' })
      .returning('*');
    return asset;
  },

  findByIdAndOwner(id: string, ownerId: string) {
    return db('media_assets').where({ id, owner_id: ownerId }).first();
  },

  findByIds(ids: string[]) {
    return db('media_assets').whereIn('id', ids);
  },

  async updateStatus(id: string, fields: Record<string, unknown>) {
    const [updated] = await db('media_assets')
      .where({ id })
      .update({ ...fields, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },
};
