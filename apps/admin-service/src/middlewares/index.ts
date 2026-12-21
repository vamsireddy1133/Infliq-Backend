import { createErrorHandler, requireAuth } from '@infliq/shared';
import { ADMIN_JWT_SECRET, logger } from '../config';

export const requireAdmin = requireAuth(ADMIN_JWT_SECRET);
export const errorHandler = createErrorHandler(logger);
