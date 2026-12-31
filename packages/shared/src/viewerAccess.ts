import type Redis from 'ioredis';
import { getInternalServiceToken } from './jwt';
import type { UserSummary } from './types';
import { getUserSummaries } from './userSummaryCache';

type PostRow = Record<string, unknown>;

export interface ViewerAccessDeps {
  loadSummaries: (ids: string[]) => Promise<Map<string, UserSummary>>;
  loadFollowingIds: (viewerId: string) => Promise<string[]>;
  checkCommunity: (communityId: string, userId: string) => Promise<{ isPrivate: boolean; isMember: boolean; failed?: boolean }>;
}

const NO_USER = '00000000-0000-0000-0000-000000000000';

/**
 * Keeps only posts the viewer may see, by post visibility, account privacy and community. When an author or community cannot be checked, the post is hidden
 * rather than risk showing private content. Anonymous posts skip the author check: they name no one.
 */
export async function filterViewablePosts<T extends PostRow>(posts: T[], viewerId: string | undefined, deps: ViewerAccessDeps): Promise<T[]> {
  const others = posts.filter((p) => String(p.author_id) !== viewerId);
  if (others.length === 0) return posts;

  const authorIds = Array.from(new Set(others.filter((p) => !p.is_anonymous).map((p) => String(p.author_id))));
  const communityIds = Array.from(new Set(others.filter((p) => p.community_id).map((p) => String(p.community_id))));
  const [summaries, communities] = await Promise.all([
    authorIds.length > 0 ? deps.loadSummaries(authorIds) : new Map<string, UserSummary>(),
    Promise.all(communityIds.map(async (id) => [id, await deps.checkCommunity(id, viewerId || NO_USER)] as const)),
  ]);

  const needsFollow = (p: T) =>
    p.visibility === 'followers' || (!p.is_anonymous && Boolean(summaries.get(String(p.author_id))?.isPrivate));
  const following = new Set(viewerId && others.some(needsFollow) ? await deps.loadFollowingIds(viewerId) : []);
  const openCommunities = new Set(communities.filter(([, c]) => !c.failed && (!c.isPrivate || c.isMember)).map(([id]) => id));

  return posts.filter((p) => {
    const authorId = String(p.author_id);
    if (authorId === viewerId) return true;
    if (p.visibility === 'private') return false;
    if (p.community_id && !openCommunities.has(String(p.community_id))) return false;
    if (!p.is_anonymous && !summaries.has(authorId)) return false;
    return !needsFollow(p) || following.has(authorId);
  });
}

async function socialGet<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { 'x-internal-token': getInternalServiceToken() },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** The filter every service uses to remove posts from private accounts and communities the viewer cannot see. */
export function createPostViewerFilter(redis: Redis, socialServiceUrl: string) {
  const deps: ViewerAccessDeps = {
    loadSummaries: (ids) => getUserSummaries(redis, ids),
    loadFollowingIds: async (viewerId) =>
      (await socialGet<{ ids?: string[] }>(`${socialServiceUrl}/internal/social/following-ids/${viewerId}`))?.ids ?? [],
    checkCommunity: async (communityId, userId) =>
      (await socialGet<{ isPrivate: boolean; isMember: boolean }>(
        `${socialServiceUrl}/internal/social/communities/${communityId}/member/${userId}`
      )) ?? { isPrivate: false, isMember: false, failed: true },
  };
  return <T extends PostRow>(posts: T[], viewerId?: string): Promise<T[]> => filterViewablePosts(posts, viewerId, deps);
}
