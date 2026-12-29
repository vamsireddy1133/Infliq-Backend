import { z } from 'zod';
import { db } from '../config';

// Matches all 6 Figma post types (Web 3:53739 & 3:55799) + Mobile Final Post (4:21505) + Vision (133:14513)
export const createPostSchema = z.object({
  type: z.enum(['post', 'short', 'story', 'vision', 'ghost_note', 'verified_voice']).default('post'),
  feedChannel: z.enum(['general', 'verified', 'global_pulse', 'ghost_note']).default('general'),
  title: z.string().max(200).default(''),
  caption: z.string().max(2200).default(''),
  category: z.string().max(60).default(''),
  hashtags: z.array(z.string().max(60)).max(30).default([]),
  mediaIds: z.array(z.string().uuid()).max(10).default([]),
  location: z.string().max(140).default(''),
  taggedUserIds: z.array(z.string().uuid()).max(30).default([]),
  audioTrack: z
    .object({
      id: z.string().max(80).optional(),
      title: z.string().max(120),
      artist: z.string().max(120).optional(),
      url: z.string().url().optional(),
    })
    .nullable()
    .optional(),
  filterMetadata: z.record(z.unknown()).nullable().optional(),
  communityId: z.string().uuid().nullable().optional(),
  isAnonymous: z.boolean().default(false),
  durationSeconds: z.number().int().positive().max(14400).nullable().optional(),
  visibility: z.enum(['public', 'followers', 'private']).default('public'),
});

export const updatePostSchema = z.object({
  title: z.string().max(200).optional(),
  caption: z.string().max(2200).optional(),
  category: z.string().max(60).optional(),
  hashtags: z.array(z.string().max(60)).max(30).optional(),
  location: z.string().max(140).optional(),
  visibility: z.enum(['public', 'followers', 'private']).optional(),
  isArchived: z.boolean().optional(),
});

export const PostModel = {
  async create(data: Record<string, unknown>) {
    const [post] = await db('posts').insert(data).returning('*');
    return post;
  },

  listFiltered(params: {
    type?: string;
    feedChannel?: string;
    communityId?: string;
    authorId?: string;
    category?: string;
    activeStoriesOnly?: boolean;
    limit: number;
    offset: number;
  }) {
    const query = db('posts')
      .where({ status: 'published', visibility: 'public', is_archived: false })
      .orderBy('created_at', 'desc')
      .limit(params.limit)
      .offset(params.offset);

    if (params.type) {
      query.andWhere({ type: params.type });
    } else {
      // Stories belong exclusively to /api/posts/stories (or explicit ?type=story), never mixed into general posts/feeds
      query.andWhereNot({ type: 'story' });
    }
    if (params.feedChannel) query.andWhere({ feed_channel: params.feedChannel });
    if (params.communityId) query.andWhere({ community_id: params.communityId });
    if (params.authorId) query.andWhere({ author_id: params.authorId });
    if (params.category) query.andWhere({ category: params.category });
    if (params.activeStoriesOnly) {
      query.andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()));
    }
    return query;
  },

  listArchivedByAuthor(authorId: string, limit: number, offset: number) {
    return db('posts')
      .where({ author_id: authorId, is_archived: true })
      .andWhereNot({ status: 'removed' })
      .orderBy('updated_at', 'desc')
      .limit(limit)
      .offset(offset);
  },

  findPublishedById(id: string) {
    return db('posts').where({ id, status: 'published' }).first();
  },

  findPublishedByIds(postIds: string[]) {
    return db('posts').whereIn('id', postIds).andWhere({ status: 'published', is_archived: false });
  },

  findPublishedByAuthors(authorIds: string[], limit: number) {
    return db('posts')
      .whereIn('author_id', authorIds)
      .andWhere({ status: 'published', is_archived: false })
      .andWhereNot({ type: 'story' })
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  listActiveStoriesByAuthors(authorIds: string[], limit: number) {
    if (authorIds.length === 0) return Promise.resolve([]);
    return db('posts')
      .whereIn('author_id', authorIds)
      .andWhere({ type: 'story', status: 'published', is_archived: false })
      .whereIn('visibility', ['public', 'followers'])
      .andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()))
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  async getViewedPostIdsByViewer(postIds: string[], viewerId: string): Promise<Set<string>> {
    const set = new Set<string>();
    if (postIds.length === 0 || !viewerId) return set;
    const rows = await db('post_views')
      .select('post_id')
      .where({ viewer_id: viewerId })
      .whereIn('post_id', postIds);
    for (const r of rows as Array<{ post_id: string }>) {
      set.add(String(r.post_id));
    }
    return set;
  },

  async updateByAuthor(id: string, authorId: string, fields: Record<string, unknown>) {
    const [updated] = await db('posts')
      .where({ id, author_id: authorId })
      .andWhereNot({ status: 'removed' })
      .update({ ...fields, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },

  incrementViews(id: string) {
    return db('posts').where({ id, status: 'published' }).increment('views_count', 1);
  },

  async recordViewer(postId: string, viewerId: string): Promise<{ isNewViewer: boolean; uniqueViewersCount: number }> {
    const inserted = await db('post_views')
      .insert({ post_id: postId, viewer_id: viewerId })
      .onConflict(['post_id', 'viewer_id'])
      .ignore()
      .returning('viewer_id');

    const isNewViewer = inserted.length > 0;
    if (!isNewViewer) {
      await db('post_views')
        .where({ post_id: postId, viewer_id: viewerId })
        .update({ viewed_at: db.fn.now() });
    } else {
      await db('posts').where({ id: postId, status: 'published' }).increment('views_count', 1);
    }

    const row = await db('post_views').where({ post_id: postId }).count('* as cnt').first();
    return { isNewViewer, uniqueViewersCount: Number(row?.cnt || 0) };
  },

  async listViewers(postId: string, limit: number, offset: number) {
    const [countRow, rows] = await Promise.all([
      db('post_views').where({ post_id: postId }).count('* as cnt').first(),
      db('post_views')
        .select('viewer_id', 'viewed_at')
        .where({ post_id: postId })
        .orderBy('viewed_at', 'desc')
        .limit(limit)
        .offset(offset),
    ]);
    return {
      totalViewers: Number(countRow?.cnt || 0),
      rows: rows as Array<{ viewer_id: string; viewed_at: string }>,
    };
  },

  async getViewerCountsBatch(postIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (postIds.length === 0) return map;
    const rows = await db('post_views')
      .select('post_id')
      .count('* as cnt')
      .whereIn('post_id', postIds)
      .groupBy('post_id');
    for (const r of rows as Array<{ post_id: string; cnt: string | number }>) {
      map.set(String(r.post_id), Number(r.cnt || 0));
    }
    return map;
  },

  softDeleteByAuthor(id: string, authorId: string) {
    return db('posts')
      .where({ id, author_id: authorId })
      .update({ status: 'removed', updated_at: db.fn.now() });
  },

  softDeleteById(id: string) {
    return db('posts').where({ id }).update({ status: 'removed', updated_at: db.fn.now() });
  },
};
