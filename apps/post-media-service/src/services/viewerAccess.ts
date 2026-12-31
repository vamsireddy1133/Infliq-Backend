import type { UserSummary } from '@infliq/shared';

type PostRow = Record<string, unknown>;

export interface ViewerAccessDeps {
  loadSummaries: (ids: string[]) => Promise<Map<string, UserSummary>>;
  loadFollowingIds: (viewerId: string) => Promise<string[]>;
  checkCommunity: (communityId: string, userId: string) => Promise<{ isPrivate: boolean; isMember: boolean; failed?: boolean }>;
}

const NO_USER = '00000000-0000-0000-0000-000000000000';

/**
 * Keeps only posts the viewer may see. When an author or community cannot be checked, the post is hidden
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

  const hasPrivateAuthor = authorIds.some((id) => summaries.get(id)?.isPrivate);
  const following = new Set(viewerId && hasPrivateAuthor ? await deps.loadFollowingIds(viewerId) : []);
  const openCommunities = new Set(communities.filter(([, c]) => !c.failed && (!c.isPrivate || c.isMember)).map(([id]) => id));

  return posts.filter((p) => {
    const authorId = String(p.author_id);
    if (authorId === viewerId) return true;
    if (p.community_id && !openCommunities.has(String(p.community_id))) return false;
    if (p.is_anonymous) return true;
    const author = summaries.get(authorId);
    return Boolean(author) && (!author!.isPrivate || following.has(authorId));
  });
}
