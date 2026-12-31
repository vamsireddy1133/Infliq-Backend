import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { UserSummary } from '@infliq/shared';

// Runs the real controllers with the database, Redis and follow service replaced
const ME = '00000000-0000-4000-8000-00000000000a';
const FOLLOWER = '00000000-0000-4000-8000-00000000000b';
const STRANGER = '00000000-0000-4000-8000-00000000000c';
const OPEN = '00000000-0000-4000-8000-00000000000d';
const post = (id: string, author_id: string) => ({ id, author_id, type: 'post', visibility: 'public', media_ids: [], tagged_user_ids: [] });
const PRIVATE_POST = post('00000000-0000-4000-8000-000000000001', ME);
const OPEN_POST = post('00000000-0000-4000-8000-000000000002', OPEN);
const ONLY_ME = { ...post('00000000-0000-4000-8000-000000000003', OPEN), visibility: 'private' };
const ARCHIVED = { ...post('00000000-0000-4000-8000-000000000004', OPEN), is_archived: true };
const EXPIRED = { ...post('00000000-0000-4000-8000-000000000005', OPEN), type: 'story', expires_at: '2020-01-01T00:00:00Z' };
const FOLLOWERS_ONLY = { ...post('00000000-0000-4000-8000-000000000006', OPEN), visibility: 'followers' };
const CLUB = '00000000-0000-4000-8000-0000000000c1';
const ANON_IN_CLUB = { ...post('00000000-0000-4000-8000-000000000007', ME), is_anonymous: true, community_id: CLUB };
const ALL = [PRIVATE_POST, OPEN_POST, ONLY_ME, ARCHIVED, EXPIRED, FOLLOWERS_ONLY];

let social: http.Server;
let followServiceUp = true;
let cleanup: () => void;
let posts: typeof import('../controllers/postController').postController;
let extended: typeof import('../controllers/extendedFeaturesController').extendedFeaturesController;

before(async () => {
  social = http.createServer((req, res) => {
    if (!followServiceUp) return void res.writeHead(500).end();
    if (req.url?.includes(CLUB)) return void res.end(JSON.stringify({ exists: true, isPrivate: true, isMember: false }));
    const ids = req.url === `/internal/social/following-ids/${FOLLOWER}` ? [ME] : [];
    res.end(JSON.stringify({ ids, blocked: false }));
  });
  await new Promise<void>((resolve) => social.listen(0, '127.0.0.1', resolve));
  process.env.SOCIAL_SERVICE_URL = `http://127.0.0.1:${(social.address() as AddressInfo).port}`;
  process.env.KAFKA_ENABLED = 'false';
  process.env.REDIS_URL = 'redis://127.0.0.1:1';

  const { db, mediaQueue, redis } = await import('../config');
  const { PostModel } = await import('../models/post');
  const user = (id: string, isPrivate: boolean): UserSummary => ({ id, username: id, name: '', avatar: null, isVerified: false, isPrivate, accountStatus: 'active' });
  const summaries: Record<string, UserSummary> = { [`user:summary:${ME}`]: user(ME, true), [`user:summary:${OPEN}`]: user(OPEN, false) };
  Object.assign(redis, { mget: async (...keys: string[]) => keys.map((k) => (summaries[k] ? JSON.stringify(summaries[k]) : null)) });
  Object.assign(PostModel, {
    listFiltered: async () => [PRIVATE_POST, OPEN_POST],
    findAccessRows: async (ids: string[]) => ALL.filter((p) => ids.includes(p.id)),
    findPublishedById: async (id: string) => [PRIVATE_POST, OPEN_POST, ANON_IN_CLUB].find((p) => p.id === id),
  });
  posts = (await import('../controllers/postController')).postController;
  extended = (await import('../controllers/extendedFeaturesController')).extendedFeaturesController;
  cleanup = () => {
    redis.disconnect();
    mediaQueue.on('error', () => {});
    void mediaQueue.disconnect().catch(() => {});
    void db.destroy();
  };
});

after(() => {
  cleanup();
  social.closeAllConnections();
  social.close();
});

type Handler = (req: never, res: never, next: never) => Promise<unknown>;
async function call(handler: Handler, viewer?: string, params: Record<string, string> = {}, query: Record<string, string> = {}, reqBody: unknown = {}) {
  let body: Record<string, any> = {};
  let error: { status?: number; statusCode?: number; code?: string; extra?: unknown } | undefined;
  const req = { params, query, body: reqBody, user: viewer ? { sub: viewer } : undefined };
  await handler(req as never, { json: (b: Record<string, any>) => (body = b) } as never, ((e: typeof error) => (error = e)) as never);
  return { body, error };
}

const lists: Array<[string, () => Handler, string]> = [
  ['posts', () => posts.list, 'posts'],
  ['shorts', () => posts.listShorts, 'shorts'],
  ['vision', () => posts.listVision, 'videos'],
  ['ghost notes', () => posts.listGhostNotes, 'ghostNotes'],
];
for (const [name, handler, key] of lists) {
  it(`${name}: only the author and followers see private-account posts`, async () => {
    const seen = async (viewer?: string) => (await call(handler(), viewer)).body[key].map((p: { id: string }) => p.id);
    assert.deepEqual(await seen(), [OPEN_POST.id]);
    assert.deepEqual(await seen(STRANGER), [OPEN_POST.id]);
    assert.deepEqual(await seen(FOLLOWER), [PRIVATE_POST.id, OPEN_POST.id]);
    assert.deepEqual(await seen(ME), [PRIVATE_POST.id, OPEN_POST.id]);
  });
}

it('hasMore counts hidden posts, so paging does not stop early', async () => {
  const { body } = await call(posts.list, undefined, {}, { limit: '2' });
  assert.equal(body.posts.length, 1);
  assert.equal(body.hasMore, true);
});

it('direct link: 403 for strangers, open to the author and followers', async () => {
  const open = (viewer?: string, id = PRIVATE_POST.id) => call(posts.getById, viewer, { id });
  for (const viewer of [undefined, STRANGER]) {
    const { body, error } = await open(viewer);
    assert.equal(error?.code, 'PRIVATE_ACCOUNT');
    assert.equal(error?.status ?? error?.statusCode, 403);
    assert.deepEqual(body, {});
  }
  assert.equal((await open(FOLLOWER)).body.post.id, PRIVATE_POST.id);
  assert.equal((await open(ME)).body.post.id, PRIVATE_POST.id);
  assert.equal((await open(undefined, OPEN_POST.id)).body.post.id, OPEN_POST.id);
});

it('names the author of a private account, but never an anonymous author', async () => {
  const priv = (await call(posts.getById, STRANGER, { id: PRIVATE_POST.id })).error;
  assert.deepEqual(priv?.extra, { author: { id: ME, username: ME, name: '', avatar: null } });
  const anon = (await call(posts.getById, STRANGER, { id: ANON_IN_CLUB.id })).error;
  assert.equal(anon?.code, 'PRIVATE_COMMUNITY');
  assert.deepEqual(anon?.extra, {});
});

it('highlights of a private account are empty for strangers', async () => {
  assert.deepEqual((await call(extended.listUserHighlights, STRANGER, { userId: ME })).body.highlights, []);
});

it('hides private posts when follows cannot be checked', async () => {
  followServiceUp = false;
  const { body } = await call(posts.list, FOLLOWER);
  followServiceUp = true;
  assert.deepEqual(body.posts.map((p: { id: string }) => p.id), [OPEN_POST.id]);
});

it('access check for comments and likes follows the same rules', async () => {
  const check = async (id: string, viewerId?: string) => {
    const { body, error } = await call(posts.accessInternal, undefined, {}, {}, { postId: id, viewerId });
    return error?.code ?? body.post.id;
  };
  assert.equal(await check(PRIVATE_POST.id), 'PRIVATE_ACCOUNT');
  assert.equal(await check(PRIVATE_POST.id, STRANGER), 'PRIVATE_ACCOUNT');
  assert.equal(await check(PRIVATE_POST.id, FOLLOWER), PRIVATE_POST.id);
  assert.equal(await check(PRIVATE_POST.id, ME), PRIVATE_POST.id);
  assert.equal(await check(OPEN_POST.id), OPEN_POST.id);
  assert.equal(await check(ONLY_ME.id, STRANGER), 'FORBIDDEN');
  assert.equal(await check(FOLLOWERS_ONLY.id, STRANGER), 'FORBIDDEN');
  assert.equal(await check(ARCHIVED.id, STRANGER), 'NOT_FOUND');
  assert.equal(await check(ARCHIVED.id, OPEN), ARCHIVED.id);
  assert.equal(await check(EXPIRED.id, STRANGER), EXPIRED.id); // highlights show expired stories
  assert.equal(await check('00000000-0000-4000-8000-0000000000ff'), 'NOT_FOUND');
});

it('counts are limited to posts the viewer may see', async () => {
  const ids = async (viewerId?: string) =>
    (await call(posts.accessibleIdsInternal, undefined, {}, {}, { postIds: ALL.map((p) => p.id), viewerId })).body.ids;
  assert.deepEqual(await ids(), [OPEN_POST.id, EXPIRED.id]);
  assert.deepEqual(await ids(STRANGER), [OPEN_POST.id, EXPIRED.id]);
  assert.deepEqual(await ids(FOLLOWER), [PRIVATE_POST.id, OPEN_POST.id, EXPIRED.id]);
  assert.deepEqual(await ids(OPEN), [OPEN_POST.id, ONLY_ME.id, ARCHIVED.id, EXPIRED.id, FOLLOWERS_ONLY.id]);
});
