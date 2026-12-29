import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError } from '@infliq/shared';
import { mediaQueue } from '../config';
import {
  MediaModel,
  mediaStatusSchema,
  multipartCompleteSchema,
  multipartInitSchema,
  presignSchema,
} from '../models/media';
import {
  abortMultipartUpload,
  buildCdnUrl,
  buildRawS3Key,
  completeMultipartUpload,
  createPresignedPartUrl,
  createPresignedUploadUrl,
  initMultipartUpload,
} from '../services/s3Service';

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

  // Chunked S3 Multipart Upload Init (up to 4 GB for 30-min+ Vision long videos)
  async initMultipart(req: Request, res: Response, next: NextFunction) {
    try {
      const { mimeType, sizeBytes, partSizeBytes } = multipartInitSchema.parse(req.body);
      const ownerId = req.user!.sub;
      const s3Key = buildRawS3Key(ownerId, 'video', mimeType);
      const cdnUrl = buildCdnUrl(s3Key);

      const uploadId = await initMultipartUpload(s3Key, mimeType);
      const asset = await MediaModel.create({
        owner_id: ownerId,
        kind: 'video',
        mime_type: mimeType,
        size_bytes: sizeBytes,
        s3_key: s3Key,
        cdn_url: cdnUrl,
        upload_id: uploadId,
      });

      const totalParts = Math.max(1, Math.ceil(sizeBytes / partSizeBytes));
      // Pre-sign first up to 50 parts (500 MB) immediately; remaining parts fetched via /part-url on demand
      const initialCount = Math.min(totalParts, 50);
      const partUrls = await Promise.all(
        Array.from({ length: initialCount }, async (_, i) => ({
          partNumber: i + 1,
          uploadUrl: await createPresignedPartUrl(s3Key, uploadId, i + 1, 3600),
        }))
      );

      res.status(201).json({
        success: true,
        mediaId: asset.id,
        uploadId,
        s3Key,
        cdnUrl,
        partSizeBytes,
        totalParts,
        partUrls,
        expiresInSeconds: 3600,
      });
    } catch (err) {
      next(err);
    }
  },

  async signMultipartPart(req: Request, res: Response, next: NextFunction) {
    try {
      const mediaId = assertUuid(req.params.mediaId, 'mediaId');
      const { partNumber } = z.object({ partNumber: z.number().int().min(1).max(10000) }).parse(req.body);
      const asset = await MediaModel.findByIdAndOwner(mediaId, req.user!.sub);
      if (!asset || !asset.upload_id) {
        throw new HttpError(404, 'Active multipart upload not found', 'NOT_FOUND');
      }

      const uploadUrl = await createPresignedPartUrl(asset.s3_key, asset.upload_id, partNumber, 3600);
      res.json({ success: true, mediaId: asset.id, partNumber, uploadUrl, expiresInSeconds: 3600 });
    } catch (err) {
      next(err);
    }
  },

  async completeMultipart(req: Request, res: Response, next: NextFunction) {
    try {
      const mediaId = assertUuid(req.params.mediaId, 'mediaId');
      const { parts } = multipartCompleteSchema.parse(req.body);
      const asset = await MediaModel.findByIdAndOwner(mediaId, req.user!.sub);
      if (!asset || !asset.upload_id) {
        throw new HttpError(404, 'Active multipart upload not found', 'NOT_FOUND');
      }

      await completeMultipartUpload(asset.s3_key, asset.upload_id, parts);
      await MediaModel.updateStatus(asset.id, { status: 'processing', upload_id: null });
      await mediaQueue.add('process-media', {
        mediaId: asset.id,
        ownerId: asset.owner_id,
        s3Key: asset.s3_key,
        mimeType: asset.mime_type,
        kind: asset.kind,
      });

      res.json({ success: true, mediaId: asset.id, status: 'processing', cdnUrl: asset.cdn_url });
    } catch (err) {
      next(err);
    }
  },

  async abortMultipart(req: Request, res: Response, next: NextFunction) {
    try {
      const mediaId = assertUuid(req.params.mediaId, 'mediaId');
      const asset = await MediaModel.findByIdAndOwner(mediaId, req.user!.sub);
      if (!asset || !asset.upload_id) {
        throw new HttpError(404, 'Active multipart upload not found', 'NOT_FOUND');
      }

      await abortMultipartUpload(asset.s3_key, asset.upload_id).catch(() => {});
      await MediaModel.updateStatus(asset.id, { status: 'failed', upload_id: null });
      res.json({ success: true, mediaId: asset.id, aborted: true });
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
