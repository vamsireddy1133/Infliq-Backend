import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries } from '@infliq/shared';
import { redis } from '../config';
import { createCommentSchema, InteractionModel } from '../models/interaction';

export const interactionController = {
  async likePost(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.like(req.params.postId, req.user!.sub);
      const likesCount = await InteractionModel.countLikes(req.params.postId);
      res.json({ success: true, liked: true, likesCount });
    } catch (err) {
      next(err);
    }
  },

  async unlikePost(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.unlike(req.params.postId, req.user!.sub);
      const likesCount = await InteractionModel.countLikes(req.params.postId);
      res.json({ success: true, liked: false, likesCount });
    } catch (err) {
      next(err);
    }
  },

  async savePost(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.save(req.params.postId, req.user!.sub);
      res.json({ success: true, saved: true });
    } catch (err) {
      next(err);
    }
  },

  async unsavePost(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.unsave(req.params.postId, req.user!.sub);
      res.json({ success: true, saved: false });
    } catch (err) {
      next(err);
    }
  },

  async addComment(req: Request, res: Response, next: NextFunction) {
    try {
      const { body, parentId } = createCommentSchema.parse(req.body);
      const authorId = req.user!.sub;
      const comment = await InteractionModel.addComment(req.params.postId, authorId, body, parentId);
      const summaries = await getUserSummaries(redis, [authorId]);
      res.status(201).json({ success: true, comment: { ...comment, author: summaries.get(authorId) || null } });
    } catch (err) {
      next(err);
    }
  },

  async listComments(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await InteractionModel.listComments(req.params.postId, limit, offset);
      const summaries = await getUserSummaries(redis, rows.map((r) => String(r.author_id)));
      res.json({
        success: true,
        comments: rows.map((r) => ({ ...r, author: summaries.get(String(r.author_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },
};
