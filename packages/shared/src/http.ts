import express, { type Request, type Response, type NextFunction, type Router } from 'express';
import { ZodError } from 'zod';
import { HttpError } from './types';
import type { Logger } from './logger';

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
        success: false,
        code: err.code,
        error: err.message,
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
