import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createLogger, createRedisClient, getInternalServiceToken } from '@infliq/shared';

export const logger = createLogger('feed-service');
export const PORT = Number(process.env.PORT || 3004);
export const SOCIAL_SERVICE_URL = (process.env.SOCIAL_SERVICE_URL || 'http://localhost:3002').replace(/\/$/, '');
export const POSTS_SERVICE_URL = (process.env.POSTS_SERVICE_URL || 'http://localhost:3003').replace(/\/$/, '');
export const ENGAGEMENT_SERVICE_URL = (process.env.ENGAGEMENT_SERVICE_URL || 'http://localhost:3005').replace(/\/$/, '');
export const INTERNAL_TOKEN = getInternalServiceToken();

export const CELEBRITY_FOLLOWER_THRESHOLD = Number(process.env.CELEBRITY_FOLLOWER_THRESHOLD || 10000);
export const FANOUT_CHUNK_SIZE = Number(process.env.FANOUT_CHUNK_SIZE || 500);

export const redis = createRedisClient();
