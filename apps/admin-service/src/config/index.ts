import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createDb, createLogger, getInternalServiceToken } from '@infliq/shared';

const DEV_ADMIN_PLACEHOLDER = 'dev-admin-jwt-secret-32-chars-min';
function resolveAdminJwtSecret(): string {
  const val = process.env.ADMIN_JWT_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!val || val.length < 32 || val === DEV_ADMIN_PLACEHOLDER) {
      throw new Error('ADMIN_JWT_SECRET must be explicitly set to a strong >=32 char secret in production');
    }
    return val;
  }
  return val || DEV_ADMIN_PLACEHOLDER;
}

export const logger = createLogger('admin-service');
export const PORT = Number(process.env.PORT || 3006);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.ADMIN_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_admin';

export const ADMIN_JWT_SECRET = resolveAdminJwtSecret();
export const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://localhost:3001';
export const SOCIAL_SERVICE_URL = process.env.SOCIAL_SERVICE_URL || 'http://localhost:3002';
export const POSTS_SERVICE_URL = process.env.POSTS_SERVICE_URL || 'http://localhost:3003';
export const ENGAGEMENT_SERVICE_URL = process.env.ENGAGEMENT_SERVICE_URL || 'http://localhost:3005';
export const INTERNAL_TOKEN = getInternalServiceToken();

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
