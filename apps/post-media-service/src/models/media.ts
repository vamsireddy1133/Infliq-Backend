import { z } from 'zod';
import { db } from '../config';

export const presignSchema = z.object({
  kind: z.enum(['image', 'video']),
  mimeType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive().max(500 * 1024 * 1024),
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
