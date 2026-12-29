import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
import { mediaQueue } from '../config';
import { MediaModel, mediaStatusSchema, presignSchema } from '../models/media';
import { buildCdnUrl, buildRawS3Key, createPresignedUploadUrl } from '../services/s3Service';

export const mediaController = {
  async presign(req: Request, res: Response, next: NextFunction) {
    try {
      const { kind, mimeType, sizeBytes } = presignSchema.parse(req.body);
      const ownerId = req.user!.sub;
      const s3Key = buildRawS3Key(ownerId, kind, mimeType);
      const cdnUrl = buildCdnUrl(s3Key);

      const asset = await MediaModel.create({
        owner_id: ownerId,
        kind,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        s3_key: s3Key,
        cdn_url: cdnUrl,
      });

      const uploadUrl = await createPresignedUploadUrl(s3Key, mimeType, sizeBytes, 300);
      res.json({ success: true, mediaId: asset.id, s3Key, uploadUrl, cdnUrl, expiresInSeconds: 300 });
    } catch (err) {
      next(err);
    }
  },

  async completeUpload(req: Request, res: Response, next: NextFunction) {
    try {
      const asset = await MediaModel.findByIdAndOwner(req.params.mediaId, req.user!.sub);
      if (!asset) throw new HttpError(404, 'Media asset not found', 'NOT_FOUND');

      await MediaModel.updateStatus(asset.id, { status: 'processing' });
      await mediaQueue.add('process-media', {
        mediaId: asset.id,
        ownerId: asset.owner_id,
        s3Key: asset.s3_key,
        mimeType: asset.mime_type,
        kind: asset.kind,
      });

      res.json({ success: true, mediaId: asset.id, status: 'processing' });
    } catch (err) {
      next(err);
    }
  },

  async getStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const asset = await MediaModel.findByIdAndOwner(req.params.mediaId, req.user!.sub);
      if (!asset) throw new HttpError(404, 'Media asset not found', 'NOT_FOUND');
      res.json({ success: true, media: asset });
    } catch (err) {
      next(err);
    }
  },

  async updateStatusInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const data = mediaStatusSchema.parse(req.body);
      const updated = await MediaModel.updateStatus(req.params.mediaId, {
        status: data.status,
        ...(data.cdnUrl ? { cdn_url: data.cdnUrl } : {}),
        ...(data.thumbnailUrl ? { thumbnail_url: data.thumbnailUrl } : {}),
        ...(data.hlsUrl ? { hls_url: data.hlsUrl } : {}),
      });
      if (!updated) throw new HttpError(404, 'Media not found', 'NOT_FOUND');
      res.json({ success: true, media: updated });
    } catch (err) {
      next(err);
    }
  },
};
