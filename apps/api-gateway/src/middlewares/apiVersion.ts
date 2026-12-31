import type { RequestHandler } from 'express';

export const CURRENT_API_VERSION = 1;

/**
 * Accepts /api/v1/... as the versioned form of /api/... . Unversioned URLs keep meaning v1, so
 * installed apps are unaffected. Must run before rate limits and routes, which match on /api/... .
 */
export const apiVersionMiddleware: RequestHandler = (req, res, next) => {
  if (!/^\/api(?:[/?]|$)/i.test(req.url)) return next();
  res.setHeader('X-API-Version', String(CURRENT_API_VERSION));
  const match = /^\/api\/v(\d+)(?=[/?]|$)/i.exec(req.url);
  if (!match) return next();
  if (Number(match[1]) !== CURRENT_API_VERSION) {
    res.status(404).json({
      success: false,
      code: 'UNSUPPORTED_API_VERSION',
      error: `API version v${match[1]} does not exist`,
      supportedVersions: [`v${CURRENT_API_VERSION}`],
    });
    return;
  }
  req.url = `/api${req.url.slice(match[0].length)}`;
  next();
};
