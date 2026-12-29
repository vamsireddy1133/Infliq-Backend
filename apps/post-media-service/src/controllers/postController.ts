import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { INTERNAL_TOKEN, kafkaProducer, logger, redis, SOCIAL_SERVICE_URL } from '../config';
import { MediaModel } from '../models/media';
import { createPostSchema, PostModel, updatePostSchema } from '../models/post';

async function attachMedia(posts: Array<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> {
  if (posts.length === 0) return [];
  const allMediaIds = Array.from(
    new Set(
      posts.flatMap((p) => (Array.isArray(p.media_ids) ? (p.media_ids as string[]).map(String) : []))
    )
  );
  const mediaRows = allMediaIds.length > 0 ? await MediaModel.findByIds(allMediaIds) : [];
  const mediaMap = new Map<string, Record<string, unknown>>();
  for (const m of mediaRows as Array<Record<string, unknown>>) {
    mediaMap.set(String(m.id), m);
  }
  return posts.map((p) => {
    const ids = Array.isArray(p.media_ids) ? (p.media_ids as string[]) : [];
    return { ...p, media: ids.map((id) => mediaMap.get(String(id))).filter(Boolean) };
  });
}

async function hydratePosts(posts: Array<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> {
  if (posts.length === 0) return [];
  const authorIds = posts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
  const [summaries, withMedia] = await Promise.all([
    getUserSummaries(redis, authorIds),
    attachMedia(posts),
  ]);

  return withMedia.map((p) => ({
    ...p,
    author: p.is_anonymous ? null : summaries.get(String(p.author_id)) || null,
  }));
}

export const postController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createPostSchema.parse(req.body);
      const authorId = req.user!.sub;
      const isStory = input.type === 'story';
      const isGhost = input.type === 'ghost_note';
      const expiresAt = isStory ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null;

      const post = await PostModel.create({
        author_id: authorId,
        type: input.type,
        feed_channel: isGhost ? 'ghost_note' : input.feedChannel,
        title: input.title,
        caption: input.caption,
        category: input.category,
        hashtags: JSON.stringify(input.hashtags),
        media_ids: JSON.stringify(input.mediaIds),
        location: input.location,
        tagged_user_ids: JSON.stringify(input.taggedUserIds),
        audio_track: input.audioTrack ? JSON.stringify(input.audioTrack) : null,
        filter_metadata: input.filterMetadata ? JSON.stringify(input.filterMetadata) : null,
        community_id: input.communityId || null,
        is_anonymous: isGhost ? input.isAnonymous : false,
        expires_at: expiresAt,
        duration_seconds: input.durationSeconds ?? null,
        visibility: input.visibility,
      });

      if (!isStory) {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, authorId, 'post.created', {
            postId: String(post.id),
            authorId,
            type: input.type,
            feedChannel: post.feed_channel,
            createdAt: Date.now(),
          })
          .catch((err) => logger.error('Failed to publish post.created', { postId: post.id, error: err.message }));
      }

      const [hydrated] = await hydratePosts([post]);
      res.status(201).json({ success: true, post: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({
        type: req.query.type ? String(req.query.type) : undefined,
        feedChannel: req.query.feedChannel ? String(req.query.feedChannel) : undefined,
        communityId: req.query.communityId ? String(req.query.communityId) : undefined,
        authorId: req.query.authorId ? String(req.query.authorId) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        limit,
        offset,
      });
      res.json({ success: true, posts: await hydratePosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async listStories(req: Request, res: Response, next: NextFunction) {
    try {
      const viewerId = req.user?.sub;
      if (!viewerId) {
        return res.json({ success: true, stories: [] });
      }

      const limit = Math.min(Number(req.query.limit || 30), 100);
      let followingIds: string[] = [];
      try {
        const followRes = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/following-ids/${viewerId}`, {
          headers: { 'x-internal-token': INTERNAL_TOKEN },
          signal: AbortSignal.timeout(3000),
        });
        if (followRes.ok) {
          const data = (await followRes.json()) as { ids?: string[] };
          followingIds = Array.isArray(data.ids) ? data.ids : [];
        }
      } catch (err) {
        logger.warn('Failed to fetch following IDs for stories; falling back to own stories only', {
          viewerId,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      // Instagram rule: story tray contains ONLY your own active stories + active stories from accounts you follow
      const allowedAuthorIds = Array.from(new Set([viewerId, ...followingIds]));
      const posts = await PostModel.listActiveStoriesByAuthors(allowedAuthorIds, limit);
      const storyIds = posts.map((p: Record<string, unknown>) => String(p.id));
      const [hydrated, viewerCounts, viewedSet] = await Promise.all([
        hydratePosts(posts),
        PostModel.getViewerCountsBatch(storyIds),
        PostModel.getViewedPostIdsByViewer(storyIds, viewerId),
      ]);

      const stories = hydrated
        .map((s): Record<string, unknown> & { isOwn: boolean; hasSeen: boolean; viewersCount: number } => {
          const isOwn = String(s.author_id) === viewerId;
          const hasSeen = viewedSet.has(String(s.id));
          return {
            ...s,
            isOwn,
            hasSeen,
            viewersCount: isOwn ? viewerCounts.get(String(s.id)) ?? 0 : 0,
          };
        })
        // Instagram tray ordering: own story first -> unseen stories -> seen stories -> newest first
        .sort((a, b) => {
          if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
          if (a.hasSeen !== b.hasSeen) return a.hasSeen ? 1 : -1;
          return new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime();
        });

      res.json({ success: true, stories });
    } catch (err) {
      next(err);
    }
  },

  async listShorts(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({ type: 'short', limit, offset });
      res.json({ success: true, shorts: await hydratePosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async listVision(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const posts = await PostModel.listFiltered({ type: 'vision', category, limit, offset });
      res.json({ success: true, videos: await hydratePosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async listGhostNotes(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({ type: 'ghost_note', limit, offset });
      res.json({ success: true, ghostNotes: await hydratePosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async listArchived(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listArchivedByAuthor(req.user!.sub, limit, offset);
      res.json({ success: true, posts: await hydratePosts(posts) });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const post = await PostModel.findPublishedById(req.params.id);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      const mediaIds: string[] = Array.isArray(post.media_ids) ? post.media_ids : [];
      const taggedIds: string[] = Array.isArray(post.tagged_user_ids) ? post.tagged_user_ids : [];
      const media = mediaIds.length > 0 ? await MediaModel.findByIds(mediaIds) : [];
      const userIdsToFetch = [
        ...(post.is_anonymous ? [] : [String(post.author_id)]),
        ...taggedIds,
      ];
      const summaries = await getUserSummaries(redis, userIdsToFetch);

      res.json({
        success: true,
        post: {
          ...post,
          author: post.is_anonymous ? null : summaries.get(String(post.author_id)) || null,
          taggedUsers: taggedIds.map((id) => summaries.get(id)).filter(Boolean),
          media,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const patch = updatePostSchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.caption !== undefined) fields.caption = patch.caption;
      if (patch.category !== undefined) fields.category = patch.category;
      if (patch.hashtags !== undefined) fields.hashtags = JSON.stringify(patch.hashtags);
      if (patch.location !== undefined) fields.location = patch.location;
      if (patch.visibility !== undefined) fields.visibility = patch.visibility;
      if (patch.isArchived !== undefined) fields.is_archived = patch.isArchived;

      const updated = await PostModel.updateByAuthor(req.params.id, req.user!.sub, fields);
      if (!updated) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      if (patch.isArchived === true) {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, req.user!.sub, 'post.archived', {
            postId: String(updated.id),
            authorId: req.user!.sub,
          })
          .catch((err) => logger.error('Failed to publish post.archived', { postId: updated.id, error: err.message }));
      }

      res.json({ success: true, post: updated });
    } catch (err) {
      next(err);
    }
  },

  async recordView(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = req.params.id;
      const post = await PostModel.findPublishedById(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      const viewerId = req.user?.sub;
      // Record unique viewer for logged-in users (skip author viewing their own story)
      if (viewerId && (post.type !== 'story' || String(post.author_id) !== viewerId)) {
        const { isNewViewer, uniqueViewersCount } = await PostModel.recordViewer(postId, viewerId);
        const viewsCount = Number(post.views_count || 0) + (isNewViewer ? 1 : 0);
        res.json({ success: true, viewsCount, viewersCount: uniqueViewersCount });
        return;
      }

      if (!viewerId) {
        await PostModel.incrementViews(postId);
      }
      const counts = await PostModel.getViewerCountsBatch([postId]);
      res.json({
        success: true,
        viewsCount: Number(post.views_count || 0) + (viewerId ? 0 : 1),
        viewersCount: counts.get(postId) ?? 0,
      });
    } catch (err) {
      next(err);
    }
  },

  async listViewers(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = req.params.id;
      const post = await PostModel.findPublishedById(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      // Stories viewers list is private to the story author
      if (post.type === 'story' && String(post.author_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only the story author can view the viewers list', 'FORBIDDEN');
      }

      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const { totalViewers, rows } = await PostModel.listViewers(postId, limit, offset);
      const viewerIds = rows.map((r) => String(r.viewer_id));
      const summaries = await getUserSummaries(redis, viewerIds);

      const viewers = rows.map((r) => {
        const summary = summaries.get(String(r.viewer_id));
        return {
          id: String(r.viewer_id),
          username: summary?.username || 'user',
          name: summary?.name || '',
          avatar: summary?.avatar || null,
          isVerified: Boolean(summary?.isVerified),
          viewedAt: r.viewed_at,
        };
      });

      res.json({
        success: true,
        postId,
        viewsCount: Number(post.views_count || 0),
        viewersCount: totalViewers,
        viewers,
      });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await PostModel.softDeleteByAuthor(req.params.id, req.user!.sub);
      if (!updated) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      await kafkaProducer
        .publishEvent(KAFKA_TOPICS.POST_EVENTS, req.user!.sub, 'post.deleted', {
          postId: req.params.id,
          authorId: req.user!.sub,
        })
        .catch((err) => logger.error('Failed to publish post.deleted', { postId: req.params.id, error: err.message }));

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async batchInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { postIds } = z.object({ postIds: z.array(z.string().uuid()).max(100) }).parse(req.body);
      if (postIds.length === 0) {
        res.json({ posts: [] });
        return;
      }
      const posts = await PostModel.findPublishedByIds(postIds);
      res.json({ posts: await attachMedia(posts) });
    } catch (err) {
      next(err);
    }
  },

  async byAuthorsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { authorIds, limit } = z
        .object({ authorIds: z.array(z.string().uuid()).max(500), limit: z.number().int().min(1).max(100).default(30) })
        .parse(req.body);
      if (authorIds.length === 0) {
        res.json({ posts: [] });
        return;
      }
      const posts = await PostModel.findPublishedByAuthors(authorIds, limit);
      res.json({ posts: await attachMedia(posts) });
    } catch (err) {
      next(err);
    }
  },

  async removeInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const post = await PostModel.findPublishedById(req.params.id);
      await PostModel.softDeleteById(req.params.id);
      if (post) {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, String(post.author_id), 'post.deleted', {
            postId: String(post.id),
            authorId: String(post.author_id),
          })
          .catch((err) => logger.error('Failed to publish post.deleted', { postId: post.id, error: err.message }));
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async queryInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({
        type: req.query.type ? String(req.query.type) : undefined,
        feedChannel: req.query.feedChannel ? String(req.query.feedChannel) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        limit,
        offset,
      });
      res.json({ posts: await attachMedia(posts) });
    } catch (err) {
      next(err);
    }
  },
};
