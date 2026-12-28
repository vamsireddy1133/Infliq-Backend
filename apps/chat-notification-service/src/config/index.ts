import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createDb, createLogger, createRedisClient } from '@infliq/shared';

export const logger = createLogger('chat-notification-service');
export const PORT = Number(process.env.PORT || 3008);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.NOTIFICATIONS_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_notifications';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
export const redis = createRedisClient();
