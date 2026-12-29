import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger, POSTS_SERVICE_URL, redis } from '../config';

async function resolvePostMeta(
  postId: string
): Promise<{ id: string; author_id: string; type?: string; expires_at?: string | null } | null> {
  try {
    const res = await fetch(`${POSTS_SERVICE_URL}/internal/posts/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': process.env.INTERNAL_SERVICE_TOKEN || 'infliq-internal-dev-token',
      },
      body: JSON.stringify({ postIds: [postId] }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      posts?: Array<{ id: string; author_id: string; type?: string; expires_at?: string | null }>;
    };
    return data.posts?.[0] || null;
  } catch {
    return null;
  }
}

async function resolvePostAuthorId(postId: string): Promise<string | null> {
  const cacheKey = `post:author:${postId}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return cached;
  } catch {
    // ignore cache miss
  }
  const meta = await resolvePostMeta(postId);
  const authorId = meta?.author_id ? String(meta.author_id) : null;
  if (authorId) {
    await redis.set(cacheKey, authorId, 'EX', 86400).catch(() => {});
  }
  return authorId;
}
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
      const postId = req.params.postId;
      const actorId = req.user!.sub;
      const likesCount = await InteractionModel.like(postId, actorId);
      resolvePostAuthorId(postId)
        .then((recipientId) => {
          if (recipientId && recipientId !== actorId) {
            return kafkaProducer.publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, recipientId, 'post.liked', {
              actorId,
              recipientId,
              postId,
            });
          }
          return null;
        })
        .catch((err) => logger.warn('Failed to publish post.liked', { error: err instanceof Error ? err.message : String(err) }));
      res.json({ success: true, liked: true, likesCount });
    } catch (err) {
      next(err);
    }
  },

  async unlikePost(req: Request, res: Response, next: NextFunction) {
    try {
      const likesCount = await InteractionModel.unlike(req.params.postId, req.user!.sub);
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
      const postId = req.params.postId;
      const authorId = req.user!.sub;
      const comment = await InteractionModel.addComment(postId, authorId, body, parentId);
      const summaries = await getUserSummaries(redis, [authorId]);
      resolvePostAuthorId(postId)
        .then((recipientId) => {
          if (recipientId && recipientId !== authorId) {
            return kafkaProducer.publishEvent(
              KAFKA_TOPICS.ENGAGEMENT_EVENTS,
              recipientId,
              parentId ? 'comment.replied' : 'post.commented',
              { actorId: authorId, recipientId, postId, preview: body.slice(0, 80) }
            );
          }
          return null;
        })
        .catch((err) => logger.warn('Failed to publish comment event', { error: err instanceof Error ? err.message : String(err) }));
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

  // Dedicated Story Comments / Replies (validated against active 24h story)
  async addStoryComment(req: Request, res: Response, next: NextFunction) {
    try {
      const storyId = req.params.storyId;
      const authorId = req.user!.sub;
      const { body, parentId } = createCommentSchema.parse(req.body);

      const story = await resolvePostMeta(storyId);
      if (!story || story.type !== 'story') {
        throw new HttpError(404, 'Story not found', 'NOT_FOUND');
      }
      if (story.expires_at && new Date(story.expires_at).getTime() <= Date.now()) {
        throw new HttpError(410, 'Story has expired', 'STORY_EXPIRED');
      }

      const comment = await InteractionModel.addComment(storyId, authorId, body, parentId);
      const [summaries, totalComments] = await Promise.all([
        getUserSummaries(redis, [authorId]),
        InteractionModel.countComments(storyId),
      ]);

      const recipientId = String(story.author_id);
      if (recipientId && recipientId !== authorId) {
        kafkaProducer
          .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, recipientId, parentId ? 'comment.replied' : 'post.commented', {
            actorId: authorId,
            recipientId,
            postId: storyId,
            preview: body.slice(0, 80),
          })
          .catch((err) => logger.warn('Failed to publish story comment event', { error: err instanceof Error ? err.message : String(err) }));
      }

      res.status(201).json({
        success: true,
        commentsCount: totalComments,
        comment: { ...comment, author: summaries.get(authorId) || null },
      });
    } catch (err) {
      next(err);
    }
  },

  async listStoryComments(req: Request, res: Response, next: NextFunction) {
    try {
      const storyId = req.params.storyId;
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const sort = req.query.sort === 'top' ? 'top' : 'newest';
      const parentId = req.query.parentId ? String(req.query.parentId) : undefined;

      const story = await resolvePostMeta(storyId);
      if (!story || story.type !== 'story') {
        throw new HttpError(404, 'Story not found', 'NOT_FOUND');
      }

      const [rows, totalComments] = await Promise.all([
        InteractionModel.listComments(storyId, { parentId, sort, limit, offset }),
        InteractionModel.countComments(storyId),
      ]);
      const summaries = await getUserSummaries(redis, rows.map((r) => String(r.author_id)));
      res.json({
        success: true,
        totalComments,
        comments: rows.map((r) => ({ ...r, author: summaries.get(String(r.author_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteStoryComment(req: Request, res: Response, next: NextFunction) {
    try {
      const { storyId, commentId } = req.params;
      const requesterId = req.user!.sub;
      const story = await resolvePostMeta(storyId);
      if (!story || story.type !== 'story') {
        throw new HttpError(404, 'Story not found', 'NOT_FOUND');
      }
      const isStoryOwner = String(story.author_id) === requesterId;
      const updated = await InteractionModel.deleteStoryComment(storyId, commentId, requesterId, isStoryOwner);
      if (!updated) throw new HttpError(404, 'Comment not found', 'NOT_FOUND');
      const totalComments = await InteractionModel.countComments(storyId);
      res.json({ success: true, commentsCount: totalComments });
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
