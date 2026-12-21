import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { redis } from '../config';
import {
  batchMetricsSchema,
  createCommentSchema,
  InteractionModel,
  reactSchema,
  shareSchema,
} from '../models/interaction';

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

  async listLikers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await InteractionModel.listLikers(req.params.postId, limit, offset);
      const ids = rows.map((r) => String(r.user_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({ success: true, users: ids.map((id) => summaries.get(id) || { id }) });
    } catch (err) {
      next(err);
    }
  },

  async reactPost(req: Request, res: Response, next: NextFunction) {
    try {
      const { reaction } = reactSchema.parse(req.body);
      await InteractionModel.react(req.params.postId, req.user!.sub, reaction);
      res.json({ success: true, reaction });
    } catch (err) {
      next(err);
    }
  },

  async unreactPost(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.unreact(req.params.postId, req.user!.sub);
      res.json({ success: true, reaction: null });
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

  async listSaved(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const saved = await InteractionModel.listSaved(req.user!.sub, limit, offset);
      res.json({ success: true, saved });
    } catch (err) {
      next(err);
    }
  },

  async sharePost(req: Request, res: Response, next: NextFunction) {
    try {
      const { channel, recipientIds } = shareSchema.parse(req.body || {});
      const result = await InteractionModel.recordShare(req.params.postId, req.user!.sub, channel, recipientIds);
      res.status(201).json({ success: true, ...result });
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
      const sort = req.query.sort === 'top' ? 'top' : 'newest';
      const parentId = req.query.parentId ? String(req.query.parentId) : undefined;

      const rows = await InteractionModel.listComments(req.params.postId, { parentId, sort, limit, offset });
      const summaries = await getUserSummaries(redis, rows.map((r) => String(r.author_id)));
      res.json({
        success: true,
        comments: rows.map((r) => ({ ...r, author: summaries.get(String(r.author_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteComment(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await InteractionModel.deleteComment(req.params.commentId, req.user!.sub);
      if (!updated) throw new HttpError(404, 'Comment not found', 'NOT_FOUND');
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async likeComment(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.likeComment(req.params.commentId, req.user!.sub);
      res.json({ success: true, liked: true });
    } catch (err) {
      next(err);
    }
  },

  async unlikeComment(req: Request, res: Response, next: NextFunction) {
    try {
      await InteractionModel.unlikeComment(req.params.commentId, req.user!.sub);
      res.json({ success: true, liked: false });
    } catch (err) {
      next(err);
    }
  },

  async batchMetrics(req: Request, res: Response, next: NextFunction) {
    try {
      const { postIds } = batchMetricsSchema.parse(req.body);
      const metrics = await InteractionModel.getBatchMetrics(postIds, req.user?.sub);
      res.json({ success: true, metrics });
    } catch (err) {
      next(err);
    }
  },

  async myActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 50);
      const activity = await InteractionModel.getUserActivity(req.user!.sub, limit);
      res.json({ success: true, activity });
    } catch (err) {
      next(err);
    }
  },
};
