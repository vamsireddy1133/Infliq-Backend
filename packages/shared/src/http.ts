import express, { type Express, type Request, type Response, type NextFunction, type Router } from 'express';
import { ZodError } from 'zod';
import { HttpError } from './types';
import type { Logger } from './logger';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function assertUuid(value: string, fieldName = 'id'): string {
  if (!value || !UUID_REGEX.test(value)) {
    throw new HttpError(400, `Invalid ${fieldName} format`, 'INVALID_ID');
  }
  return value;
}

/**
 * Disables Express default weak ETags and sets Cache-Control: no-store
 * on dynamic JSON API responses to prevent stale 304 Not Modified counts/auth state.
 */
export function disableApiCaching(app: Express): void {
  app.set('etag', false);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });
}

export function createHealthRouter(service: string, checkReady?: () => Promise<boolean>): Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ service, status: 'ok', ts: new Date().toISOString() });
  });

  router.get('/ready', async (_req, res) => {
    try {
      const ready = checkReady ? await checkReady() : true;
      res.status(ready ? 200 : 503).json({ service, ready });
    } catch {
      res.status(503).json({ service, ready: false });
    }
  });

  return router;
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof ZodError) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        error: 'Invalid request payload',
        details: err.flatten(),
      });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.statusCode).json({
        ...err.extra,
        success: false,
        code: err.code,
        error: err.message,
      });
      return;
    }
    const pgErr = err as { code?: string; message?: string };
    if (pgErr?.code === '22P02') {
      res.status(400).json({
        success: false,
        code: 'INVALID_ID',
        error: 'Invalid identifier format',
      });
      return;
    }
    if (pgErr?.code === '23505') {
      res.status(409).json({
        success: false,
        code: 'CONFLICT',
        error: 'Resource already exists',
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    logger.error('Unhandled error', { error: message });
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Internal server error',
    });
  };
}
