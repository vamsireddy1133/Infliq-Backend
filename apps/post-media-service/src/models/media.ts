import { z } from 'zod';
import { db } from '../config';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB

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
