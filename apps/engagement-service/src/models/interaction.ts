import { z } from 'zod';
import { db } from '../config';
import { adjustCachedMetric, getCachedBatchCounts } from '../services/metricsCacheService';

export const createCommentSchema = z.object({
  body: z.string().min(1).max(1000),
  parentId: z.string().uuid().optional(),
});

export const reactSchema = z.object({
  reaction: z.enum(['like', 'love', 'fire', 'laugh', 'clap', 'wow']),
});

export const shareSchema = z.object({
  channel: z.enum(['in_app', 'copy_link', 'whatsapp', 'external']).default('in_app'),
  recipientIds: z.array(z.string().uuid()).max(50).default([]),
});

export const batchMetricsSchema = z.object({
  postIds: z.array(z.string().uuid()).max(100),
});

export const InteractionModel = {
  async like(postId: string, userId: string): Promise<number> {
    const inserted = await db('post_likes')
      .insert({ post_id: postId, user_id: userId })
      .onConflict(['post_id', 'user_id'])
      .ignore()
      .returning('post_id');
    return adjustCachedMetric(postId, 'likes_count', inserted.length > 0 ? 1 : 0);
  },

  async unlike(postId: string, userId: string): Promise<number> {
    const deleted = await db('post_likes').where({ post_id: postId, user_id: userId }).del();
    return adjustCachedMetric(postId, 'likes_count', deleted > 0 ? -1 : 0);
  },

  listLikers(postId: string, limit: number, offset: number) {
    return db('post_likes').where({ post_id: postId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  react(postId: string, userId: string, reaction: string) {
    return db('post_reactions')
      .insert({ post_id: postId, user_id: userId, reaction })
      .onConflict(['post_id', 'user_id'])
      .merge({ reaction, updated_at: db.fn.now() });
  },

  unreact(postId: string, userId: string) {
    return db('post_reactions').where({ post_id: postId, user_id: userId }).del();
  },

  async save(postId: string, userId: string): Promise<number> {
    const inserted = await db('post_saves')
      .insert({ post_id: postId, user_id: userId })
      .onConflict(['post_id', 'user_id'])
      .ignore()
      .returning('post_id');
    return adjustCachedMetric(postId, 'saves_count', inserted.length > 0 ? 1 : 0);
  },

  async unsave(postId: string, userId: string): Promise<number> {
    const deleted = await db('post_saves').where({ post_id: postId, user_id: userId }).del();
    return adjustCachedMetric(postId, 'saves_count', deleted > 0 ? -1 : 0);
  },

  listSaved(userId: string, limit: number, offset: number) {
    return db('post_saves').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  async recordShare(postId: string, userId: string, channel: string, recipientIds: string[]) {
    const [share] = await db('post_shares')
      .insert({ post_id: postId, user_id: userId, channel, recipient_ids: JSON.stringify(recipientIds) })
      .returning('*');
    const sharesCount = await adjustCachedMetric(postId, 'shares_count', 1);
    return { share, sharesCount };
  },

  async addComment(postId: string, authorId: string, body: string, parentId?: string) {
    const [comment] = await db('comments')
      .insert({ post_id: postId, author_id: authorId, parent_id: parentId || null, body })
      .returning('*');
    await adjustCachedMetric(postId, 'comments_count', 1);
    return comment;
  },

  listComments(postId: string, params: { parentId?: string | null; sort: 'top' | 'newest'; limit: number; offset: number }) {
    const query = db('comments').where({ post_id: postId, status: 'active' });
    if (params.parentId !== undefined) {
      if (params.parentId === null) query.whereNull('parent_id');
      else query.where({ parent_id: params.parentId });
    }
    if (params.sort === 'top') query.orderBy('likes_count', 'desc').orderBy('created_at', 'desc');
    else query.orderBy('created_at', 'desc');
    return query.limit(params.limit).offset(params.offset);
  },

  async countComments(postId: string): Promise<number> {
    const row = await db('comments').where({ post_id: postId, status: 'active' }).count('* as cnt').first();
    return Number(row?.cnt || 0);
  },

  async deleteComment(commentId: string, authorId: string) {
    const [removed] = await db('comments')
      .where({ id: commentId, author_id: authorId, status: 'active' })
      .update({ status: 'removed', updated_at: db.fn.now() })
      .returning(['id', 'post_id']);
    if (removed) {
      await adjustCachedMetric(String(removed.post_id), 'comments_count', -1);
    }
    return removed ? 1 : 0;
  },

  async deleteStoryComment(storyId: string, commentId: string, requesterId: string, isStoryOwner: boolean) {
    const query = db('comments').where({ id: commentId, post_id: storyId, status: 'active' });
    if (!isStoryOwner) {
      query.andWhere({ author_id: requesterId });
    }
    const [removed] = await query.update({ status: 'removed', updated_at: db.fn.now() }).returning(['id', 'post_id']);
    if (removed) {
      await adjustCachedMetric(String(removed.post_id), 'comments_count', -1);
    }
    return removed ? 1 : 0;
  },

  async likeComment(commentId: string, userId: string) {
    return db.transaction(async (trx) => {
      const inserted = await trx('comment_likes')
        .insert({ comment_id: commentId, user_id: userId })
        .onConflict(['comment_id', 'user_id'])
        .ignore()
        .returning('*');
      if (inserted.length > 0) {
        await trx('comments').where({ id: commentId }).increment('likes_count', 1);
      }
    });
  },

  async unlikeComment(commentId: string, userId: string) {
    return db.transaction(async (trx) => {
      const deleted = await trx('comment_likes').where({ comment_id: commentId, user_id: userId }).del();
      if (deleted > 0) {
        await trx('comments').where({ id: commentId }).decrement('likes_count', 1);
      }
    });
  },

  async getBatchMetrics(postIds: string[], viewerId?: string) {
    if (postIds.length === 0) return {};

    // 1. Read cached counts via single Redis pipeline (Postgres fallback only on cache miss)
    // 2. Read viewer's own isLiked / isSaved flags via 2 indexed primary-key lookups
    const [countsMap, viewerLikes, viewerSaves] = await Promise.all([
      getCachedBatchCounts(postIds),
      viewerId ? db('post_likes').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id') : Promise.resolve([]),
      viewerId ? db('post_saves').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id') : Promise.resolve([]),
    ]);

    const likedSet = new Set(viewerLikes.map((r: Record<string, unknown>) => String(r.post_id)));
    const savedSet = new Set(viewerSaves.map((r: Record<string, unknown>) => String(r.post_id)));

    const metrics: Record<
      string,
      { likesCount: number; commentsCount: number; sharesCount: number; savesCount: number; isLiked: boolean; isSaved: boolean }
    > = {};
    for (const id of postIds) {
      const c = countsMap.get(id) || { likesCount: 0, commentsCount: 0, sharesCount: 0, savesCount: 0 };
      metrics[id] = {
        ...c,
        isLiked: likedSet.has(id),
        isSaved: savedSet.has(id),
      };
    }
    return metrics;
  },

  async getUserActivity(userId: string, limit = 25) {
    const [recentLikes, recentComments, recentSaves, recentShares] = await Promise.all([
      db('post_likes').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit),
      db('comments').where({ author_id: userId, status: 'active' }).orderBy('created_at', 'desc').limit(limit),
      db('post_saves').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit),
      db('post_shares').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit),
    ]);
    return { recentLikes, recentComments, recentSaves, recentShares };
  },
};
