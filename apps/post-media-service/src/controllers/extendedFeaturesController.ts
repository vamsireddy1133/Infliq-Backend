import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, getUserSummaries, HttpError } from '@infliq/shared';
import { db, redis } from '../config';
import { MediaModel } from '../models/media';
import { createPostSchema, extractHashtagsFromText, PostModel, resolveAudioTrack } from '../models/post';
import { createDebateSchema } from '../models/debate';
import { attachTaggedUsers } from '../models/taggedUsers';
import { onlyViewable } from '../services/postAccess';

const createHighlightSchema = z.object({
  title: z.string().min(1).max(80),
  coverUrl: z.string().url().nullable().optional(),
  storyIds: z.array(z.string().uuid()).min(1).max(50),
});

const updateHighlightSchema = z.object({
  title: z.string().min(1).max(80).optional(),
  coverUrl: z.string().url().nullable().optional(),
  storyIds: z.array(z.string().uuid()).max(50).optional(),
});

const createEventSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(2000).default(''),
  category: z.string().max(60).default('general'),
  venue: z.string().max(200).default(''),
  city: z.string().max(120).default(''),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  coverUrl: z.string().url().nullable().optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable().optional(),
  capacity: z.number().int().positive().nullable().optional(),
  priceMinor: z.number().int().min(0).default(0),
  currency: z.string().max(8).default('INR'),
});

async function hydrateSimplePosts(posts: Array<Record<string, unknown>>, viewerId?: string) {
  if (posts.length === 0) return [];
  const authorIds = posts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
  const mediaIds = Array.from(
    new Set(posts.flatMap((p) => (Array.isArray(p.media_ids) ? (p.media_ids as string[]).map(String) : [])))
  );
  const [summaries, mediaRows, withTags] = await Promise.all([
    getUserSummaries(redis, authorIds),
    mediaIds.length > 0 ? MediaModel.findByIds(mediaIds) : Promise.resolve([]),
    attachTaggedUsers(posts, (ids) => getUserSummaries(redis, ids)),
  ]);
  const mediaMap = new Map<string, Record<string, unknown>>();
  for (const m of mediaRows as Array<Record<string, unknown>>) mediaMap.set(String(m.id), m);

  return withTags.map((p) => {
    const ids = Array.isArray(p.media_ids) ? (p.media_ids as string[]) : [];
    const isAnon = Boolean(p.is_anonymous);
    const isOwner = Boolean(viewerId && String(p.author_id) === viewerId);
    return {
      ...p,
      author_id: isAnon && !isOwner ? null : p.author_id,
      author: isAnon ? null : summaries.get(String(p.author_id)) || null,
      media: ids.map((id) => mediaMap.get(String(id))).filter(Boolean),
    };
  });
}

export const extendedFeaturesController = {
  // ===== #3 EVENTS =====
  async listEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const city = req.query.city ? String(req.query.city).trim() : undefined;
      const category = req.query.category ? String(req.query.category).trim() : undefined;
      const q = req.query.q ? String(req.query.q).trim() : undefined;
      const fromDate = req.query.fromDate ? new Date(String(req.query.fromDate)) : undefined;

      const query = db('events').orderBy('starts_at', 'asc').limit(limit).offset(offset);
      if (city) query.whereRaw('LOWER(city) LIKE LOWER(?)', [`%${city}%`]);
      if (category) query.where({ category });
      if (q) {
        query.andWhere((qb) => {
          qb.whereRaw('LOWER(title) LIKE LOWER(?)', [`%${q}%`])
            .orWhereRaw('LOWER(venue) LIKE LOWER(?)', [`%${q}%`])
            .orWhereRaw('LOWER(description) LIKE LOWER(?)', [`%${q}%`]);
        });
      }
      if (fromDate && !Number.isNaN(fromDate.getTime())) {
        query.where('starts_at', '>=', fromDate);
      }

      const events = await query;
      const eventIds = events.map((e: Record<string, unknown>) => String(e.id));
      const counts = eventIds.length
        ? await db('event_bookings').select('event_id').count('* as cnt').whereIn('event_id', eventIds).groupBy('event_id')
        : [];
      const countMap = new Map<string, number>();
      for (const c of counts as Array<{ event_id: string; cnt: string | number }>) countMap.set(String(c.event_id), Number(c.cnt));

      const viewerId = req.user?.sub;
      const bookedSet = new Set<string>();
      if (viewerId && eventIds.length) {
        const myBookings = await db('event_bookings').select('event_id').where({ user_id: viewerId }).whereIn('event_id', eventIds);
        for (const b of myBookings as Array<{ event_id: string }>) bookedSet.add(String(b.event_id));
      }

      const summaries = await getUserSummaries(redis, events.map((e: Record<string, unknown>) => String(e.organizer_id)));
      res.json({
        success: true,
        events: events.map((e: Record<string, unknown>) => ({
          ...e,
          organizer: summaries.get(String(e.organizer_id)) || null,
          attendeesCount: countMap.get(String(e.id)) ?? 0,
          isBooked: bookedSet.has(String(e.id)),
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async getEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'eventId');
      const event = await db('events').where({ id }).first();
      if (!event) throw new HttpError(404, 'Event not found', 'NOT_FOUND');
      const countRow = await db('event_bookings').where({ event_id: id }).count('* as cnt').first();
      const viewerId = req.user?.sub;
      const myBooking = viewerId ? await db('event_bookings').where({ event_id: id, user_id: viewerId }).first() : null;
      const summaries = await getUserSummaries(redis, [String(event.organizer_id)]);
      res.json({
        success: true,
        event: {
          ...event,
          organizer: summaries.get(String(event.organizer_id)) || null,
          attendeesCount: Number(countRow?.cnt || 0),
          isBooked: Boolean(myBooking),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async createEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createEventSchema.parse(req.body);
      const [event] = await db('events')
        .insert({
          organizer_id: req.user!.sub,
          title: input.title,
          description: input.description,
          category: input.category,
          venue: input.venue,
          city: input.city,
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          cover_url: input.coverUrl ?? null,
          starts_at: new Date(input.startsAt),
          ends_at: input.endsAt ? new Date(input.endsAt) : null,
          capacity: input.capacity ?? null,
          price_minor: input.priceMinor,
          currency: input.currency,
        })
        .returning('*');
      res.status(201).json({ success: true, event });
    } catch (err) {
      next(err);
    }
  },

  async bookEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'eventId');
      const event = await db('events').where({ id }).first();
      if (!event) throw new HttpError(404, 'Event not found', 'NOT_FOUND');
      const ticketsCount = Math.min(Math.max(Number(req.body?.ticketsCount || 1), 1), 10);
      if (event.capacity) {
        const booked = await db('event_bookings').where({ event_id: id }).count('* as cnt').first();
        if (Number(booked?.cnt || 0) >= Number(event.capacity)) {
          throw new HttpError(409, 'Event is sold out', 'EVENT_FULL');
        }
      }
      const [booking] = await db('event_bookings')
        .insert({ event_id: id, user_id: req.user!.sub, tickets_count: ticketsCount, status: 'confirmed' })
        .onConflict(['event_id', 'user_id'])
        .merge({ tickets_count: ticketsCount, status: 'confirmed' })
        .returning('*');
      res.status(201).json({ success: true, booked: true, booking });
    } catch (err) {
      next(err);
    }
  },

  async cancelEventBooking(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'eventId');
      await db('event_bookings').where({ event_id: id, user_id: req.user!.sub }).del();
      res.json({ success: true, booked: false });
    } catch (err) {
      next(err);
    }
  },

  // ===== #4 HASHTAGS =====
  async trendingHashtags(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const rows = await db.raw(
        `SELECT LOWER(tag) AS tag, COUNT(*)::int AS posts_count
         FROM posts, jsonb_array_elements_text(hashtags) AS tag
         WHERE status = 'published' AND is_archived = FALSE AND is_draft = FALSE AND visibility = 'public'
           AND type <> 'story'
         GROUP BY LOWER(tag)
         ORDER BY posts_count DESC, LOWER(tag) ASC
         LIMIT ?`,
        [limit]
      );
      const tags = (rows.rows || []) as Array<{ tag: string; posts_count: number }>;
      const viewerId = req.user?.sub;
      const followedSet = new Set<string>();
      if (viewerId && tags.length > 0) {
        const fRows = await db('hashtag_follows')
          .select('tag')
          .where({ user_id: viewerId })
          .whereIn('tag', tags.map((t) => t.tag));
        for (const r of fRows as Array<{ tag: string }>) followedSet.add(String(r.tag));
      }
      res.json({
        success: true,
        hashtags: tags.map((t) => ({
          tag: t.tag,
          postsCount: Number(t.posts_count),
          isFollowing: followedSet.has(t.tag),
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async postsByHashtag(req: Request, res: Response, next: NextFunction) {
    try {
      const tag = String(req.params.tag || '').replace(/^#/, '').trim().toLowerCase();
      if (!tag) throw new HttpError(400, 'Hashtag is required', 'BAD_REQUEST');
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({ hashtag: tag, limit, offset });
      const viewerId = req.user?.sub;
      const followingRow = viewerId ? await db('hashtag_follows').where({ user_id: viewerId, tag }).first() : null;
      res.json({
        success: true,
        tag,
        isFollowing: Boolean(followingRow),
        posts: await hydrateSimplePosts(await onlyViewable(posts, viewerId), viewerId),
        hasMore: posts.length === limit,
      });
    } catch (err) {
      next(err);
    }
  },

  async followHashtag(req: Request, res: Response, next: NextFunction) {
    try {
      const tag = String(req.params.tag || '').replace(/^#/, '').trim().toLowerCase();
      if (!tag) throw new HttpError(400, 'Hashtag is required', 'BAD_REQUEST');
      await db('hashtag_follows').insert({ user_id: req.user!.sub, tag }).onConflict(['user_id', 'tag']).ignore();
      res.json({ success: true, tag, following: true });
    } catch (err) {
      next(err);
    }
  },

  async unfollowHashtag(req: Request, res: Response, next: NextFunction) {
    try {
      const tag = String(req.params.tag || '').replace(/^#/, '').trim().toLowerCase();
      await db('hashtag_follows').where({ user_id: req.user!.sub, tag }).del();
      res.json({ success: true, tag, following: false });
    } catch (err) {
      next(err);
    }
  },

  // ===== #8 STORY HIGHLIGHTS =====
  async createHighlight(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createHighlightSchema.parse(req.body);
      const userId = req.user!.sub;

      // Verify all storyIds belong to this user (allows active OR 24h-expired archived stories)
      const ownedStories = (await db('posts')
        .where({ author_id: userId, type: 'story' })
        .whereIn('id', input.storyIds)
        .select('id', 'media_ids')) as Array<{ id: string; media_ids: string[] }>;

      if (ownedStories.length === 0) {
        throw new HttpError(400, 'At least one valid story owned by you is required', 'INVALID_STORIES');
      }
      const validSet = new Set(ownedStories.map((s) => String(s.id)));
      const validStoryIds = input.storyIds.filter((id) => validSet.has(id));

      // Auto-pick coverUrl from first story's media if not provided
      let coverUrl = input.coverUrl ?? null;
      if (!coverUrl && ownedStories[0]?.media_ids?.[0]) {
        const media = await db('media_assets').where({ id: ownedStories[0].media_ids[0] }).first();
        coverUrl = (media?.thumbnail_url || media?.cdn_url || null) as string | null;
      }

      const [highlight] = await db('story_highlights')
        .insert({
          user_id: userId,
          title: input.title,
          cover_url: coverUrl,
          story_ids: JSON.stringify(validStoryIds),
        })
        .returning('*');
      res.status(201).json({ success: true, highlight });
    } catch (err) {
      next(err);
    }
  },

  async listUserHighlights(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.userId, 'userId');
      // Titles and covers are private too, so check the account before loading anything
      if ((await onlyViewable([{ author_id: userId }], req.user?.sub)).length === 0) {
        res.json({ success: true, highlights: [] });
        return;
      }
      const rows = (await db('story_highlights')
        .where({ user_id: userId })
        .orderBy('created_at', 'desc')
        .limit(50)) as Array<Record<string, unknown>>;

      // Hydrate all referenced stories (including 24h-expired & soft-deleted stories) so Highlights never break
      const allStoryIds = Array.from(
        new Set(rows.flatMap((h) => (Array.isArray(h.story_ids) ? (h.story_ids as string[]).map(String) : [])))
      );
      const storyRows =
        allStoryIds.length > 0
          ? ((await db('posts').where({ author_id: userId, type: 'story' }).whereIn('id', allStoryIds)) as Array<
              Record<string, unknown>
            >)
          : [];
      const hydratedStories = (await hydrateSimplePosts(storyRows, req.user?.sub)) as Array<Record<string, unknown>>;
      const storyMap = new Map<string, Record<string, unknown>>();
      for (const s of hydratedStories) storyMap.set(String(s.id), s);

      const highlights = rows.map((h) => {
        const ids = Array.isArray(h.story_ids) ? (h.story_ids as string[]).map(String) : [];
        const stories = ids.map((sid) => storyMap.get(sid)).filter(Boolean);
        return {
          ...h,
          storiesCount: stories.length,
          stories,
        };
      });

      res.json({ success: true, highlights });
    } catch (err) {
      next(err);
    }
  },

  async updateHighlight(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'highlightId');
      const patch = updateHighlightSchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.coverUrl !== undefined) fields.cover_url = patch.coverUrl;
      if (patch.storyIds !== undefined) fields.story_ids = JSON.stringify(patch.storyIds);
      const [updated] = await db('story_highlights')
        .where({ id, user_id: req.user!.sub })
        .update({ ...fields, updated_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Highlight not found', 'NOT_FOUND');
      res.json({ success: true, highlight: updated });
    } catch (err) {
      next(err);
    }
  },

  async deleteHighlight(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'highlightId');
      const del = await db('story_highlights').where({ id, user_id: req.user!.sub }).del();
      if (!del) throw new HttpError(404, 'Highlight not found', 'NOT_FOUND');
      res.json({ success: true, deleted: true });
    } catch (err) {
      next(err);
    }
  },

  // ===== #12 POST DRAFTS =====
  async listDrafts(req: Request, res: Response, next: NextFunction) {
    try {
      const drafts = await db('posts')
        .where({ author_id: req.user!.sub, is_draft: true })
        .andWhereNot({ status: 'removed' })
        .orderBy('updated_at', 'desc')
        .limit(50);
      res.json({ success: true, drafts: await hydrateSimplePosts(drafts, req.user!.sub) });
    } catch (err) {
      next(err);
    }
  },

  async createDraft(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createPostSchema.parse(req.body);
      const mergedHashtags = Array.from(
        new Set([...input.hashtags.map((h) => h.replace(/^#/, '').toLowerCase()), ...extractHashtagsFromText(input.caption)])
      );
      const resolvedAudio = await resolveAudioTrack(input.audioTrack);
      const [draft] = await db('posts')
        .insert({
          author_id: req.user!.sub,
          type: input.type,
          feed_channel: input.feedChannel,
          title: input.title,
          caption: input.caption,
          category: input.category,
          hashtags: JSON.stringify(mergedHashtags),
          media_ids: JSON.stringify(input.mediaIds),
          location: input.location,
          tagged_user_ids: JSON.stringify(input.taggedUserIds),
          audio_track: resolvedAudio ? JSON.stringify(resolvedAudio) : null,
          visibility: input.visibility,
          status: 'draft',
          is_draft: true,
        })
        .returning('*');
      const [hydrated] = await hydrateSimplePosts([draft], req.user!.sub);
      res.status(201).json({ success: true, draft: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async updateDraft(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'draftId');
      const fields: Record<string, unknown> = {};
      if (req.body.title !== undefined) fields.title = String(req.body.title).slice(0, 200);
      if (req.body.caption !== undefined) fields.caption = String(req.body.caption).slice(0, 2200);
      if (req.body.location !== undefined) fields.location = String(req.body.location).slice(0, 140);
      if (Array.isArray(req.body.mediaIds)) fields.media_ids = JSON.stringify(req.body.mediaIds);
      if (Array.isArray(req.body.hashtags)) fields.hashtags = JSON.stringify(req.body.hashtags);
      if (req.body.publish === true) {
        fields.is_draft = false;
        fields.status = 'published';
      }
      const [updated] = await db('posts')
        .where({ id, author_id: req.user!.sub, is_draft: true })
        .update({ ...fields, updated_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Draft not found', 'NOT_FOUND');
      const [hydrated] = await hydrateSimplePosts([updated], req.user!.sub);
      res.json({ success: true, draft: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async deleteDraft(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'draftId');
      const updated = await db('posts')
        .where({ id, author_id: req.user!.sub, is_draft: true })
        .update({ status: 'removed', updated_at: db.fn.now() });
      if (!updated) throw new HttpError(404, 'Draft not found', 'NOT_FOUND');
      res.json({ success: true, deleted: true });
    } catch (err) {
      next(err);
    }
  },

  // ===== #15 SCHEDULED POSTS =====
  async listScheduled(req: Request, res: Response, next: NextFunction) {
    try {
      const scheduled = await db('posts')
        .where({ author_id: req.user!.sub, status: 'scheduled' })
        .orderBy('scheduled_for', 'asc')
        .limit(50);
      res.json({ success: true, posts: await hydrateSimplePosts(scheduled, req.user!.sub) });
    } catch (err) {
      next(err);
    }
  },

  async createScheduled(req: Request, res: Response, next: NextFunction) {
    try {
      const rawScheduled = req.body?.scheduledFor || req.body?.scheduledAt;
      const scheduledFor = rawScheduled ? new Date(String(rawScheduled)) : null;
      if (!scheduledFor || Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() <= Date.now()) {
        throw new HttpError(400, 'scheduledFor must be a valid future ISO timestamp', 'BAD_REQUEST');
      }
      const input = createPostSchema.parse(req.body);
      const resolvedAudio = await resolveAudioTrack(input.audioTrack);
      const [post] = await db('posts')
        .insert({
          author_id: req.user!.sub,
          type: input.type,
          feed_channel: input.feedChannel,
          title: input.title,
          caption: input.caption,
          category: input.category,
          hashtags: JSON.stringify(input.hashtags),
          media_ids: JSON.stringify(input.mediaIds),
          location: input.location,
          tagged_user_ids: JSON.stringify(input.taggedUserIds),
          audio_track: resolvedAudio ? JSON.stringify(resolvedAudio) : null,
          visibility: input.visibility,
          status: 'scheduled',
          scheduled_for: scheduledFor,
        })
        .returning('*');
      const [hydrated] = await hydrateSimplePosts([post], req.user!.sub);
      res.status(201).json({ success: true, post: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async deleteScheduled(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'postId');
      const updated = await db('posts')
        .where({ id, author_id: req.user!.sub, status: 'scheduled' })
        .update({ status: 'removed', updated_at: db.fn.now() });
      if (!updated) throw new HttpError(404, 'Scheduled post not found', 'NOT_FOUND');
      res.json({ success: true, deleted: true });
    } catch (err) {
      next(err);
    }
  },

  // ===== #13 AUDIO TRACKS =====
  async listAudioTracks(req: Request, res: Response, next: NextFunction) {
    try {
      const q = req.query.q ? String(req.query.q).trim() : '';
      const genre = req.query.genre ? String(req.query.genre).trim() : '';
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const query = db('audio_tracks').orderBy('usage_count', 'desc').limit(limit);
      if (genre) query.where({ genre });
      if (q) {
        query.andWhere((qb) => {
          qb.whereRaw('LOWER(title) LIKE LOWER(?)', [`%${q}%`]).orWhereRaw('LOWER(artist) LIKE LOWER(?)', [`%${q}%`]);
        });
      }
      const tracks = await query;
      res.json({ success: true, tracks });
    } catch (err) {
      next(err);
    }
  },

  async trendingAudioTracks(_req: Request, res: Response, next: NextFunction) {
    try {
      const tracks = await db('audio_tracks').where({ is_trending: true }).orderBy('usage_count', 'desc').limit(20);
      res.json({ success: true, tracks });
    } catch (err) {
      next(err);
    }
  },

  // ===== #14 CREATOR ANALYTICS =====
  async analyticsOverview(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const rows = await db('posts')
        .where({ author_id: userId, status: 'published' })
        .select('id', 'type', 'views_count', 'created_at');
      const totalPosts = rows.filter((r: Record<string, unknown>) => r.type !== 'story').length;
      const totalStories = rows.filter((r: Record<string, unknown>) => r.type === 'story').length;
      const totalViews = rows.reduce((sum: number, r: Record<string, unknown>) => sum + Number(r.views_count || 0), 0);
      const postIds = rows.map((r: Record<string, unknown>) => String(r.id));
      const uniqueViewersRow = postIds.length
        ? await db('post_views').whereIn('post_id', postIds).countDistinct('viewer_id as cnt').first()
        : { cnt: 0 };

      res.json({
        success: true,
        analytics: {
          totalPosts,
          totalStories,
          totalViews,
          uniqueAccountsReached: Number(uniqueViewersRow?.cnt || 0),
          topPosts: rows
            .sort((a: Record<string, unknown>, b: Record<string, unknown>) => Number(b.views_count || 0) - Number(a.views_count || 0))
            .slice(0, 5),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async analyticsPost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.postId, 'postId');
      const post = await db('posts').where({ id: postId, author_id: req.user!.sub }).first();
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');
      const uniqueRow = await db('post_views').where({ post_id: postId }).count('* as cnt').first();
      res.json({
        success: true,
        analytics: {
          postId,
          type: post.type,
          viewsCount: Number(post.views_count || 0),
          uniqueViewers: Number(uniqueRow?.cnt || 0),
          createdAt: post.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  // ===== #23 DEBATES =====
  async listDebates(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const debates = await db('debates').orderBy('created_at', 'desc').limit(limit);
      res.json({ success: true, debates });
    } catch (err) {
      next(err);
    }
  },

  async createDebate(req: Request, res: Response, next: NextFunction) {
    try {
      const bodyWithAlias = {
        ...req.body,
        topic: req.body?.topic ?? req.body?.title,
      };
      const input = createDebateSchema.parse(bodyWithAlias);
      const [debate] = await db('debates')
        .insert({
          author_id: req.user!.sub,
          topic: input.topic,
          description: input.description,
          category: input.category,
          options: JSON.stringify(input.options),
          closes_at: input.closesAt ? new Date(input.closesAt) : null,
        })
        .returning('*');
      res.status(201).json({ success: true, debate });
    } catch (err) {
      next(err);
    }
  },

  async getDebate(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'debateId');
      const debate = await db('debates').where({ id }).first();
      if (!debate) throw new HttpError(404, 'Debate not found', 'NOT_FOUND');

      const [votes, comments] = await Promise.all([
        db('debate_votes').select('option_index').count('* as cnt').where({ debate_id: id }).groupBy('option_index'),
        db('debate_comments').where({ debate_id: id }).orderBy('created_at', 'desc').limit(50),
      ]);
      const viewerId = req.user?.sub;
      const myVote = viewerId ? await db('debate_votes').where({ debate_id: id, user_id: viewerId }).first() : null;
      const summaries = await getUserSummaries(redis, [
        String(debate.author_id),
        ...comments.map((c: Record<string, unknown>) => String(c.author_id)),
      ]);

      const voteCounts: Record<number, number> = {};
      for (const v of votes as Array<{ option_index: number; cnt: string | number }>) {
        voteCounts[Number(v.option_index)] = Number(v.cnt || 0);
      }

      res.json({
        success: true,
        debate: {
          ...debate,
          author: summaries.get(String(debate.author_id)) || null,
          voteCounts,
          myVoteOptionIndex: myVote ? Number(myVote.option_index) : null,
          comments: comments.map((c: Record<string, unknown>) => ({
            ...c,
            author: summaries.get(String(c.author_id)) || null,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async voteDebate(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'debateId');
      const debate = await db('debates').where({ id }).first();
      if (!debate) throw new HttpError(404, 'Debate not found', 'NOT_FOUND');
      const options: string[] = Array.isArray(debate.options) ? debate.options : [];
      const rawIdx = req.body?.optionIndex !== undefined ? req.body.optionIndex : req.body?.optionId;
      const optionIndex = Number(rawIdx);
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= options.length) {
        throw new HttpError(400, 'Invalid optionIndex (must be 0-based integer index into options)', 'BAD_REQUEST');
      }
      await db('debate_votes')
        .insert({ debate_id: id, user_id: req.user!.sub, option_index: optionIndex })
        .onConflict(['debate_id', 'user_id'])
        .merge({ option_index: optionIndex });
      const votes = await db('debate_votes').select('option_index').count('* as cnt').where({ debate_id: id }).groupBy('option_index');
      const voteCounts: Record<number, number> = {};
      for (const v of votes as Array<{ option_index: number; cnt: string | number }>) {
        voteCounts[Number(v.option_index)] = Number(v.cnt || 0);
      }
      res.json({ success: true, optionIndex, voteCounts });
    } catch (err) {
      next(err);
    }
  },

  async commentDebate(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'debateId');
      const debate = await db('debates').where({ id }).first();
      if (!debate) throw new HttpError(404, 'Debate not found', 'NOT_FOUND');
      const body = String(req.body?.body || '').trim();
      if (!body || body.length > 1000) throw new HttpError(400, 'Comment body must be 1–1000 chars', 'BAD_REQUEST');
      const side = req.body?.side ? String(req.body.side).slice(0, 60) : null;
      const [comment] = await db('debate_comments')
        .insert({ debate_id: id, author_id: req.user!.sub, side, body })
        .returning('*');
      const summaries = await getUserSummaries(redis, [req.user!.sub]);
      res.status(201).json({ success: true, comment: { ...comment, author: summaries.get(req.user!.sub) || null } });
    } catch (err) {
      next(err);
    }
  },
};
