import { after, before, beforeEach, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// Real controller with the database and post-media-service replaced
const POST = '00000000-0000-4000-8000-000000000001';
const HIDDEN = '00000000-0000-4000-8000-000000000002';
const COMMENT = '00000000-0000-4000-8000-000000000003';
const VIEWER = '00000000-0000-4000-8000-00000000000a';

let postsService: http.Server;
let postsUp = true;
let touched: string[] = [];
let c: typeof import('../controllers/interactionController').interactionController;

before(async () => {
  postsService = http.createServer(async (req, res) => {
    if (!postsUp) return void res.writeHead(500).end();
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (req.url === '/internal/posts/accessible-ids') return void res.end(JSON.stringify({ ids: body.postIds.filter((id: string) => id !== HIDDEN) }));
    if (body.postId === HIDDEN) return void res.writeHead(403).end(JSON.stringify({ code: 'PRIVATE_ACCOUNT', error: 'no' }));
    res.end(JSON.stringify({ post: { id: body.postId, author_id: VIEWER, type: 'post' } }));
  });
  await new Promise<void>((resolve) => postsService.listen(0, '127.0.0.1', resolve));
  process.env.POSTS_SERVICE_URL = `http://127.0.0.1:${(postsService.address() as AddressInfo).port}`;
  process.env.KAFKA_ENABLED = 'false';
  process.env.REDIS_URL = 'redis://127.0.0.1:1';
  const { InteractionModel } = await import('../models/interaction');
  const model = InteractionModel as unknown as Record<string, unknown>;
  for (const name of Object.keys(model)) {
    model[name] = async (arg: unknown) => {
      if (name === 'findCommentById') return { id: arg, post_id: HIDDEN, author_id: VIEWER };
      if (name === 'getBatchMetrics') return Object.fromEntries((arg as string[]).map((id) => [id, { likesCount: 1 }]));
      touched.push(name);
      return name === 'like' ? { likesCount: 1, isNewLike: false } : [];
    };
  }
  c = (await import('../controllers/interactionController')).interactionController;
});
beforeEach(() => {
  touched = [];
  postsUp = true;
});
after(() => void postsService.close());

async function call(name: keyof typeof c, params: Record<string, string>, body: unknown = {}, viewer: string | undefined = VIEWER) {
  let out: Record<string, any> = {};
  let error: { statusCode?: number; code?: string } | undefined;
  const res = { json: (b: Record<string, any>) => (out = b), status: () => res };
  const req = { params, query: {}, body, user: viewer ? { sub: viewer } : undefined };
  await c[name](req as never, res as never, ((e: typeof error) => (error = e)) as never);
  return { out, error };
}

const gated: Array<[keyof typeof c, unknown?]> = [
  ['listLikers'], ['listComments'], ['listStoryComments'], ['likePost'], ['reactPost', { reaction: 'fire' }], ['savePost'],
  ['repostPost'], ['sharePost'], ['addComment', { body: 'hi' }], ['addStoryComment', { body: 'hi' }], ['likeComment'],
];
for (const [name, body] of gated) {
  it(`${name} answers 403 and touches nothing on a post the viewer may not see`, async () => {
    const { error } = await call(name, { postId: HIDDEN, storyId: HIDDEN, commentId: COMMENT }, body);
    assert.equal(error?.code, 'PRIVATE_ACCOUNT');
    assert.equal(error?.statusCode, 403);
    assert.deepEqual(touched, []);
  });
}

it('still works on posts the viewer may see, signed in or out', async () => {
  assert.equal((await call('likePost', { postId: POST })).out.liked, true);
  assert.deepEqual((await call('listLikers', { postId: POST }, {}, '')).out.users, []);
});

it('leaves hidden posts out of the counts', async () => {
  const { out } = await call('batchMetrics', {}, { postIds: [POST, HIDDEN] });
  assert.deepEqual(Object.keys(out.metrics), [POST]);
});

it('answers 503, never content, when access cannot be checked', async () => {
  postsUp = false;
  for (const name of ['listLikers', 'listComments'] as const) {
    assert.equal((await call(name, { postId: POST })).error?.statusCode, 503);
  }
  assert.deepEqual(touched, []);
});
