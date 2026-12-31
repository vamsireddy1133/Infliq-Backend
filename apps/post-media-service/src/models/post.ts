import { z } from 'zod';
import { db } from '../config';

export const createPostSchema = z
  .object({
    type: z.enum(['post', 'short', 'story', 'vision', 'ghost_note', 'verified_voice']).default('post'),
    feedChannel: z.enum(['general', 'verified', 'global_pulse', 'ghost_note']).default('general'),
    title: z.string().max(200).default(''),
    caption: z.string().max(2200).default(''),
    category: z.string().max(60).default(''),
    hashtags: z.array(z.string().max(60)).max(30).default([]),
    mediaIds: z.array(z.string().uuid()).max(10).default([]),
    location: z.string().max(140).default(''),
    city: z.string().max(120).nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    taggedUserIds: z.array(z.string().uuid()).max(30).default([]),
    audioTrack: z
      .object({
        id: z.string().max(80).optional(),
        title: z.string().max(120).optional(),
        artist: z.string().max(120).optional(),
        url: z.string().url().optional(),
        audioUrl: z.string().url().optional(),
        audio_url: z.string().url().optional(),
        startSeconds: z.number().min(0).max(3600).optional(),
        endSeconds: z.number().min(0).max(3600).optional(),
        start: z.number().min(0).max(3600).optional(),
        end: z.number().min(0).max(3600).optional(),
      })
      .nullable()
      .optional(),
    filterMetadata: z.record(z.unknown()).nullable().optional(),
    communityId: z.string().uuid().nullable().optional(),
    isAnonymous: z.boolean().optional(),
    durationSeconds: z.number().int().positive().max(14400).nullable().optional(),
    visibility: z.enum(['public', 'followers', 'private']).default('public'),
    hideLikeCount: z.boolean().default(false),
    hideShareCount: z.boolean().default(false),
    commentsDisabled: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'story' && val.durationSeconds && val.durationSeconds > 60) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['durationSeconds'],
        message: 'Story video duration cannot exceed 60 seconds',
      });
    }
    if (val.type === 'story' && val.mediaIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mediaIds'],
        message: 'Stories require at least 1 photo or video',
      });
    }
    if (val.type === 'story' && val.mediaIds.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mediaIds'],
        message: 'Each story slide supports at most 1 media item',
      });
    }
  });

export async function resolveAudioTrack(
  raw: z.infer<typeof createPostSchema>['audioTrack']
): Promise<Record<string, unknown> | null> {
  if (!raw) return null;
  const startSeconds = raw.startSeconds ?? raw.start ?? 0;
  const endSeconds = raw.endSeconds ?? raw.end ?? null;
  const isUuid = raw.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.id);
  if (isUuid) {
    const track = await db('audio_tracks').where({ id: raw.id }).first().catch(() => null);
    if (track) {
      await db('audio_tracks').where({ id: raw.id }).increment('usage_count', 1).catch(() => {});
      return {
        id: String(track.id),
        title: String(track.title),
        artist: String(track.artist || ''),
        audio_url: String(track.audio_url),
        url: String(track.audio_url),
        startSeconds,
        endSeconds: endSeconds ?? Number(track.duration_seconds || 30),
      };
    }
  }
  const url = raw.audio_url || raw.audioUrl || raw.url || null;
  if (!raw.title && !url && !raw.id) return null;
  return {
    id: raw.id || null,
    title: raw.title || 'Audio Track',
    artist: raw.artist || '',
    audio_url: url,
    url,
    startSeconds,
    endSeconds,
  };
}

export const updatePostSchema = z.object({
  title: z.string().max(200).optional(),
  caption: z.string().max(2200).optional(),
  category: z.string().max(60).optional(),
  hashtags: z.array(z.string().max(60)).max(30).optional(),
  taggedUserIds: z.array(z.string().uuid()).max(30).optional(),
  location: z.string().max(140).optional(),
  visibility: z.enum(['public', 'followers', 'private']).optional(),
  isArchived: z.boolean().optional(),
  hideLikeCount: z.boolean().optional(),
  hideShareCount: z.boolean().optional(),
  commentsDisabled: z.boolean().optional(),
});

export function extractHashtagsFromText(text: string): string[] {
  const matches = text.match(/#([a-zA-Z0-9_]{1,50})/g) || [];
  return Array.from(new Set(matches.map((m) => m.slice(1).toLowerCase())));
}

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
    taggedUserId?: string;
    category?: string;
    hashtag?: string;
    location?: string;
    city?: string;
    lat?: number;
    lng?: number;
    radiusKm?: number;
    excludeAuthorIds?: string[];
    activeStoriesOnly?: boolean;
    limit: number;
    offset: number;
  }) {
    const query = db('posts')
      .where({ status: 'published', visibility: 'public', is_archived: false, is_draft: false })
      .orderBy('created_at', 'desc')
      .limit(params.limit)
      .offset(params.offset);

    if (params.type && params.type !== 'story') {
      query.andWhere({ type: params.type });
    } else if (!params.activeStoriesOnly) {
      query.andWhereNot({ type: 'story' });
    } else {
      query.andWhere({ type: 'story' });
    }
    if (params.feedChannel) query.andWhere({ feed_channel: params.feedChannel });
    if (params.communityId) query.andWhere({ community_id: params.communityId });
    if (params.authorId) query.andWhere({ author_id: params.authorId });
    if (params.taggedUserId) {
      query.andWhereRaw('tagged_user_ids::text LIKE ?', [`%"${params.taggedUserId}"%`]);
    }
    if (params.category) query.andWhere({ category: params.category });
    if (params.hashtag) {
      query.andWhereRaw('LOWER(hashtags::text) LIKE LOWER(?)', [`%"${params.hashtag.replace(/^#/, '')}"%`]);
    }
    if (params.location) {
      query.andWhereRaw('LOWER(location) LIKE LOWER(?)', [`%${params.location.trim()}%`]);
    }
    if (params.city) {
      query.andWhere((qb) => {
        qb.whereRaw('LOWER(city) LIKE LOWER(?)', [`%${params.city!.trim()}%`]).orWhereRaw(
          'LOWER(location) LIKE LOWER(?)',
          [`%${params.city!.trim()}%`]
        );
      });
    }
    if (
      typeof params.lat === 'number' &&
      !Number.isNaN(params.lat) &&
      typeof params.lng === 'number' &&
      !Number.isNaN(params.lng)
    ) {
      const radiusKm = Math.min(Math.max(params.radiusKm || 50, 1), 500);
      const latDelta = radiusKm / 111;
      const lngDelta = radiusKm / (111 * Math.max(Math.cos((params.lat * Math.PI) / 180), 0.1));
      query
        .whereNotNull('lat')
        .whereNotNull('lng')
        .whereBetween('lat', [params.lat - latDelta, params.lat + latDelta])
        .whereBetween('lng', [params.lng - lngDelta, params.lng + lngDelta]);
    }
    if (params.excludeAuthorIds && params.excludeAuthorIds.length > 0) {
      query.whereNotIn('author_id', params.excludeAuthorIds);
    }
    // Always exclude expired ephemeral posts (stories & 24h ghost notes)
    query.andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()));
    return query;
  },

  searchPosts(q: string, excludeAuthorIds: string[], limit: number, offset: number) {
    const pattern = `%${q.trim()}%`;
    const query = db('posts')
      .where({ status: 'published', visibility: 'public', is_archived: false })
      .andWhereNot({ type: 'story' })
      .andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()))
      .andWhere((qb) => {
        qb.whereRaw('LOWER(caption) LIKE LOWER(?)', [pattern])
          .orWhereRaw('LOWER(title) LIKE LOWER(?)', [pattern])
          .orWhereRaw('LOWER(hashtags::text) LIKE LOWER(?)', [pattern])
          .orWhereRaw('LOWER(location) LIKE LOWER(?)', [pattern]);
      })
      .orderBy('created_at', 'desc')
      .limit(limit)
      .offset(offset);
    if (excludeAuthorIds.length > 0) {
      query.whereNotIn('author_id', excludeAuthorIds);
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

  listExpiredStoriesByAuthor(authorId: string, limit: number, offset: number) {
    return db('posts')
      .where({ author_id: authorId, type: 'story' })
      .andWhereNot({ status: 'removed' })
      .andWhere((qb) => qb.where('expires_at', '<=', new Date()).orWhere({ is_archived: true }))
      .orderBy('created_at', 'desc')
      .limit(limit)
      .offset(offset);
  },

  findPublishedById(id: string) {
    return db('posts').where({ id, status: 'published' }).first();
  },

  /** Same public rules as searchPosts, for posts already picked by the search index. */
  findSearchableByIds(postIds: string[]) {
    return db('posts')
      .whereIn('id', postIds)
      .andWhere({ status: 'published', visibility: 'public', is_archived: false, is_draft: false })
      .andWhereNot({ type: 'story' })
      .andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()));
  },

  /** What access checks need, archived posts included so owners keep access to their own. */
  findAccessRows(postIds: string[]) {
    return db('posts')
      .whereIn('id', postIds)
      .andWhere({ status: 'published' })
      .select('id', 'author_id', 'type', 'visibility', 'is_anonymous', 'is_archived', 'community_id', 'expires_at', 'comments_disabled');
  },

  findPublishedByIds(postIds: string[]) {
    return db('posts').whereIn('id', postIds).andWhere({ status: 'published', is_archived: false });
  },

  findPublishedByAuthors(authorIds: string[], limit: number) {
    return db('posts')
      .whereIn('author_id', authorIds)
      .andWhere({ status: 'published', is_archived: false, is_anonymous: false })
      .whereIn('visibility', ['public', 'followers'])
      .andWhereNot({ type: 'story' })
      .andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()))
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  async listActiveStoriesForViewer(viewerId: string, followingIds: string[], limit: number) {
    // Always fetch owner's active stories first (including private) so SQL LIMIT never drops own story
    const [ownStories, followedStories] = await Promise.all([
      db('posts')
        .where({ author_id: viewerId, type: 'story', status: 'published', is_archived: false })
        .andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()))
        .orderBy('created_at', 'desc')
        .limit(20),
      followingIds.length > 0
        ? db('posts')
            .whereIn('author_id', followingIds)
            .andWhere({ type: 'story', status: 'published', is_archived: false })
            .whereIn('visibility', ['public', 'followers'])
            .andWhere((qb) => qb.whereNull('expires_at').orWhere('expires_at', '>', new Date()))
            .orderBy('created_at', 'desc')
            .limit(Math.max(limit * 2, 60))
        : Promise.resolve([]),
    ]);
    return [...ownStories, ...followedStories];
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
