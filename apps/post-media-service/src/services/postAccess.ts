import { createPostViewerFilter, getInternalServiceToken, getUserSummaries, HttpError } from '@infliq/shared';
import { redis, SOCIAL_SERVICE_URL } from '../config';

export const onlyViewable = createPostViewerFilter(redis, SOCIAL_SERVICE_URL);

export async function fetchSocialIds(path: string): Promise<string[]> {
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

export async function assertCanAccessPost(
  post: Record<string, unknown>,
  viewerId?: string,
  { allowExpired = false }: { allowExpired?: boolean } = {}
): Promise<void> {
  const authorId = String(post.author_id);
  const isOwner = Boolean(viewerId && viewerId === authorId);
  if (isOwner) return;

  // Archived posts are strictly owner-only
  if (post.is_archived) {
    throw new HttpError(404, 'Post not found', 'NOT_FOUND');
  }

  // Expired stories / ephemeral posts are hidden from non-owners
  if (!allowExpired && post.expires_at && new Date(String(post.expires_at)).getTime() <= Date.now()) {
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
  // Private accounts and private communities: only accepted followers and members
  if ((await onlyViewable([post], viewerId)).length === 0) {
    // Name the author only when their own privacy setting is the reason. Anonymous authors are never named.
    const hiddenByAccount = !post.is_anonymous && (await onlyViewable([{ ...post, community_id: null }], viewerId)).length === 0;
    if (!hiddenByAccount) throw new HttpError(403, 'Join this private community to view its posts', 'PRIVATE_COMMUNITY');
    const author = (await getUserSummaries(redis, [authorId])).get(authorId);
    throw new HttpError(403, 'This account is private', 'PRIVATE_ACCOUNT', {
      author: author ? { id: author.id, username: author.username, name: author.name, avatar: author.avatar } : null,
    });
  }
}
