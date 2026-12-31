import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { apiVersionMiddleware } from '../middlewares/apiVersion';
import { CircuitBreaker, type CallOutcome } from '../services/circuitBreaker';
import { createResilientProxy } from '../services/resilientProxy';
import { keepActiveUsers, loadPostsToIndex, loadVisiblePosts } from '../services/searchVisibility';

const listen = (handler: http.RequestListener) =>
  new Promise<{ url: string; close: () => void }>((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        close: () => (server.closeAllConnections(), server.close()),
      })
    );
  });

describe('CircuitBreaker', () => {
  const setup = () => {
    const clock = { t: 0 };
    const breaker = new CircuitBreaker({ minCalls: 4, openMs: 1000, windowMs: 5000, halfOpenCalls: 2, now: () => clock.t });
    const send = (...outcomes: CallOutcome[]) => outcomes.forEach((o) => breaker.acquire()!(o));
    return { clock, breaker, send };
  };

  it('opens only after enough calls fail at a high enough rate', () => {
    const { breaker, send } = setup();
    send('failure', 'failure', 'failure');
    assert.equal(breaker.state, 'closed');
    send('failure');
    assert.equal(breaker.state, 'open');
    assert.equal(breaker.acquire(), null);

    const healthy = setup();
    healthy.send('success', 'success', 'success', 'success', 'failure', 'failure', 'ignored');
    assert.equal(healthy.breaker.state, 'closed');
  });

  it('forgets failures older than the window', () => {
    const { clock, breaker, send } = setup();
    send('failure', 'failure', 'failure');
    clock.t = 6000;
    send('failure');
    assert.equal(breaker.state, 'closed');
  });

  it('half-opens with limited probes, closes on success and reopens on failure', () => {
    const { clock, breaker, send } = setup();
    send('failure', 'failure', 'failure', 'failure');
    clock.t = 1000;
    const a = breaker.acquire()!;
    const b = breaker.acquire()!;
    assert.equal(breaker.state, 'half-open');
    assert.equal(breaker.acquire(), null);
    a('ignored');
    const c = breaker.acquire()!;
    b('success');
    c('success');
    assert.equal(breaker.state, 'closed');

    send('failure', 'failure', 'failure', 'failure');
    clock.t = 2000;
    breaker.acquire()!('failure');
    assert.equal(breaker.state, 'open');
  });

  it('ignores late results from before the state changed', () => {
    const { clock, breaker, send } = setup();
    const late = breaker.acquire()!;
    send('failure', 'failure', 'failure', 'failure');
    clock.t = 1000;
    breaker.acquire();
    late('failure');
    assert.equal(breaker.state, 'half-open');
  });
});

describe('gateway proxy', () => {
  let upstream: Awaited<ReturnType<typeof listen>>;
  let gateway: Awaited<ReturnType<typeof listen>>;
  let hits = 0;
  let breaker: CircuitBreaker;

  before(async () => {
    upstream = await listen((req, res) => {
      hits += 1;
      if (req.url!.includes('/hang')) return;
      if (req.url!.includes('/stall')) return void res.writeHead(200, { 'Content-Type': 'text/plain' }).write('part');
      if (req.url!.includes('/stream')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write('data: 1\n\n');
        return void setTimeout(() => res.end('data: 2\n\n'), 600);
      }
      if (req.url!.includes('/bad')) return void res.writeHead(500).end('{}');
      req.pipe(res.writeHead(200, { 'x-path': req.url! }));
    });
    breaker = new CircuitBreaker({ minCalls: 3, openMs: 400, halfOpenCalls: 1 });
    const app = express();
    app.use(apiVersionMiddleware);
    app.use('/api/feed', createResilientProxy({ prefix: '/api/feed', target: upstream.url, timeoutMs: 200, breaker, logError: () => {} }));
    gateway = await listen(app);
  });
  after(() => {
    gateway.close();
    upstream.close();
  });
  const get = (path: string, init?: RequestInit) => fetch(gateway.url + path, init);

  it('serves /api/v1 and /api the same way, keeping the query and body', async () => {
    for (const base of ['/api', '/api/v1']) {
      const res = await get(`${base}/feed/home?limit=2`, { method: 'POST', body: 'hello' });
      assert.equal(res.headers.get('x-path'), '/api/feed/home?limit=2');
      assert.equal(res.headers.get('x-api-version'), '1');
      assert.equal(await res.text(), 'hello');
    }
  });

  it('refuses unknown versions', async () => {
    const res = await get('/api/v2/feed/home');
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as { code: string }).code, 'UNSUPPORTED_API_VERSION');
  });

  it('keeps event streams open past the timeout but cuts stalled bodies', async () => {
    assert.equal(await (await get('/api/feed/stream')).text(), 'data: 1\n\ndata: 2\n\n');
    // Raw client: fetch treats a cut-off "connection: close" response as finished
    const complete = await new Promise<boolean>((resolve, reject) => {
      http
        .get(`${gateway.url}/api/feed/stall`, (res) => {
          res.resume().on('error', () => {});
          res.on('close', () => resolve(res.complete));
        })
        .on('error', reject);
    });
    assert.equal(complete, false);
  });

  it('does not count a plain 500 as an unhealthy service', async () => {
    for (let i = 0; i < 5; i += 1) assert.equal((await get('/api/feed/bad')).status, 500);
    assert.equal(breaker.state, 'closed');
  });

  it('returns 504 on timeout, then 503 without calling the service, then recovers', async () => {
    while (breaker.state === 'closed') {
      const res = await get('/api/feed/hang');
      assert.equal(res.status, 504);
      assert.equal(((await res.json()) as { code: string }).code, 'GATEWAY_TIMEOUT');
    }
    const before = hits;
    const refused = await get('/api/feed/home');
    assert.equal(refused.status, 503);
    assert.ok(Number(refused.headers.get('retry-after')) >= 1);
    assert.equal(hits, before);
    await new Promise((r) => setTimeout(r, 450));
    assert.equal((await get('/api/feed/home')).status, 200);
    assert.equal(breaker.state, 'closed');
  });

  it('returns 502 when the service is down', async () => {
    const app = express();
    app.use('/api/x', createResilientProxy({ prefix: '/api/x', target: 'http://127.0.0.1:1', timeoutMs: 1000, breaker: new CircuitBreaker(), logError: () => {} }));
    const down = await listen(app);
    assert.equal((await fetch(`${down.url}/api/x/a`)).status, 502);
    down.close();
  });
});

describe('search visibility', () => {
  it('drops deleted and suspended accounts and refreshes changed fields', async () => {
    const auth = await listen((_req, res) =>
      res.end(JSON.stringify({ users: [
        { id: 'a', username: 'new', name: 'A', avatar: null, isVerified: true, isPrivate: true, accountStatus: 'active' },
        { id: 'b', username: 'b', name: 'B', avatar: null, isVerified: false, accountStatus: 'suspended' },
      ] }))
    );
    const users = await keepActiveUsers(auth.url, [{ id: 'a', username: 'old', bio: 'x' }, { id: 'b' }, { id: 'gone' }]);
    auth.close();
    assert.deepEqual(users, [{ id: 'a', username: 'new', bio: 'x', name: 'A', avatar: null, isVerified: true, isPrivate: true }]);
  });

  it('indexes posts with their author but never names anonymous authors', async () => {
    const posts = await listen((_req, res) =>
      res.end(JSON.stringify({ posts: [{ id: '1', author_id: 'a' }, { id: '2', author_id: 'a', is_anonymous: true }] }))
    );
    const a = { id: 'a', username: 'ann', name: 'Ann', avatar: null, isVerified: false, accountStatus: 'active' };
    const docs = await loadPostsToIndex(posts.url, async () => new Map([['a', a]]));
    posts.close();
    assert.deepEqual(docs, [
      { id: '1', author_id: 'a', author: a },
      { id: '2', author_id: null, author: null, is_anonymous: true },
    ]);
  });

  it('fails instead of returning unchecked posts', async () => {
    const posts = await listen((_req, res) => res.writeHead(500).end());
    await assert.rejects(loadVisiblePosts(posts.url, ['a']));
    posts.close();
  });
});
