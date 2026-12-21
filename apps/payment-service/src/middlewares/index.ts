import express from 'express';
import { createErrorHandler, requireAuth } from '@infliq/shared';
import { logger } from '../config';

export const authenticate = requireAuth();
export const errorHandler = createErrorHandler(logger);

export const rawBodyJsonParser = express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
});
