import { getUserSummaries } from '@infliq/shared';
import { logger, redis, serviceTargets } from '../config';
import { keepActiveUsers, loadCommunities, loadPostsToIndex, loadVisiblePosts } from './searchVisibility';

const TYPESENSE_URL = (process.env.TYPESENSE_URL || '').replace(/\/$/, '');
const TYPESENSE_API_KEY = process.env.TYPESENSE_API_KEY || 'infliq-typesense-prod-key-2026';

export function isTypesenseEnabled(): boolean {
  return Boolean(TYPESENSE_URL);
}

async function tsFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${TYPESENSE_URL}${path}`, {
    ...init,
    headers: {
      'X-TYPESENSE-API-KEY': TYPESENSE_API_KEY,
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(4000),
  });
}

const SCHEMAS = [
  {
    name: 'users',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'username', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'bio', type: 'string', optional: true },
      { name: 'avatar', type: 'string', optional: true, index: false },
      { name: 'isVerified', type: 'bool' },
      { name: 'isPrivate', type: 'bool', optional: true },
      { name: 'accountType', type: 'string', optional: true },
      { name: 'verifiedRank', type: 'int32' },
    ],
    default_sorting_field: 'verifiedRank',
  },
  {
    name: 'posts',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'type', type: 'string', facet: true },
      { name: 'title', type: 'string', optional: true },
      { name: 'caption', type: 'string', optional: true },
      { name: 'hashtags', type: 'string[]', optional: true, facet: true },
      { name: 'location', type: 'string', optional: true },
      { name: 'category', type: 'string', optional: true, facet: true },
      { name: 'authorUsername', type: 'string', optional: true },
      { name: 'authorName', type: 'string', optional: true },
      { name: 'createdAtMs', type: 'int64' },
      { name: 'rawJson', type: 'string', index: false },
    ],
    default_sorting_field: 'createdAtMs',
  },
  {
    name: 'communities',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'category', type: 'string', optional: true, facet: true },
      { name: 'membersCount', type: 'int32' },
      { name: 'rawJson', type: 'string', index: false },
    ],
    default_sorting_field: 'membersCount',
  },
];

async function ensureCollections(): Promise<boolean> {
  if (!TYPESENSE_URL) return false;
  try {
    const health = await tsFetch('/health');
    if (!health.ok) return false;

    for (const schema of SCHEMAS) {
      const res = await tsFetch('/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(schema),
      });
      if (!res.ok && res.status !== 409) {
        logger.warn('Typesense collection create warning', { collection: schema.name, status: res.status });
      }
    }
    return true;
  } catch (err) {
    logger.warn('Typesense not ready yet', { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

async function importJsonl(collection: string, docs: Array<Record<string, unknown>>): Promise<void> {
  if (docs.length === 0) return;
  const body = docs.map((d) => JSON.stringify(d)).join('\n');
  const res = await tsFetch(`/collections/${collection}/documents/import?action=upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body,
  });
  if (!res.ok) {
    logger.warn('Typesense bulk upsert failed', { collection, status: res.status });
  }
}

// Ids travel in the URL, which Typesense limits to 4000 characters
const PURGE_BATCH = 50;

async function listIndexedIds(collection: string): Promise<string[]> {
  const res = await tsFetch(`/collections/${collection}/documents/export?include_fields=id`);
  if (!res.ok) throw new Error(`Typesense export of ${collection} failed with ${res.status}`);
  return (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((line) => String((JSON.parse(line) as { id: string }).id));
}

/** Removes index entries whose database record is gone. Only ids the owning service reports as gone are deleted. */
async function purgeDeleted(collection: string, findGone: (ids: string[]) => Promise<string[]>): Promise<number> {
  const ids = await listIndexedIds(collection);
  let removed = 0;
  for (let i = 0; i < ids.length; i += PURGE_BATCH) {
    const gone = await findGone(ids.slice(i, i + PURGE_BATCH));
    if (gone.length === 0) continue;
    const res = await tsFetch(
      `/collections/${collection}/documents?filter_by=${encodeURIComponent(`id:[${gone.join(',')}]`)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) throw new Error(`Typesense delete from ${collection} failed with ${res.status}`);
    removed += gone.length;
  }
  return removed;
}

export async function purgeTypesenseIndex(): Promise<void> {
  if (!TYPESENSE_URL) return;
  try {
    const posts = await purgeDeleted('posts', async (ids) => (await loadVisiblePosts(serviceTargets.posts, ids)).goneIds);
    const communities = await purgeDeleted('communities', async (ids) => {
      const found = new Set((await loadCommunities(serviceTargets.social, ids)).map((c) => String(c.id)));
      return ids.filter((id) => !found.has(id));
    });
    if (posts + communities > 0) logger.info('Typesense stale entries removed', { posts, communities });
  } catch (err) {
    logger.warn('Typesense cleanup error', { error: err instanceof Error ? err.message : String(err) });
  }
}

export async function syncTypesenseIndex(): Promise<{ users: number; posts: number; communities: number } | null> {
  if (!TYPESENSE_URL) return null;
  const ready = await ensureCollections();
  if (!ready) return null;

  try {
    const [usersData, postsData, commData] = await Promise.all([
      fetch(`${serviceTargets.auth}/api/users?limit=100&excludeSelf=false`, { signal: AbortSignal.timeout(4000) })
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .catch(() => ({ users: [] })),
      loadPostsToIndex(serviceTargets.posts, (ids) => getUserSummaries(redis, ids, { authServiceUrl: serviceTargets.auth })).catch((err) => {
        logger.warn('Typesense post sync skipped', { error: err instanceof Error ? err.message : String(err) });
        return [];
      }),
      fetch(`${serviceTargets.social}/api/social/communities?limit=100`, { signal: AbortSignal.timeout(4000) })
        .then((r) => (r.ok ? r.json() : { communities: [] }))
        .catch(() => ({ communities: [] })),
    ]);

    const userDocs = ((usersData as { users?: Array<Record<string, unknown>> }).users || []).map((u) => ({
      id: String(u.id),
      username: String(u.username || ''),
      name: String(u.name || ''),
      bio: String(u.bio || ''),
      avatar: u.avatar ? String(u.avatar) : '',
      isVerified: Boolean(u.isVerified),
      isPrivate: Boolean(u.isPrivate),
      accountType: String(u.accountType || 'personal'),
      verifiedRank: u.isVerified ? 10 : 1,
    }));

    const postDocs = postsData.map((p) => {
      const author = (p.author as Record<string, unknown> | null) || null;
      const hashtags = Array.isArray(p.hashtags) ? (p.hashtags as unknown[]).map(String) : [];
      return {
        id: String(p.id),
        type: String(p.type || 'post'),
        title: String(p.title || ''),
        caption: String(p.caption || ''),
        hashtags,
        location: String(p.location || ''),
        category: String(p.category || ''),
        authorUsername: author?.username ? String(author.username) : '',
        authorName: author?.name ? String(author.name) : '',
        createdAtMs: new Date(String(p.created_at || Date.now())).getTime() || Date.now(),
        rawJson: JSON.stringify(p),
      };
    });

    const commDocs = ((commData as { communities?: Array<Record<string, unknown>> }).communities || []).map((c) => ({
      id: String(c.id),
      name: String(c.name || ''),
      description: String(c.description || ''),
      category: String(c.category || ''),
      membersCount: Number(c.members_count || 0),
      rawJson: JSON.stringify(c),
    }));

    await Promise.all([
      importJsonl('users', userDocs),
      importJsonl('posts', postDocs),
      importJsonl('communities', commDocs),
    ]);

    logger.info('Typesense index synced', {
      users: userDocs.length,
      posts: postDocs.length,
      communities: commDocs.length,
    });
    return { users: userDocs.length, posts: postDocs.length, communities: commDocs.length };
  } catch (err) {
    logger.warn('Typesense sync error', { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

export function startTypesenseSyncLoop(): void {
  if (!TYPESENSE_URL) return;
  const run = async () => {
    await syncTypesenseIndex();
    await purgeTypesenseIndex();
    setTimeout(() => void run(), 60_000);
  };
  setTimeout(() => void run(), 5_000);
}

async function queryCollection(collection: string, params: Record<string, string>): Promise<Array<Record<string, unknown>> | null> {
  const qs = new URLSearchParams(params).toString();
  const res = await tsFetch(`/collections/${collection}/documents/search?${qs}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { hits?: Array<{ document: Record<string, unknown> }> };
  return (data.hits || []).map((h) => h.document);
}

export async function searchWithTypesense(
  q: string,
  type: string,
  limit: number,
  viewerId?: string
): Promise<{ users: unknown[]; posts: unknown[]; communities: unknown[] } | null> {
  if (!TYPESENSE_URL) return null;
  // Ask for spares, since some hits may be removed by the live check
  const perPage = String(Math.min(limit * 2, 100));
  try {
    const [uHits, pHits, cHits] = await Promise.all([
      type === 'all' || type === 'users'
        ? queryCollection('users', {
            q,
            query_by: 'username,name,bio',
            query_by_weights: '5,3,1',
            prefix: 'true,true,false',
            num_typos: '2',
            per_page: perPage,
          })
        : Promise.resolve([]),
      type === 'all' || type === 'posts'
        ? queryCollection('posts', {
            q,
            query_by: 'hashtags,title,caption,location,authorUsername,authorName',
            query_by_weights: '5,4,3,2,2,1',
            prefix: 'true,true,true,true,true,true',
            num_typos: '2',
            per_page: perPage,
          })
        : Promise.resolve([]),
      type === 'all' || type === 'communities'
        ? queryCollection('communities', {
            q,
            query_by: 'name,category,description',
            query_by_weights: '5,3,1',
            prefix: 'true,true,false',
            num_typos: '2',
            per_page: perPage,
          })
        : Promise.resolve([]),
    ]);

    if (uHits === null && pHits === null && cHits === null) return null;

    const users = (uHits || []).map((d) => ({
      id: d.id,
      username: d.username,
      name: d.name,
      bio: d.bio || '',
      avatar: d.avatar || null,
      isVerified: Boolean(d.isVerified),
      isPrivate: Boolean(d.isPrivate),
      accountType: d.accountType || 'personal',
    }));

    const idsOf = (hits: Array<Record<string, unknown>> | null) => (hits || []).map((d) => String(d.id));
    const [liveUsers, livePosts, liveCommunities] = await Promise.all([
      keepActiveUsers(serviceTargets.auth, users),
      loadVisiblePosts(serviceTargets.posts, idsOf(pHits), viewerId),
      loadCommunities(serviceTargets.social, idsOf(cHits), viewerId),
    ]);

    return {
      users: liveUsers.slice(0, limit),
      posts: livePosts.posts.slice(0, limit),
      communities: liveCommunities.slice(0, limit),
    };
  } catch (err) {
    // The caller falls back to searching the database directly
    logger.warn('Typesense search failed', { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}
