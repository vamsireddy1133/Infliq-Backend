import { z } from 'zod';
import { db } from '../config';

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
  like(postId: string, userId: string) {
    return db('post_likes').insert({ post_id: postId, user_id: userId }).onConflict(['post_id', 'user_id']).ignore();
  },

  unlike(postId: string, userId: string) {
    return db('post_likes').where({ post_id: postId, user_id: userId }).del();
  },

  listLikers(postId: string, limit: number, offset: number) {
    return db('post_likes').where({ post_id: postId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  async countLikes(postId: string): Promise<number> {
    const [{ count }] = await db('post_likes').where({ post_id: postId }).count('* as count');
    return Number(count || 0);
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

  save(postId: string, userId: string) {
    return db('post_saves').insert({ post_id: postId, user_id: userId }).onConflict(['post_id', 'user_id']).ignore();
  },

  unsave(postId: string, userId: string) {
    return db('post_saves').where({ post_id: postId, user_id: userId }).del();
  },

  listSaved(userId: string, limit: number, offset: number) {
    return db('post_saves').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  async recordShare(postId: string, userId: string, channel: string, recipientIds: string[]) {
    const [share] = await db('post_shares')
      .insert({ post_id: postId, user_id: userId, channel, recipient_ids: JSON.stringify(recipientIds) })
      .returning('*');
    const [{ count }] = await db('post_shares').where({ post_id: postId }).count('* as count');
    return { share, sharesCount: Number(count || 0) };
  },

  async addComment(postId: string, authorId: string, body: string, parentId?: string) {
    const [comment] = await db('comments')
      .insert({ post_id: postId, author_id: authorId, parent_id: parentId || null, body })
      .returning('*');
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

  deleteComment(commentId: string, authorId: string) {
    return db('comments')
      .where({ id: commentId, author_id: authorId })
      .update({ status: 'removed', updated_at: db.fn.now() });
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
    const [likes, comments, shares, viewerLikes, viewerSaves] = await Promise.all([
      db('post_likes').whereIn('post_id', postIds).groupBy('post_id').select('post_id').count('* as count'),
      db('comments').whereIn('post_id', postIds).andWhere({ status: 'active' }).groupBy('post_id').select('post_id').count('* as count'),
      db('post_shares').whereIn('post_id', postIds).groupBy('post_id').select('post_id').count('* as count'),
      viewerId ? db('post_likes').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id') : Promise.resolve([]),
      viewerId ? db('post_saves').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id') : Promise.resolve([]),
    ]);

    const likedSet = new Set(viewerLikes.map((r: Record<string, unknown>) => String(r.post_id)));
    const savedSet = new Set(viewerSaves.map((r: Record<string, unknown>) => String(r.post_id)));
    const likesMap = new Map(likes.map((r: Record<string, unknown>) => [String(r.post_id), Number(r.count || 0)]));
    const commentsMap = new Map(comments.map((r: Record<string, unknown>) => [String(r.post_id), Number(r.count || 0)]));
    const sharesMap = new Map(shares.map((r: Record<string, unknown>) => [String(r.post_id), Number(r.count || 0)]));

    const metrics: Record<string, { likesCount: number; commentsCount: number; sharesCount: number; isLiked: boolean; isSaved: boolean }> = {};
    for (const id of postIds) {
      metrics[id] = {
        likesCount: likesMap.get(id) || 0,
        commentsCount: commentsMap.get(id) || 0,
        sharesCount: sharesMap.get(id) || 0,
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
