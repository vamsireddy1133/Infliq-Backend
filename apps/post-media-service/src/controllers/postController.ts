import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { redis } from '../config';
import { MediaModel } from '../models/media';
import { createPostSchema, PostModel } from '../models/post';

export const postController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createPostSchema.parse(req.body);
      const authorId = req.user!.sub;
      const post = await PostModel.create({
        author_id: authorId,
        type: input.type,
        caption: input.caption,
        hashtags: JSON.stringify(input.hashtags),
        media_ids: JSON.stringify(input.mediaIds),
        visibility: input.visibility,
      });

      await redis
        .publish('events:post.created', JSON.stringify({ postId: post.id, authorId, createdAt: Date.now() }))
        .catch(() => {});

      const summaries = await getUserSummaries(redis, [authorId]);
      res.status(201).json({ success: true, post: { ...post, author: summaries.get(authorId) || null } });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listPublic(limit, offset);
      const summaries = await getUserSummaries(redis, posts.map((p) => String(p.author_id)));
      res.json({
        success: true,
        posts: posts.map((p) => ({ ...p, author: summaries.get(String(p.author_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const post = await PostModel.findPublishedById(req.params.id);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      const mediaIds: string[] = Array.isArray(post.media_ids) ? post.media_ids : [];
      const media = mediaIds.length > 0 ? await MediaModel.findByIds(mediaIds) : [];
      const summaries = await getUserSummaries(redis, [String(post.author_id)]);
      res.json({
        success: true,
        post: { ...post, author: summaries.get(String(post.author_id)) || null, media },
      });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await PostModel.softDeleteByAuthor(req.params.id, req.user!.sub);
      if (!updated) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async batchInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { postIds } = z.object({ postIds: z.array(z.string().uuid()).max(100) }).parse(req.body);
      if (postIds.length === 0) {
        res.json({ posts: [] });
        return;
      }
      const posts = await PostModel.findPublishedByIds(postIds);
      res.json({ posts });
    } catch (err) {
      next(err);
    }
  },

  async byAuthorsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { authorIds, limit } = z
        .object({ authorIds: z.array(z.string().uuid()).max(500), limit: z.number().int().min(1).max(100).default(30) })
        .parse(req.body);
      if (authorIds.length === 0) {
        res.json({ posts: [] });
        return;
      }
      const posts = await PostModel.findPublishedByAuthors(authorIds, limit);
      res.json({ posts });
    } catch (err) {
      next(err);
    }
  },

  async removeInternal(req: Request, res: Response, next: NextFunction) {
    try {
      await PostModel.softDeleteById(req.params.id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
};
