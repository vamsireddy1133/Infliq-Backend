import { createErrorHandler, requireAuth, requireInternalToken } from '@infliq/shared';
import { logger } from '../config';

export const authenticate = requireAuth();
export const internalOnly = requireInternalToken;
export const errorHandler = createErrorHandler(logger);
