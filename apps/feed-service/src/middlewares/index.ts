import { createErrorHandler, requireAuth } from '@infliq/shared';
import { logger } from '../config';

export const authenticate = requireAuth();
export const errorHandler = createErrorHandler(logger);
