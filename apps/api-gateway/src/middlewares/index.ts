import cors from 'cors';
import type { Request, Response } from 'express';
import helmet from 'helmet';
import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { verifyAccessToken } from '@infliq/shared';
import {
  ALLOWED_ORIGINS,
  AUTH_RATE_LIMIT_MAX,
  RATE_LIMIT_PER_MIN,
  redis,
  WRITE_RATE_LIMIT_MAX,
} from '../config';

export const securityMiddleware = helmet();
export const corsMiddleware = cors({ origin: ALLOWED_ORIGINS, credentials: true, exposedHeaders: ['X-API-Version', 'Retry-After'] });

function extractUserOrIpKey(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const decoded = verifyAccessToken(header.slice(7).trim());
      if (decoded.sub) return `user:${decoded.sub}`;
    } catch {
      // Fall back to IP when token is missing or invalid
    }
  }
  return `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
}

function createRedisLimiter(options: {
  prefix: string;
  windowMs: number;
  max: number;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
}): RateLimitRequestHandler {
  const windowSeconds = Math.ceil(options.windowMs / 1000);
  const useRedisStore = process.env.REDIS_RATE_LIMIT === 'true';
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true, // Safe fallback if Redis is briefly unavailable
    keyGenerator: options.keyGenerator,
    skip: options.skip,
    ...(useRedisStore
      ? {
          store: new RedisStore({
            prefix: `rl:${options.prefix}:`,
            sendCommand: async (...args: string[]) => {
              if (redis.status !== 'ready') {
                await new Promise<void>((resolve, reject) => {
                  const timer = setTimeout(() => reject(new Error('Redis unavailable')), 5000);
                  redis.once('ready', () => {
                    clearTimeout(timer);
                    resolve();
                  });
                });
              }
              return redis.call(args[0], ...args.slice(1)) as Promise<RedisReply>;
            },
          }),
        }
      : {}),
    handler: (_req: Request, res: Response) => {
      res.setHeader('Retry-After', String(windowSeconds));
      res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        error: 'Too many requests, please try again later',
        retryAfterSeconds: windowSeconds,
      });
    },
  });
}

// Strict brute-force / OTP protection: 15 requests per 15 min per IP
export const authRateLimiter = createRedisLimiter({
  prefix: 'auth',
  windowMs: 15 * 60 * 1000,
  max: AUTH_RATE_LIMIT_MAX,
});

// Write / anti-spam protection: 45 write requests per minute per authenticated userId (fallback to IP)
export const writeRateLimiter = createRedisLimiter({
  prefix: 'write',
  windowMs: 60 * 1000,
  max: WRITE_RATE_LIMIT_MAX,
  keyGenerator: extractUserOrIpKey,
  skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
});

// General read/browse protection: 300 requests per minute per IP
export const rateLimitMiddleware = createRedisLimiter({
  prefix: 'global',
  windowMs: 60 * 1000,
  max: RATE_LIMIT_PER_MIN,
});
