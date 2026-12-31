import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createLogger, createRedisClient } from '@infliq/shared';

const LOCALHOST_ORIGIN_PATTERNS: RegExp[] = [
  /^https?:\/\/localhost(?::\d+)?$/i,
  /^https?:\/\/127\.0\.0\.1(?::\d+)?$/i,
  /^https?:\/\/\[::1\](?::\d+)?$/i,
  /^https?:\/\/0\.0\.0\.0(?::\d+)?$/i,
];

const DEFAULT_PROD_ORIGIN_PATTERNS: RegExp[] = [
  /^https:\/\/(?:www\.|admin\.)?infliq\.in$/i,
  /^https:\/\/infliq-live(?:-[a-z0-9-]+)?\.vercel\.app$/i,
  /^https:\/\/infliq-admin(?:-[a-z0-9-]+)?\.vercel\.app$/i,
  /^https:\/\/16\.112\.220\.169\.sslip\.io$/i,
  ...LOCALHOST_ORIGIN_PATTERNS,
];

export const logger = createLogger('api-gateway');
export const PORT = Number(process.env.PORT || 3000);
export const ALLOWED_ORIGINS: (string | RegExp)[] | boolean = process.env.ALLOWED_ORIGINS?.trim()
  ? [
      ...process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
      ...LOCALHOST_ORIGIN_PATTERNS,
    ]
  : process.env.NODE_ENV === 'production'
    ? DEFAULT_PROD_ORIGIN_PATTERNS
    : true;

export const RATE_LIMIT_PER_MIN = Number(process.env.RATE_LIMIT_PER_MIN || 300);
export const AUTH_RATE_LIMIT_MAX = Number(process.env.AUTH_RATE_LIMIT_MAX || 15);
export const WRITE_RATE_LIMIT_MAX = Number(process.env.WRITE_RATE_LIMIT_MAX || 45);

// Longest the gateway waits for a service to start answering
export const PROXY_TIMEOUT_MS = Number(process.env.PROXY_TIMEOUT_MS || 15_000);
// Email, Firebase, payment provider and admin report calls
export const PROXY_SLOW_TIMEOUT_MS = Number(process.env.PROXY_SLOW_TIMEOUT_MS || 30_000);
// Completing multi-gigabyte S3 uploads
export const PROXY_UPLOAD_TIMEOUT_MS = Number(process.env.PROXY_UPLOAD_TIMEOUT_MS || 60_000);

export const redis = createRedisClient();

export const serviceTargets = {
  auth: process.env.AUTH_SERVICE_URL || 'http://localhost:3001',
  social: process.env.SOCIAL_SERVICE_URL || 'http://localhost:3002',
  posts: process.env.POSTS_SERVICE_URL || 'http://localhost:3003',
  feed: process.env.FEED_SERVICE_URL || 'http://localhost:3004',
  engagement: process.env.ENGAGEMENT_SERVICE_URL || 'http://localhost:3005',
  admin: process.env.ADMIN_SERVICE_URL || 'http://localhost:3006',
  payments: process.env.PAYMENT_SERVICE_URL || 'http://localhost:3007',
  notifications: process.env.NOTIFICATIONS_SERVICE_URL || 'http://localhost:3008',
};
