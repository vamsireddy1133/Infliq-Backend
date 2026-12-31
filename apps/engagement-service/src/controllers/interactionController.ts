import type { Request, Response, NextFunction } from 'express';
import { assertUuid, createPostViewerFilter, getInternalServiceToken, getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger, POSTS_SERVICE_URL, redis } from '../config';
import {
  batchMetricsSchema,
  createCommentSchema,
  InteractionModel,
  reactSchema,
  shareSchema,
} from '../models/interaction';

const SOCIAL_SERVICE_URL = (process.env.SOCIAL_SERVICE_URL || 'http://social-graph-service:3002').replace(/\/$/, '');

const onlyViewable = createPostViewerFilter(redis, SOCIAL_SERVICE_URL);

async function resolvePostMeta(
  postId: string
): Promise<{ id: string; author_id: string; type?: string; expires_at?: string | null; comments_disabled?: boolean } | null> {
  try {
    const res = await fetch(`${POSTS_SERVICE_URL}/internal/posts/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': getInternalServiceToken(),
      },
      body: JSON.stringify({ postIds: [postId] }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      posts?: Array<{ id: string; author_id: string; type?: string; expires_at?: string | null; comments_disabled?: boolean }>;
    };
    return data.posts?.[0] || null;
  } catch {
    return null;
  }
}

async function assertNotBlocked(actorId: string, authorId: string): Promise<void> {
  if (!actorId || !authorId || actorId === authorId) return;
  try {
    const res = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/is-blocked?userA=${actorId}&userB=${authorId}`, {
      headers: { 'x-internal-token': getInternalServiceToken() },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = (await res.json()) as { blocked?: boolean };
      if (data.blocked) throw new HttpError(403, 'Action not allowed due to block', 'BLOCKED');
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }
}

export const interactionController = {
  async likePost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const actorId = req.user!.sub;
      const post = await resolvePostMeta(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      await assertNotBlocked(actorId, String(post.author_id));

      const { likesCount, isNewLike } = await InteractionModel.like(postId, actorId);
      const recipientId = String(post.author_id);
      if (isNewLike && recipientId && recipientId !== actorId) {
        kafkaProducer
          .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, recipientId, 'post.liked', {
            actorId,
            recipientId,
            postId,
          })
          .catch((err) => logger.warn('Failed to publish post.liked', { error: err instanceof Error ? err.message : String(err) }));
      }
      res.json({ success: true, liked: true, likesCount });
    } catch (err) {
      next(err);
    }
  },

  async unlikePost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const likesCount = await InteractionModel.unlike(postId, req.user!.sub);
      res.json({ success: true, liked: false, likesCount });
    } catch (err) {
      next(err);
    }
  },

  async listLikers(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await InteractionModel.listLikers(postId, limit, offset);
      const ids = rows.map((r) => String(r.user_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({ success: true, users: ids.map((id) => summaries.get(id) || { id }) });
    } catch (err) {
      next(err);
    }
  },

  async reactPost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const post = await resolvePostMeta(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      await assertNotBlocked(req.user!.sub, String(post.author_id));
      const { reaction } = reactSchema.parse(req.body);
      await InteractionModel.react(postId, req.user!.sub, reaction);
      res.json({ success: true, reaction });
    } catch (err) {
      next(err);
    }
  },

  async unreactPost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      await InteractionModel.unreact(postId, req.user!.sub);
      res.json({ success: true, reaction: null });
    } catch (err) {
      next(err);
    }
  },

  async savePost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const post = await resolvePostMeta(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      await InteractionModel.save(postId, req.user!.sub);
      res.json({ success: true, saved: true });
    } catch (err) {
      next(err);
    }
  },

  async unsavePost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      await InteractionModel.unsave(postId, req.user!.sub);
      res.json({ success: true, saved: false });
    } catch (err) {
      next(err);
    }
  },

  async listSaved(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const savedRows = await InteractionModel.listSaved(userId, limit, offset);
      const postIds = savedRows.map((r: Record<string, unknown>) => String(r.post_id));

      if (postIds.length === 0) {
        res.json({ success: true, saved: [], posts: [] });
        return;
      }

      // Hydrate saved posts & automatically filter out deleted/archived posts
      let postsMap = new Map<string, Record<string, unknown>>();
      try {
        const batchRes = await fetch(`${POSTS_SERVICE_URL}/internal/posts/batch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-internal-token': getInternalServiceToken(),
          },
          body: JSON.stringify({ postIds }),
          signal: AbortSignal.timeout(4000),
        });
        if (batchRes.ok) {
          const data = (await batchRes.json()) as { posts?: Array<Record<string, unknown>> };
          for (const p of await onlyViewable(data.posts || [], userId)) {
            postsMap.set(String(p.id), p);
          }
        }
      } catch {
        // non-fatal
      }

      const activePosts = postIds.map((id) => postsMap.get(id)).filter(Boolean) as Array<Record<string, unknown>>;
      const authorIds = activePosts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
      const [summaries, metrics] = await Promise.all([
        getUserSummaries(redis, authorIds),
        InteractionModel.getBatchMetrics(activePosts.map((p) => String(p.id)), userId),
      ]);

      const hydratedPosts = activePosts.map((p) => ({
        ...p,
        author: p.is_anonymous ? null : summaries.get(String(p.author_id)) || null,
        ...(metrics[String(p.id)] || {}),
      }));

      res.json({
        success: true,
        saved: savedRows.filter((r: Record<string, unknown>) => postsMap.has(String(r.post_id))),
        posts: hydratedPosts,
      });
    } catch (err) {
      next(err);
    }
  },

  async listLiked(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const likedRows = await InteractionModel.listLikedByUser(userId, limit, offset);
      const postIds = likedRows.map((r: Record<string, unknown>) => String(r.post_id));

      if (postIds.length === 0) {
        res.json({ success: true, posts: [] });
        return;
      }

      const postsMap = new Map<string, Record<string, unknown>>();
      try {
        const batchRes = await fetch(`${POSTS_SERVICE_URL}/internal/posts/batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-internal-token': getInternalServiceToken() },
          body: JSON.stringify({ postIds }),
          signal: AbortSignal.timeout(4000),
        });
        if (batchRes.ok) {
          const data = (await batchRes.json()) as { posts?: Array<Record<string, unknown>> };
          for (const p of await onlyViewable(data.posts || [], userId)) postsMap.set(String(p.id), p);
        }
      } catch {
        // non-fatal
      }

      const activePosts = postIds.map((id) => postsMap.get(id)).filter(Boolean) as Array<Record<string, unknown>>;
      const authorIds = activePosts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
      const [summaries, metrics] = await Promise.all([
        getUserSummaries(redis, authorIds),
        InteractionModel.getBatchMetrics(activePosts.map((p) => String(p.id)), userId),
      ]);

      res.json({
        success: true,
        posts: activePosts.map((p) => ({
          ...p,
          author: p.is_anonymous ? null : summaries.get(String(p.author_id)) || null,
          ...(metrics[String(p.id)] || {}),
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async repostPost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const post = await resolvePostMeta(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      await assertNotBlocked(req.user!.sub, String(post.author_id));
      const caption = req.body?.caption ? String(req.body.caption).slice(0, 500) : '';
      const result = await InteractionModel.repost(postId, req.user!.sub, caption);
      res.status(201).json({ success: true, postId, ...result });
    } catch (err) {
      next(err);
    }
  },

  async unrepostPost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const result = await InteractionModel.unrepost(postId, req.user!.sub);
      res.json({ success: true, postId, ...result });
    } catch (err) {
      next(err);
    }
  },

  async sharePost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const actorId = req.user!.sub;
      const post = await resolvePostMeta(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      const { channel, recipientIds } = shareSchema.parse(req.body || {});
      const result = await InteractionModel.recordShare(postId, actorId, channel, recipientIds);

      if (channel === 'in_app' && recipientIds.length > 0) {
        for (const recipientId of recipientIds) {
          if (recipientId !== actorId) {
            kafkaProducer
              .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, recipientId, 'post.shared', {
                actorId,
                recipientId,
                postId,
              })
              .catch(() => {});
          }
        }
      }

      res.status(201).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  async addComment(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const authorId = req.user!.sub;
      const { body, parentId } = createCommentSchema.parse(req.body);

      const post = await resolvePostMeta(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      if (post.comments_disabled) {
        throw new HttpError(403, 'Comments are turned off for this post', 'COMMENTS_DISABLED');
      }
      await assertNotBlocked(authorId, String(post.author_id));

      let notifyRecipientId = String(post.author_id);
      if (parentId) {
        const parent = await InteractionModel.findCommentById(parentId);
        if (!parent || String(parent.post_id) !== postId) {
          throw new HttpError(400, 'Parent comment does not belong to this post', 'INVALID_PARENT_COMMENT');
        }
        // Notify parent comment author on replies
        notifyRecipientId = String(parent.author_id);
      }

      const comment = await InteractionModel.addComment(postId, authorId, body, parentId);
      const summaries = await getUserSummaries(redis, [authorId]);

      if (notifyRecipientId && notifyRecipientId !== authorId) {
        kafkaProducer
          .publishEvent(
            KAFKA_TOPICS.ENGAGEMENT_EVENTS,
            notifyRecipientId,
            parentId ? 'comment.replied' : 'post.commented',
            {
              actorId: authorId,
              recipientId: notifyRecipientId,
              postId,
              commentId: String(comment.id),
              ...(parentId ? { parentCommentId: parentId } : {}),
              preview: body.slice(0, 80),
            }
          )
          .catch((err) => logger.warn('Failed to publish comment event', { error: err instanceof Error ? err.message : String(err) }));
      }
      res.status(201).json({
        success: true,
        comment: { ...comment, repliesCount: 0, isLiked: false, author: summaries.get(authorId) || null },
      });
    } catch (err) {
      next(err);
    }
  },

  async listComments(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const sort = req.query.sort === 'top' ? 'top' : 'newest';
      // Default to top-level comments (parent_id IS NULL); pass ?parentId=<uuid> to load replies
      const parentId = req.query.parentId ? assertUuid(String(req.query.parentId), 'parentId') : null;

      const rows = await InteractionModel.listComments(postId, { parentId, sort, limit, offset });
      const commentIds = rows.map((r) => String(r.id));
      const [summaries, repliesCounts, likedSet] = await Promise.all([
        getUserSummaries(redis, rows.map((r) => String(r.author_id))),
        InteractionModel.getRepliesCountsBatch(commentIds),
        InteractionModel.getLikedCommentIds(commentIds, req.user?.sub),
      ]);

      res.json({
        success: true,
        comments: rows.map((r) => ({
          ...r,
          repliesCount: repliesCounts.get(String(r.id)) ?? 0,
          isLiked: likedSet.has(String(r.id)),
          author: summaries.get(String(r.author_id)) || null,
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteComment(req: Request, res: Response, next: NextFunction) {
    try {
      const commentId = assertUuid(req.params.commentId, 'commentId');
      const requesterId = req.user!.sub;
      const comment = await InteractionModel.findCommentById(commentId);
      if (!comment) throw new HttpError(404, 'Comment not found', 'NOT_FOUND');

      const post = await resolvePostMeta(String(comment.post_id));
      const isPostOwner = Boolean(post && String(post.author_id) === requesterId);

      const removedCount = await InteractionModel.deleteCommentWithCascade(commentId, requesterId, isPostOwner);
      if (!removedCount) throw new HttpError(403, 'Not authorized to delete this comment', 'FORBIDDEN');
      res.json({ success: true, removedCount });
    } catch (err) {
      next(err);
    }
  },

  // Dedicated Story Comments / Replies
  async addStoryComment(req: Request, res: Response, next: NextFunction) {
    try {
      const storyId = assertUuid(req.params.storyId, 'storyId');
      const authorId = req.user!.sub;
      const { body, parentId } = createCommentSchema.parse(req.body);

      const story = await resolvePostMeta(storyId);
      if (!story || story.type !== 'story') {
        throw new HttpError(404, 'Story not found', 'NOT_FOUND');
      }
      if (story.expires_at && new Date(story.expires_at).getTime() <= Date.now()) {
        throw new HttpError(410, 'Story has expired', 'STORY_EXPIRED');
      }
      await assertNotBlocked(authorId, String(story.author_id));

      let recipientId = String(story.author_id);
      if (parentId) {
        const parent = await InteractionModel.findCommentById(parentId);
        if (!parent || String(parent.post_id) !== storyId) {
          throw new HttpError(400, 'Parent comment does not belong to this story', 'INVALID_PARENT_COMMENT');
        }
        recipientId = String(parent.author_id);
      }

      const comment = await InteractionModel.addComment(storyId, authorId, body, parentId);
      const [summaries, totalComments] = await Promise.all([
        getUserSummaries(redis, [authorId]),
        InteractionModel.countComments(storyId),
      ]);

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
        comment: { ...comment, repliesCount: 0, isLiked: false, author: summaries.get(authorId) || null },
      });
    } catch (err) {
      next(err);
    }
  },

  async listStoryComments(req: Request, res: Response, next: NextFunction) {
    try {
      const storyId = assertUuid(req.params.storyId, 'storyId');
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const sort = req.query.sort === 'top' ? 'top' : 'newest';
      const parentId = req.query.parentId ? assertUuid(String(req.query.parentId), 'parentId') : null;

      const story = await resolvePostMeta(storyId);
      if (!story || story.type !== 'story') {
        throw new HttpError(404, 'Story not found', 'NOT_FOUND');
      }

      const [rows, totalComments] = await Promise.all([
        InteractionModel.listComments(storyId, { parentId, sort, limit, offset }),
        InteractionModel.countComments(storyId),
      ]);
      const commentIds = rows.map((r) => String(r.id));
      const [summaries, repliesCounts, likedSet] = await Promise.all([
        getUserSummaries(redis, rows.map((r) => String(r.author_id))),
        InteractionModel.getRepliesCountsBatch(commentIds),
        InteractionModel.getLikedCommentIds(commentIds, req.user?.sub),
      ]);

      res.json({
        success: true,
        totalComments,
        comments: rows.map((r) => ({
          ...r,
          repliesCount: repliesCounts.get(String(r.id)) ?? 0,
          isLiked: likedSet.has(String(r.id)),
          author: summaries.get(String(r.author_id)) || null,
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteStoryComment(req: Request, res: Response, next: NextFunction) {
    try {
      const storyId = assertUuid(req.params.storyId, 'storyId');
      const commentId = assertUuid(req.params.commentId, 'commentId');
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
      const commentId = assertUuid(req.params.commentId, 'commentId');
      const actorId = req.user!.sub;
      const comment = await InteractionModel.findCommentById(commentId);
      if (!comment) throw new HttpError(404, 'Comment not found', 'NOT_FOUND');

      const { likesCount, isNewLike } = await InteractionModel.likeComment(commentId, actorId);
      const recipientId = String(comment.author_id);
      if (isNewLike && recipientId && recipientId !== actorId) {
        kafkaProducer
          .publishEvent(KAFKA_TOPICS.ENGAGEMENT_EVENTS, recipientId, 'comment.liked', {
            actorId,
            recipientId,
            postId: String(comment.post_id),
            commentId,
            preview: String(comment.body || '').slice(0, 80),
          })
          .catch((err) => logger.warn('Failed to publish comment.liked', { error: err instanceof Error ? err.message : String(err) }));
      }
      res.json({ success: true, liked: true, likesCount });
    } catch (err) {
      next(err);
    }
  },

  async unlikeComment(req: Request, res: Response, next: NextFunction) {
    try {
      const commentId = assertUuid(req.params.commentId, 'commentId');
      const likesCount = await InteractionModel.unlikeComment(commentId, req.user!.sub);
      res.json({ success: true, liked: false, likesCount });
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
