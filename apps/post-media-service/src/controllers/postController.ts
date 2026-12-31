import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, getInternalServiceToken, getUserSummaries, HttpError, KAFKA_TOPICS } from '@infliq/shared';
import { kafkaProducer, logger, redis, SOCIAL_SERVICE_URL } from '../config';
import { MediaModel } from '../models/media';
import { createPostSchema, extractHashtagsFromText, PostModel, resolveAudioTrack, updatePostSchema } from '../models/post';
import { attachTaggedUsers } from '../models/taggedUsers';
import { filterViewablePosts } from '../services/viewerAccess';

async function fetchSocialIds(path: string): Promise<string[]> {
  try {
    const res = await fetch(`${SOCIAL_SERVICE_URL}${path}`, {
      headers: { 'x-internal-token': getInternalServiceToken() },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { ids?: string[] };
    return Array.isArray(data.ids) ? data.ids : [];
  } catch {
    return [];
  }
}

async function checkSocialFlag(path: string, key: string): Promise<boolean> {
  try {
    const res = await fetch(`${SOCIAL_SERVICE_URL}${path}`, {
      headers: { 'x-internal-token': getInternalServiceToken() },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as Record<string, unknown>;
    return Boolean(data[key]);
  } catch {
    return false;
  }
}

async function checkCommunityMembership(communityId: string, userId: string): Promise<{ exists: boolean; isPrivate: boolean; isMember: boolean; failed?: boolean }> {
  try {
    const res = await fetch(`${SOCIAL_SERVICE_URL}/internal/social/communities/${communityId}/member/${userId}`, {
      headers: { 'x-internal-token': getInternalServiceToken() },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return { exists: true, isPrivate: false, isMember: false, failed: true };
    return (await res.json()) as { exists: boolean; isPrivate: boolean; isMember: boolean };
  } catch {
    return { exists: true, isPrivate: false, isMember: false, failed: true };
  }
}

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
  const withTags = await attachTaggedUsers(posts, (ids) => getUserSummaries(redis, ids));
  return withTags.map((p) => {
    const ids = Array.isArray(p.media_ids) ? (p.media_ids as string[]) : [];
    return {
      ...p,
      hideLikeCount: Boolean(p.hide_like_count),
      hideShareCount: Boolean(p.hide_share_count),
      commentsDisabled: Boolean(p.comments_disabled),
      media: ids.map((id) => mediaMap.get(String(id))).filter(Boolean),
    };
  });
}

async function hydratePosts(
  posts: Array<Record<string, unknown>>,
  viewerId?: string
): Promise<Array<Record<string, unknown>>> {
  if (posts.length === 0) return [];
  const authorIds = posts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id));
  const [summaries, withMedia] = await Promise.all([
    getUserSummaries(redis, authorIds),
    attachMedia(posts),
  ]);

  return withMedia.map((p) => {
    const isAnon = Boolean(p.is_anonymous);
    const isOwner = Boolean(viewerId && String(p.author_id) === viewerId);
    return {
      ...p,
      // Redact author_id on anonymous Ghost Notes for non-owners
      author_id: isAnon && !isOwner ? null : p.author_id,
      author: isAnon ? null : summaries.get(String(p.author_id)) || null,
      hideLikeCount: Boolean(p.hide_like_count),
      hideShareCount: Boolean(p.hide_share_count),
      commentsDisabled: Boolean(p.comments_disabled),
    };
  });
}

/** Removes posts from private accounts the viewer does not follow and private communities they have not joined. */
function onlyViewable(posts: Array<Record<string, unknown>>, viewerId?: string) {
  return filterViewablePosts(posts, viewerId, {
    loadSummaries: (ids) => getUserSummaries(redis, ids),
    loadFollowingIds: (id) => fetchSocialIds(`/internal/social/following-ids/${id}`),
    checkCommunity: (communityId, userId) => checkCommunityMembership(communityId, userId),
  });
}

async function assertCanAccessPost(post: Record<string, unknown>, viewerId?: string): Promise<void> {
  const authorId = String(post.author_id);
  const isOwner = Boolean(viewerId && viewerId === authorId);
  if (isOwner) return;

  // Archived posts are strictly owner-only
  if (post.is_archived) {
    throw new HttpError(404, 'Post not found', 'NOT_FOUND');
  }

  // Expired stories / ephemeral posts are hidden from non-owners
  if (post.expires_at && new Date(String(post.expires_at)).getTime() <= Date.now()) {
    throw new HttpError(404, 'Post has expired', 'EXPIRED');
  }

  // Private posts are strictly owner-only
  if (post.visibility === 'private') {
    throw new HttpError(403, 'This post is private', 'FORBIDDEN');
  }

  // Bidirectional block check
  if (viewerId) {
    const blocked = await checkSocialFlag(`/internal/social/is-blocked?userA=${viewerId}&userB=${authorId}`, 'blocked');
    if (blocked) throw new HttpError(403, 'Access denied', 'BLOCKED');
  }

  // Followers-only posts require an accepted follow
  if (post.visibility === 'followers') {
    if (!viewerId) throw new HttpError(403, 'Follow this account to view this post', 'FORBIDDEN');
    const following = await checkSocialFlag(`/internal/social/is-following?followerId=${viewerId}&followingId=${authorId}`, 'following');
    if (!following) throw new HttpError(403, 'Follow this account to view this post', 'FORBIDDEN');
  }
}

export const postController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createPostSchema.parse(req.body);
      const authorId = req.user!.sub;
      const isStory = input.type === 'story';
      const isGhost = input.type === 'ghost_note';
      const isAnonymous = isGhost ? (input.isAnonymous ?? true) : false;
      const expiresAt = isStory || isGhost ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null;

      // Verify ownership of all attached mediaIds (prevents IDOR media attachment)
      if (input.mediaIds.length > 0) {
        const assets = await MediaModel.findByIds(input.mediaIds);
        if (assets.length !== input.mediaIds.length) {
          throw new HttpError(400, 'One or more mediaIds do not exist', 'INVALID_MEDIA');
        }
        for (const asset of assets as Array<Record<string, unknown>>) {
          if (String(asset.owner_id) !== authorId) {
            throw new HttpError(403, 'You can only attach media uploaded by your own account', 'FORBIDDEN');
          }
          if (asset.status === 'failed') {
            throw new HttpError(400, 'Cannot attach failed media asset', 'MEDIA_FAILED');
          }
        }
      }

      // Verify community membership if posting into a community
      if (input.communityId) {
        const membership = await checkCommunityMembership(input.communityId, authorId);
        if (!membership.exists) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
        if (!membership.isMember) {
          throw new HttpError(403, 'You must join the community before posting in it', 'FORBIDDEN');
        }
      }

      // Auto-extract #hashtags from caption and merge with explicit hashtags
      const mergedHashtags = Array.from(
        new Set([...input.hashtags.map((h) => h.replace(/^#/, '').toLowerCase()), ...extractHashtagsFromText(input.caption)])
      ).slice(0, 30);

      const resolvedAudio = await resolveAudioTrack(input.audioTrack);
      const post = await PostModel.create({
        author_id: authorId,
        type: input.type,
        feed_channel: isGhost ? 'ghost_note' : input.feedChannel,
        title: input.title,
        caption: input.caption,
        category: input.category,
        hashtags: JSON.stringify(mergedHashtags),
        media_ids: JSON.stringify(input.mediaIds),
        location: input.location,
        city: input.city ?? null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        tagged_user_ids: JSON.stringify(input.taggedUserIds),
        audio_track: resolvedAudio ? JSON.stringify(resolvedAudio) : null,
        filter_metadata: input.filterMetadata ? JSON.stringify(input.filterMetadata) : null,
        community_id: input.communityId || null,
        is_anonymous: isAnonymous,
        expires_at: expiresAt,
        duration_seconds: input.durationSeconds ?? null,
        visibility: input.visibility,
        hide_like_count: input.hideLikeCount,
        hide_share_count: input.hideShareCount,
        comments_disabled: input.commentsDisabled,
      });

      // Never fan out stories, anonymous ghost notes, or private posts into followers' Home feeds
      if (!isStory && !isAnonymous && input.visibility !== 'private') {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, authorId, 'post.created', {
            postId: String(post.id),
            authorId,
            type: input.type,
            feedChannel: post.feed_channel,
            visibility: input.visibility,
            createdAt: Date.now(),
          })
          .catch((err) => logger.error('Failed to publish post.created', { postId: post.id, error: err.message }));
      }

      const [hydrated] = await hydratePosts([post], authorId);
      res.status(201).json({ success: true, post: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const requestedType = req.query.type ? String(req.query.type) : undefined;
      // Block unauthenticated/generic story leak via GET /api/posts?type=story
      if (requestedType === 'story') {
        throw new HttpError(400, 'Stories are served via GET /api/posts/stories', 'USE_STORIES_ENDPOINT');
      }

      const viewerId = req.user?.sub;
      const communityId = req.query.communityId ? assertUuid(String(req.query.communityId), 'communityId') : undefined;
      if (communityId) {
        if (viewerId) {
          const m = await checkCommunityMembership(communityId, viewerId);
          if (m.isPrivate && !m.isMember) {
            throw new HttpError(403, 'Join this private community to view its posts', 'PRIVATE_COMMUNITY');
          }
        } else {
          // Unauthenticated check against private community
          const m = await checkCommunityMembership(communityId, '00000000-0000-0000-0000-000000000000');
          if (m.isPrivate) {
            throw new HttpError(403, 'Join this private community to view its posts', 'PRIVATE_COMMUNITY');
          }
        }
      }

      const excludeAuthorIds = viewerId ? await fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`) : [];
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({
        type: requestedType,
        feedChannel: req.query.feedChannel ? String(req.query.feedChannel) : undefined,
        communityId,
        authorId: req.query.authorId ? assertUuid(String(req.query.authorId), 'authorId') : undefined,
        taggedUserId: req.query.taggedUserId ? assertUuid(String(req.query.taggedUserId), 'taggedUserId') : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        hashtag: req.query.hashtag ? String(req.query.hashtag) : undefined,
        location: req.query.location ? String(req.query.location) : undefined,
        city: req.query.city ? String(req.query.city) : undefined,
        lat: req.query.lat !== undefined ? Number(req.query.lat) : undefined,
        lng: req.query.lng !== undefined ? Number(req.query.lng) : undefined,
        radiusKm: req.query.radius !== undefined ? Number(req.query.radius) : undefined,
        excludeAuthorIds,
        limit,
        offset,
      });
      res.json({ success: true, posts: await hydratePosts(posts, viewerId) });
    } catch (err) {
      next(err);
    }
  },

  async search(req: Request, res: Response, next: NextFunction) {
    try {
      const q = String(req.query.q || '').trim();
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      if (!q) {
        res.json({ success: true, posts: [] });
        return;
      }
      const viewerId = req.user?.sub;
      const excludeAuthorIds = viewerId ? await fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`) : [];
      const posts = await onlyViewable(await PostModel.searchPosts(q, excludeAuthorIds, limit, offset), viewerId);
      res.json({ success: true, posts: await hydratePosts(posts, viewerId) });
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
      const [followingIds, blockedIds, mutedIds] = await Promise.all([
        fetchSocialIds(`/internal/social/following-ids/${viewerId}`),
        fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`),
        fetchSocialIds(`/internal/social/muted-ids/${viewerId}`),
      ]);
      const hiddenSet = new Set([...blockedIds, ...mutedIds]);
      const visibleFollowing = followingIds.filter((id) => id !== viewerId && !hiddenSet.has(id));

      const posts = await PostModel.listActiveStoriesForViewer(viewerId, visibleFollowing, limit);
      const storyIds = posts.map((p: Record<string, unknown>) => String(p.id));
      const [hydrated, viewerCounts, viewedSet] = await Promise.all([
        hydratePosts(posts, viewerId),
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
        .sort((a, b) => {
          if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
          if (a.hasSeen !== b.hasSeen) return a.hasSeen ? 1 : -1;
          return new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime();
        })
        .slice(0, limit);

      res.json({ success: true, stories });
    } catch (err) {
      next(err);
    }
  },

  async listStoryArchive(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listExpiredStoriesByAuthor(req.user!.sub, limit, offset);
      const storyIds = posts.map((p: Record<string, unknown>) => String(p.id));
      const [hydrated, viewerCounts] = await Promise.all([
        hydratePosts(posts, req.user!.sub),
        PostModel.getViewerCountsBatch(storyIds),
      ]);
      res.json({
        success: true,
        stories: hydrated.map((s) => ({ ...s, viewersCount: viewerCounts.get(String(s.id)) ?? 0 })),
      });
    } catch (err) {
      next(err);
    }
  },

  async listShorts(req: Request, res: Response, next: NextFunction) {
    try {
      const viewerId = req.user?.sub;
      const excludeAuthorIds = viewerId ? await fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`) : [];
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({ type: 'short', excludeAuthorIds, limit, offset });
      res.json({ success: true, shorts: await hydratePosts(posts, viewerId) });
    } catch (err) {
      next(err);
    }
  },

  async listVision(req: Request, res: Response, next: NextFunction) {
    try {
      const viewerId = req.user?.sub;
      const excludeAuthorIds = viewerId ? await fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`) : [];
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const posts = await PostModel.listFiltered({ type: 'vision', category, excludeAuthorIds, limit, offset });
      res.json({ success: true, videos: await hydratePosts(posts, viewerId) });
    } catch (err) {
      next(err);
    }
  },

  async listGhostNotes(req: Request, res: Response, next: NextFunction) {
    try {
      const viewerId = req.user?.sub;
      const excludeAuthorIds = viewerId ? await fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`) : [];
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({ type: 'ghost_note', excludeAuthorIds, limit, offset });
      res.json({ success: true, ghostNotes: await hydratePosts(posts, viewerId) });
    } catch (err) {
      next(err);
    }
  },

  async listArchived(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listArchivedByAuthor(req.user!.sub, limit, offset);
      res.json({ success: true, posts: await hydratePosts(posts, req.user!.sub) });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.id, 'postId');
      const post = await PostModel.findPublishedById(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      const viewerId = req.user?.sub;
      await assertCanAccessPost(post, viewerId);

      const mediaIds: string[] = Array.isArray(post.media_ids) ? post.media_ids : [];
      const taggedIds: string[] = Array.isArray(post.tagged_user_ids) ? post.tagged_user_ids : [];
      const media = mediaIds.length > 0 ? await MediaModel.findByIds(mediaIds) : [];
      const userIdsToFetch = [...(post.is_anonymous ? [] : [String(post.author_id)]), ...taggedIds];
      const summaries = await getUserSummaries(redis, userIdsToFetch);
      const isOwner = Boolean(viewerId && String(post.author_id) === viewerId);

      res.json({
        success: true,
        post: {
          ...post,
          author_id: post.is_anonymous && !isOwner ? null : post.author_id,
          author: post.is_anonymous ? null : summaries.get(String(post.author_id)) || null,
          taggedUsers: taggedIds.map((id) => summaries.get(id)).filter(Boolean),
          media,
          hideLikeCount: Boolean(post.hide_like_count),
          hideShareCount: Boolean(post.hide_share_count),
          commentsDisabled: Boolean(post.comments_disabled),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.id, 'postId');
      const patch = updatePostSchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.caption !== undefined) fields.caption = patch.caption;
      if (patch.category !== undefined) fields.category = patch.category;
      if (patch.hashtags !== undefined) fields.hashtags = JSON.stringify(patch.hashtags);
      if (patch.taggedUserIds !== undefined) fields.tagged_user_ids = JSON.stringify(patch.taggedUserIds);
      if (patch.location !== undefined) fields.location = patch.location;
      if (patch.visibility !== undefined) fields.visibility = patch.visibility;
      if (patch.isArchived !== undefined) fields.is_archived = patch.isArchived;
      if (patch.hideLikeCount !== undefined) fields.hide_like_count = patch.hideLikeCount;
      if (patch.hideShareCount !== undefined) fields.hide_share_count = patch.hideShareCount;
      if (patch.commentsDisabled !== undefined) fields.comments_disabled = patch.commentsDisabled;

      const updated = await PostModel.updateByAuthor(postId, req.user!.sub, fields);
      if (!updated) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      if (patch.isArchived === true || patch.visibility === 'private') {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, req.user!.sub, 'post.archived', {
            postId: String(updated.id),
            authorId: req.user!.sub,
          })
          .catch((err) => logger.error('Failed to publish post.archived', { postId: updated.id, error: err.message }));
      } else if (patch.isArchived === false && updated.type !== 'story' && !updated.is_anonymous && updated.visibility !== 'private') {
        await kafkaProducer
          .publishEvent(KAFKA_TOPICS.POST_EVENTS, req.user!.sub, 'post.created', {
            postId: String(updated.id),
            authorId: req.user!.sub,
            type: updated.type,
            feedChannel: updated.feed_channel,
            visibility: updated.visibility,
            createdAt: new Date(String(updated.created_at)).getTime(),
          })
          .catch((err) => logger.error('Failed to re-publish unarchived post', { postId: updated.id, error: err.message }));
      }

      res.json({
        success: true,
        post: {
          ...updated,
          hideLikeCount: Boolean(updated.hide_like_count),
          hideShareCount: Boolean(updated.hide_share_count),
          commentsDisabled: Boolean(updated.comments_disabled),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async recordView(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.id, 'postId');
      const post = await PostModel.findPublishedById(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      const viewerId = req.user?.sub;
      await assertCanAccessPost(post, viewerId);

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
      const postId = assertUuid(req.params.id, 'postId');
      const post = await PostModel.findPublishedById(postId);
      if (!post) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      // Individual viewer identities are strictly owner-only across all content types
      if (String(post.author_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only the author can view the viewers list', 'FORBIDDEN');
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
      const postId = assertUuid(req.params.id, 'postId');
      const updated = await PostModel.softDeleteByAuthor(postId, req.user!.sub);
      if (!updated) throw new HttpError(404, 'Post not found', 'NOT_FOUND');

      await kafkaProducer
        .publishEvent(KAFKA_TOPICS.POST_EVENTS, req.user!.sub, 'post.deleted', {
          postId,
          authorId: req.user!.sub,
        })
        .catch((err) => logger.error('Failed to publish post.deleted', { postId, error: err.message }));

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  /** Live permission check for posts found through the search index. */
  async visibleInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { postIds, viewerId } = z
        .object({ postIds: z.array(z.string().uuid()).max(100), viewerId: z.string().uuid().optional() })
        .parse(req.body);
      const rows: Array<Record<string, unknown>> = postIds.length > 0 ? await PostModel.findSearchableByIds(postIds) : [];
      const byId = new Map(rows.map((p) => [String(p.id), p]));
      const blocked = new Set(viewerId ? await fetchSocialIds(`/internal/social/blocked-ids/${viewerId}`) : []);
      const ordered = postIds
        .flatMap((id): Array<Record<string, unknown>> => {
          const post = byId.get(id);
          return post ? [post] : [];
        })
        .filter((p) => !blocked.has(String(p.author_id)));
      const posts = await onlyViewable(ordered, viewerId);
      res.json({ posts: await hydratePosts(posts, viewerId), goneIds: postIds.filter((id) => !byId.has(id)) });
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

  async queryInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 20), 50);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const posts = await PostModel.listFiltered({
        type: req.query.type ? String(req.query.type) : undefined,
        feedChannel: req.query.feedChannel ? String(req.query.feedChannel) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        hashtag: req.query.hashtag ? String(req.query.hashtag) : undefined,
        city: req.query.city ? String(req.query.city) : undefined,
        lat: req.query.lat !== undefined ? Number(req.query.lat) : undefined,
        lng: req.query.lng !== undefined ? Number(req.query.lng) : undefined,
        radiusKm: req.query.radius !== undefined ? Number(req.query.radius) : undefined,
        limit,
        offset,
      });
      res.json({ posts: await attachMedia(posts) });
    } catch (err) {
      next(err);
    }
  },

  async removeInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.id, 'postId');
      await PostModel.softDeleteById(postId);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
};
