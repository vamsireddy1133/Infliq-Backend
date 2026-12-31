import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { db, kafkaProducer, logger, mediaQueue, redis } from '../config';
import { MediaModel } from '../models/media';
import { extractHashtagsFromText, PostModel } from '../models/post';
import { assertCanAccessPost, onlyViewable } from '../services/postAccess';

const createVisionSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(5000).optional(),
  caption: z.string().max(5000).optional(),
  mediaId: z.string().uuid(),
  thumbnailMediaId: z.string().uuid().nullable().optional(),
  category: z.string().trim().max(60).default(''),
  hashtags: z.array(z.string().max(60)).max(30).default([]),
  durationSeconds: z.number().int().min(1).max(14400).nullable().optional(), // up to 4 hours (e.g. 30 min = 1800s)
  chapters: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        startSeconds: z.number().int().min(0).max(14400),
      })
    )
    .max(50)
    .default([]),
  location: z.string().max(140).default(''),
  taggedUserIds: z.array(z.string().uuid()).max(30).default([]),
  visibility: z.enum(['public', 'followers', 'private']).default('public'),
  hideLikeCount: z.boolean().default(false),
  hideShareCount: z.boolean().default(false),
  commentsDisabled: z.boolean().default(false),
});

const watchProgressSchema = z.object({
  positionSeconds: z.number().int().min(0).max(14400),
  durationSeconds: z.number().int().min(0).max(14400).optional(),
});

async function hydrateVisionList(rows: Array<Record<string, unknown>>, viewerId?: string) {
  if (rows.length === 0) return [];
  const authorIds = rows.map((r) => String(r.author_id));
  const mediaIds = Array.from(
    new Set(
      rows.flatMap((r) => {
        const list = Array.isArray(r.media_ids) ? (r.media_ids as string[]).map(String) : [];
        if (r.thumbnail_media_id) list.push(String(r.thumbnail_media_id));
        return list;
      })
    )
  );
  const postIds = rows.map((r) => String(r.id));

  const [summaries, mediaRows, progressRows] = await Promise.all([
    getUserSummaries(redis, authorIds),
    mediaIds.length > 0 ? MediaModel.findByIds(mediaIds) : Promise.resolve([]),
    viewerId
      ? db('vision_watch_progress').where({ user_id: viewerId }).whereIn('post_id', postIds)
      : Promise.resolve([]),
  ]);

  const mediaMap = new Map<string, Record<string, unknown>>();
  for (const m of mediaRows as Array<Record<string, unknown>>) mediaMap.set(String(m.id), m);

  const progressMap = new Map<string, Record<string, unknown>>();
  for (const p of progressRows as Array<Record<string, unknown>>) progressMap.set(String(p.post_id), p);

  return rows.map((r) => {
    const ids = Array.isArray(r.media_ids) ? (r.media_ids as string[]) : [];
    const primaryMedia = ids[0] ? mediaMap.get(String(ids[0])) || null : null;
    const customThumb = r.thumbnail_media_id ? mediaMap.get(String(r.thumbnail_media_id)) || null : null;
    const prog = progressMap.get(String(r.id));

    return {
      id: r.id,
      type: 'vision',
      title: r.title || '',
      description: r.caption || '',
      category: r.category || '',
      hashtags: r.hashtags || [],
      durationSeconds: r.duration_seconds ? Number(r.duration_seconds) : null,
      chapters: Array.isArray(r.chapters) ? r.chapters : [],
      viewsCount: Number(r.views_count || 0),
      visibility: r.visibility,
      hideLikeCount: Boolean(r.hide_like_count),
      hideShareCount: Boolean(r.hide_share_count),
      commentsDisabled: Boolean(r.comments_disabled),
      location: r.location || '',
      createdAt: r.created_at,
      author: summaries.get(String(r.author_id)) || null,
      playback: primaryMedia
        ? {
            mediaId: primaryMedia.id,
            status: primaryMedia.status,
            hlsUrl: primaryMedia.hls_url || null,
            cdnUrl: primaryMedia.cdn_url || null,
            thumbnailUrl: (customThumb && customThumb.cdn_url) || primaryMedia.thumbnail_url || null,
            mimeType: primaryMedia.mime_type,
            sizeBytes: Number(primaryMedia.size_bytes || 0),
          }
        : null,
      watchProgress: prog
        ? {
            positionSeconds: Number(prog.position_seconds || 0),
            durationSeconds: Number(prog.duration_seconds || r.duration_seconds || 0),
            completed: Boolean(prog.completed),
            updatedAt: prog.updated_at,
          }
        : null,
    };
  });
}

export const visionController = {
  // POST /api/vision — Create & publish a long-form Vision video (up to 4 hours / 4 GB via multipart)
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createVisionSchema.parse(req.body);
      const authorId = req.user!.sub;

      // Verify video media ownership
      const videoAsset = await MediaModel.findByIdAndOwner(input.mediaId, authorId);
      if (!videoAsset || videoAsset.kind !== 'video') {
        throw new HttpError(400, 'Video mediaId not found or not owned by you', 'INVALID_MEDIA');
      }
      if (videoAsset.status === 'failed') {
        throw new HttpError(400, 'Video upload failed; please re-upload', 'MEDIA_FAILED');
      }

      if (input.thumbnailMediaId) {
        const thumbAsset = await MediaModel.findByIdAndOwner(input.thumbnailMediaId, authorId);
        if (!thumbAsset || thumbAsset.kind !== 'image') {
          throw new HttpError(400, 'Thumbnail mediaId must be an image owned by you', 'INVALID_THUMBNAIL');
        }
      }

      const description = (input.description ?? input.caption ?? '').trim();
      const mergedHashtags = Array.from(
        new Set([
          ...input.hashtags.map((h) => h.replace(/^#/, '').trim().toLowerCase()).filter(Boolean),
          ...extractHashtagsFromText(description),
        ])
      ).slice(0, 30);

      const post = await PostModel.create({
        author_id: authorId,
        type: 'vision',
        feed_channel: 'general',
        title: input.title,
        caption: description,
        category: input.category,
        hashtags: JSON.stringify(mergedHashtags),
        media_ids: JSON.stringify([input.mediaId]),
        thumbnail_media_id: input.thumbnailMediaId ?? null,
        chapters: JSON.stringify(input.chapters.sort((a, b) => a.startSeconds - b.startSeconds)),
        location: input.location,
        tagged_user_ids: JSON.stringify(input.taggedUserIds),
        duration_seconds: input.durationSeconds ?? null,
        visibility: input.visibility,
        hide_like_count: input.hideLikeCount,
        hide_share_count: input.hideShareCount,
        comments_disabled: input.commentsDisabled,
        status: 'published',
      });

      if (input.visibility !== 'private') {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, authorId, 'post.created', {
            postId: String(post.id),
            authorId,
            type: 'vision',
            feedChannel: 'general',
            visibility: input.visibility,
            createdAt: post.created_at,
          })
          .catch((err) => logger.warn('Failed to publish vision post.created event', { error: String(err) }));
      }

      const [hydrated] = await hydrateVisionList([post], authorId);
      res.status(201).json({ success: true, video: hydrated });
    } catch (err) {
      next(err);
    }
  },

  // GET /api/vision — List Vision long videos (?category=&hashtag=&authorId=&q=&sort=newest|most_viewed&limit=20&offset=0)
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = String(req.query.category || '').trim();
      const hashtag = String(req.query.hashtag || '').replace(/^#/, '').trim().toLowerCase();
      const authorId = req.query.authorId ? assertUuid(String(req.query.authorId), 'authorId') : undefined;
      const q = String(req.query.q || '').trim();
      const sort = String(req.query.sort || 'newest');

      const query = db('posts').where({
        type: 'vision',
        status: 'published',
        is_archived: false,
        visibility: 'public',
      });
      if (category) query.andWhereRaw('LOWER(category) = LOWER(?)', [category]);
      if (hashtag) query.andWhereRaw('hashtags::jsonb @> ?::jsonb', [JSON.stringify([hashtag])]);
      if (authorId) query.andWhere({ author_id: authorId });
      if (q) {
        const pattern = `%${q}%`;
        query.andWhere((qb) => {
          qb.whereRaw('LOWER(title) LIKE LOWER(?)', [pattern]).orWhereRaw('LOWER(caption) LIKE LOWER(?)', [pattern]);
        });
      }

      if (sort === 'most_viewed') {
        query.orderBy('views_count', 'desc').orderBy('created_at', 'desc');
      } else {
        query.orderBy('created_at', 'desc');
      }

      const rows = (await query.limit(limit).offset(offset)) as Array<Record<string, unknown>>;
      const videos = await hydrateVisionList(await onlyViewable(rows, req.user?.sub), req.user?.sub);
      res.json({ success: true, count: videos.length, videos, hasMore: rows.length === limit });
    } catch (err) {
      next(err);
    }
  },

  // GET /api/vision/continue-watching — Authenticated user's in-progress Vision videos
  async continueWatching(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 50);
      const rows = (await db('vision_watch_progress as wp')
        .join('posts as p', 'p.id', 'wp.post_id')
        .where({ 'wp.user_id': req.user!.sub, 'wp.completed': false, 'p.type': 'vision', 'p.status': 'published', 'p.is_archived': false })
        .andWhere('wp.position_seconds', '>', 0)
        .select('p.*')
        .orderBy('wp.updated_at', 'desc')
        .limit(limit)) as Array<Record<string, unknown>>;

      const videos = await hydrateVisionList(await onlyViewable(rows, req.user!.sub), req.user!.sub);
      res.json({ success: true, count: videos.length, videos });
    } catch (err) {
      next(err);
    }
  },

  // GET /api/vision/:id — View single Vision long video + playback URLs + resume position + related videos
  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'visionId');
      const post = await db('posts').where({ id, type: 'vision', status: 'published' }).first();
      if (!post) throw new HttpError(404, 'Vision video not found', 'NOT_FOUND');

      const viewerId = req.user?.sub;
      await assertCanAccessPost(post, viewerId);

      const [hydrated] = await hydrateVisionList([post], viewerId);

      // Fetch up to 8 related Vision videos ("Up Next")
      const relatedRows = (await db('posts')
        .where({ type: 'vision', status: 'published', is_archived: false, visibility: 'public' })
        .andWhereNot({ id })
        .orderByRaw(post.category ? 'CASE WHEN LOWER(category) = LOWER(?) THEN 0 ELSE 1 END, views_count DESC, created_at DESC' : 'views_count DESC, created_at DESC', post.category ? [post.category] : [])
        .limit(24)) as Array<Record<string, unknown>>;
      const relatedVideos = await hydrateVisionList((await onlyViewable(relatedRows, viewerId)).slice(0, 8), viewerId);

      res.json({ success: true, video: hydrated, relatedVideos });
    } catch (err) {
      next(err);
    }
  },

  // POST /api/vision/:id/progress — Save viewer's resume timestamp & record unique view
  async saveProgress(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'visionId');
      const { positionSeconds, durationSeconds } = watchProgressSchema.parse(req.body);
      const userId = req.user!.sub;

      const post = await db('posts').where({ id, type: 'vision', status: 'published' }).first();
      if (!post) throw new HttpError(404, 'Vision video not found', 'NOT_FOUND');

      await assertCanAccessPost(post, userId);

      const totalDuration = durationSeconds || Number(post.duration_seconds || 0);
      const completed = totalDuration > 0 && positionSeconds >= Math.floor(totalDuration * 0.95);

      await db.raw(
        `INSERT INTO vision_watch_progress (user_id, post_id, position_seconds, duration_seconds, completed, updated_at)
         VALUES (?, ?, ?, ?, ?, NOW())
         ON CONFLICT (user_id, post_id)
         DO UPDATE SET position_seconds = EXCLUDED.position_seconds,
                       duration_seconds = GREATEST(vision_watch_progress.duration_seconds, EXCLUDED.duration_seconds),
                       completed = EXCLUDED.completed,
                       updated_at = NOW()`,
        [userId, id, positionSeconds, totalDuration, completed]
      );

      // Record unique view once user watches >= 5 seconds (excluding owner self-views)
      if (positionSeconds >= 5 && String(post.author_id) !== userId) {
        const inserted = await db.raw(
          `INSERT INTO post_views (post_id, viewer_id) VALUES (?, ?) ON CONFLICT (post_id, viewer_id) DO NOTHING RETURNING post_id`,
          [id, userId]
        );
        if (inserted.rows && inserted.rows.length > 0) {
          await db('posts').where({ id }).increment('views_count', 1);
        }
      }

      res.json({
        success: true,
        visionId: id,
        positionSeconds,
        durationSeconds: totalDuration,
        completed,
      });
    } catch (err) {
      next(err);
    }
  },

  // POST /internal/posts/backfill-vision — Re-queue existing Vision videos missing duration, HLS, or thumbnail
  async backfillVisionMedia(_req: Request, res: Response, next: NextFunction) {
    try {
      const visionPosts = (await db('posts')
        .where({ type: 'vision', status: 'published' })
        .select('id', 'media_ids', 'duration_seconds')) as Array<{
        id: string;
        media_ids: string[];
        duration_seconds: number | null;
      }>;

      const mediaIds = Array.from(
        new Set(visionPosts.flatMap((p) => (Array.isArray(p.media_ids) ? p.media_ids.map(String) : [])))
      );
      if (mediaIds.length === 0) {
        res.json({ success: true, queued: 0 });
        return;
      }

      const assets = (await db('media_assets').whereIn('id', mediaIds)) as Array<Record<string, unknown>>;
      const needsDurationMediaIds = new Set(
        visionPosts
          .filter((p) => !p.duration_seconds || p.duration_seconds <= 0)
          .flatMap((p) => (Array.isArray(p.media_ids) ? p.media_ids.map(String) : []))
      );

      let queued = 0;
      for (const asset of assets) {
        if (asset.kind !== 'video') continue;
        const missingHlsOrThumb = !asset.hls_url || !asset.thumbnail_url || asset.thumbnail_url === asset.cdn_url;
        if (missingHlsOrThumb || needsDurationMediaIds.has(String(asset.id))) {
          await mediaQueue.add('process-media', {
            mediaId: String(asset.id),
            ownerId: String(asset.owner_id),
            s3Key: String(asset.s3_key),
            mimeType: String(asset.mime_type),
            kind: 'video',
          });
          queued++;
        }
      }
      res.json({ success: true, checkedVisionPosts: visionPosts.length, queued });
    } catch (err) {
      next(err);
    }
  },
};
