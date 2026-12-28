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

mainRoutes.use('/api/social/follow', writeRateLimiter);
mainRoutes.use('/api/engagement', writeRateLimiter);
mainRoutes.use('/api/posts', writeRateLimiter);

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
  ['/api/search', 'Phase 2 (search-service)'],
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
