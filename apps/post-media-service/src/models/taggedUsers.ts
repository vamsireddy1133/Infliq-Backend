import type { UserSummary } from '@infliq/shared';

type PostRow = Record<string, unknown>;

function taggedIdsOf(post: PostRow): string[] {
  return Array.isArray(post.tagged_user_ids) ? (post.tagged_user_ids as unknown[]).map(String) : [];
}

/** Resolves each post's tagged_user_ids to { id, username, name, avatar, ... }. Unknown users are left out. */
export async function attachTaggedUsers<T extends PostRow>(
  posts: T[],
  loadSummaries: (ids: string[]) => Promise<Map<string, UserSummary>>
): Promise<Array<T & { taggedUsers: UserSummary[] }>> {
  const ids = Array.from(new Set(posts.flatMap(taggedIdsOf)));
  const summaries = ids.length > 0 ? await loadSummaries(ids) : new Map<string, UserSummary>();
  return posts.map((p) => ({
    ...p,
    taggedUsers: taggedIdsOf(p)
      .map((id) => summaries.get(id))
      .filter((u): u is UserSummary => Boolean(u)),
  }));
}
