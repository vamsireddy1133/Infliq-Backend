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
  async like(postId: string, userId: string): Promise<{ likesCount: number; isNewLike: boolean }> {
    const inserted = await db('post_likes')
      .insert({ post_id: postId, user_id: userId })
      .onConflict(['post_id', 'user_id'])
      .ignore()
      .returning('post_id');
    const isNewLike = inserted.length > 0;
    const likesCount = await adjustCachedMetric(postId, 'likes_count', isNewLike ? 1 : 0);
    return { likesCount, isNewLike };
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

  listLikedByUser(userId: string, limit: number, offset: number) {
    return db('post_likes').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  async repost(postId: string, userId: string, caption = ''): Promise<{ reposted: boolean; repostsCount: number }> {
    await db('post_reposts')
      .insert({ post_id: postId, user_id: userId, caption })
      .onConflict(['post_id', 'user_id'])
      .ignore();
    const row = await db('post_reposts').where({ post_id: postId }).count('* as cnt').first();
    return { reposted: true, repostsCount: Number(row?.cnt || 0) };
  },

  async unrepost(postId: string, userId: string): Promise<{ reposted: boolean; repostsCount: number }> {
    await db('post_reposts').where({ post_id: postId, user_id: userId }).del();
    const row = await db('post_reposts').where({ post_id: postId }).count('* as cnt').first();
    return { reposted: false, repostsCount: Number(row?.cnt || 0) };
  },

  async recordShare(postId: string, userId: string, channel: string, recipientIds: string[]) {
    const [share] = await db('post_shares')
      .insert({ post_id: postId, user_id: userId, channel, recipient_ids: JSON.stringify(recipientIds) })
      .returning('*');
    const sharesCount = await adjustCachedMetric(postId, 'shares_count', 1);
    return { share, sharesCount };
  },

  findCommentById(commentId: string) {
    return db('comments').where({ id: commentId, status: 'active' }).first();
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
    if (params.parentId === null) {
      query.whereNull('parent_id');
    } else if (params.parentId !== undefined) {
      query.where({ parent_id: params.parentId });
    }
    if (params.sort === 'top') query.orderBy('likes_count', 'desc').orderBy('created_at', 'desc');
    else query.orderBy('created_at', 'desc');
    return query.limit(params.limit).offset(params.offset);
  },

  async getRepliesCountsBatch(commentIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (commentIds.length === 0) return map;
    const rows = await db('comments')
      .select('parent_id')
      .count('* as cnt')
      .where({ status: 'active' })
      .whereIn('parent_id', commentIds)
      .groupBy('parent_id');
    for (const r of rows as Array<{ parent_id: string; cnt: string | number }>) {
      map.set(String(r.parent_id), Number(r.cnt || 0));
    }
    return map;
  },

  async getLikedCommentIds(commentIds: string[], viewerId?: string): Promise<Set<string>> {
    const set = new Set<string>();
    if (!viewerId || commentIds.length === 0) return set;
    const rows = await db('comment_likes')
      .select('comment_id')
      .where({ user_id: viewerId })
      .whereIn('comment_id', commentIds);
    for (const r of rows as Array<{ comment_id: string }>) {
      set.add(String(r.comment_id));
    }
    return set;
  },

  async countComments(postId: string): Promise<number> {
    const row = await db('comments').where({ post_id: postId, status: 'active' }).count('* as cnt').first();
    return Number(row?.cnt || 0);
  },

  async deleteCommentWithCascade(commentId: string, requesterId: string, isPostOwner: boolean) {
    return db.transaction(async (trx) => {
      const query = trx('comments').where({ id: commentId, status: 'active' });
      if (!isPostOwner) query.andWhere({ author_id: requesterId });
      const [removed] = await query.update({ status: 'removed', updated_at: trx.fn.now() }).returning(['id', 'post_id']);
      if (!removed) return 0;

      // Cascade soft-delete direct child replies so counts never drift or leave orphans
      const childRemoved = await trx('comments')
        .where({ parent_id: commentId, status: 'active' })
        .update({ status: 'removed', updated_at: trx.fn.now() });

      const totalRemoved = 1 + Number(childRemoved || 0);
      await adjustCachedMetric(String(removed.post_id), 'comments_count', -totalRemoved);
      return totalRemoved;
    });
  },

  async deleteStoryComment(storyId: string, commentId: string, requesterId: string, isStoryOwner: boolean) {
    return db.transaction(async (trx) => {
      const query = trx('comments').where({ id: commentId, post_id: storyId, status: 'active' });
      if (!isStoryOwner) query.andWhere({ author_id: requesterId });
      const [removed] = await query.update({ status: 'removed', updated_at: trx.fn.now() }).returning(['id', 'post_id']);
      if (!removed) return 0;

      const childRemoved = await trx('comments')
        .where({ parent_id: commentId, status: 'active' })
        .update({ status: 'removed', updated_at: trx.fn.now() });
      const totalRemoved = 1 + Number(childRemoved || 0);
      await adjustCachedMetric(String(removed.post_id), 'comments_count', -totalRemoved);
      return totalRemoved;
    });
  },

  async likeComment(commentId: string, userId: string): Promise<{ likesCount: number; isNewLike: boolean }> {
    return db.transaction(async (trx) => {
      const inserted = await trx('comment_likes')
        .insert({ comment_id: commentId, user_id: userId })
        .onConflict(['comment_id', 'user_id'])
        .ignore()
        .returning('*');
      const isNewLike = inserted.length > 0;
      if (isNewLike) {
        await trx('comments').where({ id: commentId }).increment('likes_count', 1);
      }
      const row = await trx('comments').select('likes_count').where({ id: commentId }).first();
      return { likesCount: Math.max(Number(row?.likes_count || 0), 0), isNewLike };
    });
  },

  async unlikeComment(commentId: string, userId: string): Promise<number> {
    return db.transaction(async (trx) => {
      const deleted = await trx('comment_likes').where({ comment_id: commentId, user_id: userId }).del();
      if (deleted > 0) {
        await trx('comments')
          .where({ id: commentId })
          .update({ likes_count: trx.raw('GREATEST(likes_count - 1, 0)') });
      }
      const row = await trx('comments').select('likes_count').where({ id: commentId }).first();
      return Math.max(Number(row?.likes_count || 0), 0);
    });
  },

  async getBatchMetrics(postIds: string[], viewerId?: string) {
    if (postIds.length === 0) return {};

    const [countsMap, repostRows, viewerLikes, viewerSaves, viewerReposts] = await Promise.all([
      getCachedBatchCounts(postIds),
      db('post_reposts').whereIn('post_id', postIds).select('post_id').count('* as cnt').groupBy('post_id').catch(() => []),
      viewerId ? db('post_likes').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id') : Promise.resolve([]),
      viewerId ? db('post_saves').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id') : Promise.resolve([]),
      viewerId ? db('post_reposts').whereIn('post_id', postIds).andWhere({ user_id: viewerId }).select('post_id').catch(() => []) : Promise.resolve([]),
    ]);

    const repostCountMap = new Map<string, number>();
    for (const r of repostRows as Array<{ post_id: string; cnt: string | number }>) {
      repostCountMap.set(String(r.post_id), Number(r.cnt || 0));
    }
    const likedSet = new Set(viewerLikes.map((r: Record<string, unknown>) => String(r.post_id)));
    const savedSet = new Set(viewerSaves.map((r: Record<string, unknown>) => String(r.post_id)));
    const repostedSet = new Set((viewerReposts as Array<Record<string, unknown>>).map((r) => String(r.post_id)));

    const metrics: Record<
      string,
      {
        likesCount: number;
        commentsCount: number;
        sharesCount: number;
        savesCount: number;
        repostsCount: number;
        isLiked: boolean;
        isSaved: boolean;
        isReposted: boolean;
      }
    > = {};
    for (const id of postIds) {
      const c = countsMap.get(id) || { likesCount: 0, commentsCount: 0, sharesCount: 0, savesCount: 0 };
      metrics[id] = {
        ...c,
        repostsCount: repostCountMap.get(id) || 0,
        isLiked: likedSet.has(id),
        isSaved: savedSet.has(id),
        isReposted: repostedSet.has(id),
      };
    }
    return metrics;
  },

  async getUserActivity(userId: string, limit = 25) {
    const [recentLikes, recentComments, recentSaves] = await Promise.all([
      db('post_likes').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit),
      db('comments').where({ author_id: userId, status: 'active' }).orderBy('created_at', 'desc').limit(limit),
      db('post_saves').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit),
    ]);
    return { recentLikes, recentComments, recentSaves };
  },
};
