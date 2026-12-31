import { getInternalServiceToken, type UserSummary } from '@infliq/shared';

type Doc = Record<string, unknown>;

/** The search index only ranks results. Everything returned to a user is loaded live through here. */
async function postInternal<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': getInternalServiceToken() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Newest posts for the index, private accounts included so their followers can still find them.
 * Anonymous posts carry nothing that names the author.
 */
export async function loadPostsToIndex(
  postsUrl: string,
  loadSummaries: (ids: string[]) => Promise<Map<string, UserSummary>>
): Promise<Doc[]> {
  const res = await fetch(`${postsUrl}/internal/posts/query?limit=50`, {
    headers: { 'x-internal-token': getInternalServiceToken() },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Loading posts to index responded ${res.status}`);
  const { posts } = (await res.json()) as { posts: Doc[] };
  const authors = await loadSummaries(posts.filter((p) => !p.is_anonymous).map((p) => String(p.author_id)));
  return posts.map((p) =>
    p.is_anonymous ? { ...p, author_id: null, author: null } : { ...p, author: authors.get(String(p.author_id)) ?? null }
  );
}

/** Posts this viewer may see, in the given order. goneIds are deleted, expired or no longer public. */
export async function loadVisiblePosts(postsUrl: string, postIds: string[], viewerId?: string) {
  if (postIds.length === 0) return { posts: [] as Doc[], goneIds: [] as string[] };
  return postInternal<{ posts: Doc[]; goneIds: string[] }>(`${postsUrl}/internal/posts/visible`, { postIds, viewerId });
}

/** Communities that still exist, in the given order, with this viewer's own join state. */
export async function loadCommunities(socialUrl: string, ids: string[], viewerId?: string): Promise<Doc[]> {
  if (ids.length === 0) return [];
  const data = await postInternal<{ communities: Doc[] }>(`${socialUrl}/internal/social/communities/by-ids`, { ids, viewerId });
  return data.communities;
}

/** Drops deleted or suspended accounts and refreshes the fields that may have changed since indexing. */
export async function keepActiveUsers(authUrl: string, users: Doc[]): Promise<Doc[]> {
  if (users.length === 0) return [];
  const data = await postInternal<{ users: Doc[] }>(`${authUrl}/internal/users/summaries`, { userIds: users.map((u) => String(u.id)) });
  const live = new Map(data.users.map((u) => [String(u.id), u]));
  return users.flatMap((u) => {
    const now = live.get(String(u.id));
    if (!now || now.accountStatus !== 'active') return [];
    return [{ ...u, username: now.username, name: now.name, avatar: now.avatar, isVerified: Boolean(now.isVerified), isPrivate: Boolean(now.isPrivate) }];
  });
}
