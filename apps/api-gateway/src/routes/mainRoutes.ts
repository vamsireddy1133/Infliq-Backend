import { Router } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import swaggerUi from 'swagger-ui-express';
import { logger, serviceTargets } from '../config';
import { authRateLimiter, writeRateLimiter } from '../middlewares';
import { openApiSpec } from '../openapi';
import { INFLIQ_LOGO_SVG, INFLIQ_SWAGGER_CSS, INFLIQ_SWAGGER_JS } from '../swaggerTheme';

const mainRoutes = Router();

mainRoutes.get('/docs/openapi.json', (_req, res) => res.json(openApiSpec));
mainRoutes.get('/docs/infliq-logo.svg', (_req, res) => {
  res.type('image/svg+xml').send(INFLIQ_LOGO_SVG);
});
mainRoutes.get('/docs/infliq-search.js', (_req, res) => {
  res.type('application/javascript').send(INFLIQ_SWAGGER_JS);
});
mainRoutes.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: 'INFLIQ API Docs',
    customfavIcon: '/docs/infliq-logo.svg',
    customCss: INFLIQ_SWAGGER_CSS,
    customJs: '/docs/infliq-search.js',
    swaggerOptions: {
      docExpansion: 'none',
      persistAuthorization: true,
      displayRequestDuration: true,
      defaultModelsExpandDepth: -1,
    },
  })
);

function mountProxy(prefix: string, target: string) {
  mainRoutes.use(
    prefix,
    createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: (p) => `${prefix}${p}`,
      on: {
        error: (err, _req, res) => {
          logger.error('Upstream proxy error', { prefix, target, error: err.message });
          if ('status' in res && typeof res.status === 'function') {
            res.status(502).json({ success: false, code: 'BAD_GATEWAY', error: 'Upstream service unavailable' });
          }
        },
      },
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

// Unified Global Search API (users, posts, communities)
mainRoutes.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'all').toLowerCase();
  const limit = Math.min(Number(req.query.limit || 20), 50);

  if (!q) {
    res.json({ success: true, query: '', users: [], posts: [], communities: [] });
    return;
  }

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
    query: q,
    users: (usersRes as { users?: unknown[] }).users || [],
    posts: (postsRes as { posts?: unknown[] }).posts || [],
    communities: (communitiesRes as { communities?: unknown[] }).communities || [],
  });
});

// Phase 1 active routes
mountProxy('/api/auth', serviceTargets.auth);
mountProxy('/api/users', serviceTargets.auth);
mountProxy('/api/social', serviceTargets.social);
mountProxy('/api/posts', serviceTargets.posts);
mountProxy('/api/media', serviceTargets.posts);
mountProxy('/api/feed', serviceTargets.feed);
mountProxy('/api/engagement', serviceTargets.engagement);
mountProxy('/api/admin', serviceTargets.admin);
mountProxy('/api/payments', serviceTargets.payments);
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
