import type { RequestHandler, ErrorRequestHandler } from 'express';
import { createErrorHandler, requireAuth, requireInternalToken } from '@infliq/shared';
import { logger } from '../config';

export const authenticate: RequestHandler = requireAuth() as unknown as RequestHandler;
export const internalOnly: RequestHandler = requireInternalToken as unknown as RequestHandler;
export const errorHandler: ErrorRequestHandler = createErrorHandler(logger) as unknown as ErrorRequestHandler;
