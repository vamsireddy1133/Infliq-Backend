import express, { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { verifyAccessToken } from '@infliq/shared';
import { logger, PROXY_SLOW_TIMEOUT_MS, PROXY_TIMEOUT_MS, PROXY_UPLOAD_TIMEOUT_MS, redis, serviceTargets } from '../config';
import { authRateLimiter, writeRateLimiter } from '../middlewares';
import { openApiSpec } from '../openapi';
import { CircuitBreaker } from '../services/circuitBreaker';
import { createResilientProxy } from '../services/resilientProxy';
import { searchWithTypesense } from '../services/typesenseService';
import { INFLIQ_LOGO_SVG, INFLIQ_SWAGGER_CSS, INFLIQ_SWAGGER_JS } from '../swaggerTheme';

const mainRoutes = Router();

mainRoutes.get('/docs/openapi.json', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(openApiSpec);
});
mainRoutes.get('/docs/infliq-logo.svg', (_req, res) => {
  res.type('image/svg+xml').send(INFLIQ_LOGO_SVG);
});
mainRoutes.get('/docs/infliq-search.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/javascript').send(INFLIQ_SWAGGER_JS);
});

const DOCS_STATUS_HASH = 'infliq:docs:api-status';

mainRoutes.get('/docs/api-status', async (_req, res) => {
  try {
    const raw = await redis.hgetall(DOCS_STATUS_HASH);
    const statuses: Record<string, { web: boolean; app: boolean }> = {};
    for (const [k, v] of Object.entries(raw || {})) {
      try {
        statuses[k] = JSON.parse(v) as { web: boolean; app: boolean };
      } catch {
        // ignore malformed entry
      }
    }
    res.json({ success: true, statuses });
  } catch {
    res.json({ success: true, statuses: {} });
  }
});

mainRoutes.post('/docs/api-status', express.json({ limit: '16kb' }), async (req, res) => {
  const key = String(req.body?.key || '').trim();
  const target = req.body?.target === 'web' || req.body?.target === 'app' ? req.body.target : null;
  const done = Boolean(req.body?.done);
  if (!key || !target) {
    res.status(400).json({ success: false, error: 'key and target (web | app) are required' });
    return;
  }
  try {
    const existingRaw = await redis.hget(DOCS_STATUS_HASH, key);
    const current = existingRaw ? (JSON.parse(existingRaw) as { web?: boolean; app?: boolean }) : {};
    const next = { web: Boolean(current.web), app: Boolean(current.app), [target]: done };
    await redis.hset(DOCS_STATUS_HASH, key, JSON.stringify(next));
    res.json({ success: true, key, status: next });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to save API status' });
  }
});
mainRoutes.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: 'INFLIQ API Docs',
    customfavIcon: '/docs/infliq-logo.svg',
    customCss: INFLIQ_SWAGGER_CSS,
    customJs: '/docs/infliq-search.js?v=7',
    swaggerOptions: {
      docExpansion: 'none',
      persistAuthorization: true,
      displayRequestDuration: true,
      defaultModelsExpandDepth: -1,
    },
  })
);

// One breaker per service, shared by all of its route prefixes
const breakers = new Map<string, CircuitBreaker>();

function breakerFor(target: string): CircuitBreaker {
  let breaker = breakers.get(target);
  if (!breaker) {
    breaker = new CircuitBreaker({
      onStateChange: (from, to) => logger.warn('Circuit breaker state changed', { target, from, to }),
    });
    breakers.set(target, breaker);
  }
  return breaker;
}

function mountProxy(prefix: string, target: string, timeoutMs = PROXY_TIMEOUT_MS) {
  mainRoutes.use(
    prefix,
    createResilientProxy({
      prefix,
      target,
      timeoutMs,
      breaker: breakerFor(target),
      logError: (message, meta) => logger.error(message, meta),
    })
  );
}

// Strict per-route Redis rate limits before proxying
mainRoutes.use('/api/auth/login', authRateLimiter);
mainRoutes.use('/api/auth/register', authRateLimiter);
mainRoutes.use('/api/auth/otp', authRateLimiter);
mainRoutes.use('/api/auth/forgot-password', authRateLimiter);
mainRoutes.use('/api/auth/reset-password', authRateLimiter);
mainRoutes.use('/api/auth/change-password', authRateLimiter);
mainRoutes.use('/api/auth/firebase/verify-phone', authRateLimiter);
mainRoutes.use('/api/admin/login', authRateLimiter);
mainRoutes.use('/api/admin/bootstrap', authRateLimiter);

mainRoutes.use('/api/social/follow', writeRateLimiter);
// Exclude read-only batch metrics endpoint from writeRateLimiter
mainRoutes.use('/api/engagement', (req, res, next) => {
  if (req.path === '/posts/metrics') return next();
  return writeRateLimiter(req, res, next);
});
mainRoutes.use('/api/posts', (req, res, next) => {
  if (req.method === 'GET') return next();
  return writeRateLimiter(req, res, next);
});

function viewerIdOf(authorization?: string): string | undefined {
  if (!authorization?.startsWith('Bearer ')) return undefined;
  try {
    return verifyAccessToken(authorization.slice(7).trim()).sub;
  } catch {
    return undefined;
  }
}

// Unified Global Search API (Typesense typo-tolerant engine with Postgres fallback)
mainRoutes.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'all').toLowerCase();
  const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 20, 1), 50);

  if (!q) {
    res.json({ success: true, engine: 'typesense', query: '', users: [], posts: [], communities: [] });
    return;
  }

  // 1. Primary: Typesense (sub-10ms fuzzy typo-tolerant + weighted prefix search)
  // Results are re-checked live, so deleted or private content never comes from the index
  const tsResult = await searchWithTypesense(q, type, limit, viewerIdOf(req.headers.authorization));
  if (tsResult) {
    res.json({
      success: true,
      engine: 'typesense',
      query: q,
      ...tsResult,
    });
    return;
  }

  // 2. Automatic fallback: live Postgres fan-out if Typesense is restarting
  const headers: Record<string, string> = {};
  if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  const qs = `q=${encodeURIComponent(q)}&limit=${limit}`;

  const [usersRes, postsRes, communitiesRes] = await Promise.all([
    type === 'all' || type === 'users'
      ? fetch(`${serviceTargets.auth}/api/users/search?${qs}`, { headers, signal: AbortSignal.timeout(4000) })
          .then((r) => (r.ok ? r.json() : { users: [] }))
          .catch(() => ({ users: [] }))
      : Promise.resolve({ users: [] }),
    type === 'all' || type === 'posts'
      ? fetch(`${serviceTargets.posts}/api/posts/search?${qs}`, { headers, signal: AbortSignal.timeout(4000) })
          .then((r) => (r.ok ? r.json() : { posts: [] }))
          .catch(() => ({ posts: [] }))
      : Promise.resolve({ posts: [] }),
    type === 'all' || type === 'communities'
      ? fetch(`${serviceTargets.social}/api/social/communities?${qs}`, { headers, signal: AbortSignal.timeout(4000) })
          .then((r) => (r.ok ? r.json() : { communities: [] }))
          .catch(() => ({ communities: [] }))
      : Promise.resolve({ communities: [] }),
  ]);

  res.json({
    success: true,
    engine: 'postgres_fallback',
    query: q,
    users: (usersRes as { users?: unknown[] }).users || [],
    posts: (postsRes as { posts?: unknown[] }).posts || [],
    communities: (communitiesRes as { communities?: unknown[] }).communities || [],
  });
});

// Profile convenience routes forwarded to post-media-service (#6 Tagged Posts & #8 Story Highlights)
mainRoutes.get('/api/users/:id/tagged-posts', async (req, res) => {
  try {
    const qs = new URLSearchParams({
      taggedUserId: req.params.id,
      limit: String(req.query.limit || 20),
      offset: String(req.query.offset || 0),
    });
    const headers: Record<string, string> = {};
    if (req.headers.authorization) headers.Authorization = req.headers.authorization;
    const upstream = await fetch(`${serviceTargets.posts}/api/posts?${qs.toString()}`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    const body = await upstream.json();
    res.status(upstream.status).json(body);
  } catch {
    res.status(502).json({ success: false, code: 'BAD_GATEWAY', error: 'Upstream service unavailable' });
  }
});

mainRoutes.get('/api/users/:id/highlights', async (req, res) => {
  try {
    const headers: Record<string, string> = {};
    if (req.headers.authorization) headers.Authorization = req.headers.authorization;
    const upstream = await fetch(`${serviceTargets.posts}/api/posts/highlights/user/${req.params.id}`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    const body = await upstream.json();
    res.status(upstream.status).json(body);
  } catch {
    res.status(502).json({ success: false, code: 'BAD_GATEWAY', error: 'Upstream service unavailable' });
  }
});

// Phase 1 active routes
mountProxy('/api/auth', serviceTargets.auth, PROXY_SLOW_TIMEOUT_MS);
mountProxy('/api/users', serviceTargets.auth);
mountProxy('/api/support', serviceTargets.auth, PROXY_SLOW_TIMEOUT_MS);
mountProxy('/api/social', serviceTargets.social);
mountProxy('/api/posts', serviceTargets.posts);
mountProxy('/api/media', serviceTargets.posts, PROXY_UPLOAD_TIMEOUT_MS);
mountProxy('/api/vision', serviceTargets.posts, PROXY_UPLOAD_TIMEOUT_MS);
mountProxy('/api/events', serviceTargets.posts);
mountProxy('/api/hashtags', serviceTargets.posts);
mountProxy('/api/analytics', serviceTargets.posts);
mountProxy('/api/debates', serviceTargets.posts);
mountProxy('/api/feed', serviceTargets.feed);
mountProxy('/api/engagement', serviceTargets.engagement);
mountProxy('/api/admin', serviceTargets.admin, PROXY_SLOW_TIMEOUT_MS);
mountProxy('/api/content', serviceTargets.admin);
mountProxy('/legal', serviceTargets.admin);
mountProxy('/delete-account', serviceTargets.admin);
mountProxy('/api/payments', serviceTargets.payments, PROXY_SLOW_TIMEOUT_MS);
mountProxy('/api/notifications', serviceTargets.notifications);

// Phase 2 & 3 route placeholders
for (const [prefix, phase] of [
  ['/api/chat', 'Phase 2 (chat-notification-service)'],
  ['/api/calls', 'Phase 3 (video-calling-service)'],
  ['/api/live', 'Phase 3 (live-streaming-service)'],
] as const) {
  mainRoutes.use(prefix, (_req, res) => {
    res.status(501).json({
      success: false,
      code: 'NOT_IMPLEMENTED',
      error: `${prefix} is scheduled for ${phase}`,
    });
  });
}

export default mainRoutes;
