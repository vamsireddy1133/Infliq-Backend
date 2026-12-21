import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createDb, createLogger } from '@infliq/shared';

export const logger = createLogger('admin-service');
export const PORT = Number(process.env.PORT || 3006);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.ADMIN_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_admin';

export const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || 'dev-admin-jwt-secret-32-chars-min';
export const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://localhost:3001';
export const POSTS_SERVICE_URL = process.env.POSTS_SERVICE_URL || 'http://localhost:3003';
export const ENGAGEMENT_SERVICE_URL = process.env.ENGAGEMENT_SERVICE_URL || 'http://localhost:3005';
export const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || 'dev-internal-token';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
