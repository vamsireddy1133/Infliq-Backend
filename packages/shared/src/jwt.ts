import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type Redis from 'ioredis';
import type { Request, Response, NextFunction } from 'express';
import { createRedisClient } from './redis';
import type { JwtUserPayload } from './types';

declare global {
  namespace Express {
    interface Request {
      user?: JwtUserPayload;
    }
  }
}

const DEV_PLACEHOLDERS = new Set([
  'dev-change-me-in-production-32-chars',
  'dev-refresh-change-me-32-chars',
  'dev-internal-token',
  'infliq-internal-dev-token',
  'admin-dev-secret-change-me-32-chars',
]);

let sharedRevocationRedis: Redis | null = null;
function getRevocationRedis(): Redis | null {
  if (process.env.DISABLE_TOKEN_REVOCATION_CHECK === 'true') return null;
  if (!sharedRevocationRedis) {
    try {
      sharedRevocationRedis = createRedisClient();
    } catch {
      return null;
    }
  }
  return sharedRevocationRedis;
}

export function getJwtSecret(): string {
  const envVal = process.env.JWT_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!envVal || envVal.length < 32 || DEV_PLACEHOLDERS.has(envVal)) {
      throw new Error('JWT_SECRET must be explicitly set to a strong >=32 char secret in production');
    }
    return envVal;
  }
  return envVal || 'dev-change-me-in-production-32-chars';
}

export function getRefreshJwtSecret(): string {
  const envVal = process.env.JWT_REFRESH_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!envVal || envVal.length < 32 || DEV_PLACEHOLDERS.has(envVal)) {
      throw new Error('JWT_REFRESH_SECRET must be explicitly set to a strong >=32 char secret in production');
    }
    return envVal;
  }
  return envVal || 'dev-refresh-change-me-32-chars';
}

export function getInternalServiceToken(): string {
  const envVal = process.env.INTERNAL_SERVICE_TOKEN?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!envVal || envVal.length < 16 || DEV_PLACEHOLDERS.has(envVal)) {
      throw new Error('INTERNAL_SERVICE_TOKEN must be explicitly set in production');
    }
    return envVal;
  }
  return envVal || 'infliq-internal-dev-token';
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signAccessToken(
  payload: Omit<JwtUserPayload, 'type' | 'jti' | 'iat' | 'exp'>,
  secret = getJwtSecret()
): string {
  return jwt.sign({ ...payload, type: 'access' }, secret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    jwtid: crypto.randomUUID(),
  });
}

export function signRefreshToken(
  payload: Omit<JwtUserPayload, 'type' | 'jti' | 'iat' | 'exp'>,
  expiresIn: '7d' | '30d' = '30d'
): string {
  return jwt.sign({ ...payload, type: 'refresh' }, getRefreshJwtSecret(), {
    algorithm: 'HS256',
    expiresIn,
    jwtid: crypto.randomUUID(),
  });
}

export function verifyAccessToken(token: string, secret = getJwtSecret()): JwtUserPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] }) as JwtUserPayload;
  if (decoded.type !== 'access') {
    throw new Error('Invalid token type');
  }
  return decoded;
}

export async function revokeAccessTokenJti(redis: Redis, jti?: string, ttlSeconds = 960): Promise<void> {
  if (!jti) return;
  await redis.set(`auth:revoked:jti:${jti}`, '1', 'EX', Math.max(ttlSeconds, 60)).catch(() => {});
}

export async function revokeSessionAccess(redis: Redis, sessionId?: string, ttlSeconds = 960): Promise<void> {
  if (!sessionId) return;
  await redis.set(`auth:revoked:sid:${sessionId}`, '1', 'EX', Math.max(ttlSeconds, 60)).catch(() => {});
}

export async function revokeAllUserAccessTokens(redis: Redis, userId: string, ttlSeconds = 960): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  await redis.set(`auth:revoked:user:${userId}`, String(nowSec), 'EX', Math.max(ttlSeconds, 60)).catch(() => {});
}

async function isTokenRevoked(payload: JwtUserPayload): Promise<boolean> {
  const redis = getRevocationRedis();
  if (!redis || redis.status !== 'ready') return false;
  try {
    const keys: string[] = [`auth:revoked:user:${payload.sub}`];
    if (payload.jti) keys.push(`auth:revoked:jti:${payload.jti}`);
    if (payload.sid) keys.push(`auth:revoked:sid:${payload.sid}`);
    const values = await redis.mget(...keys);
    const userRevokedBefore = values[0] ? Number(values[0]) : 0;
    if (userRevokedBefore && (!payload.iat || payload.iat <= userRevokedBefore)) {
      return true;
    }
    if (payload.jti && values[1]) return true;
    const sidIdx = payload.jti ? 2 : 1;
    if (payload.sid && values[sidIdx]) return true;
    return false;
  } catch {
    return false;
  }
}

export function requireAuth(secret?: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ success: false, error: 'Missing access token', code: 'UNAUTHORIZED' });
      return;
    }
    try {
      const decoded = verifyAccessToken(token, secret || getJwtSecret());
      void isTokenRevoked(decoded)
        .then((revoked) => {
          if (revoked) {
            res.status(401).json({ success: false, error: 'Session has been revoked', code: 'TOKEN_REVOKED' });
            return;
          }
          req.user = decoded;
          next();
        })
        .catch(() => {
          req.user = decoded;
          next();
        });
    } catch {
      res.status(401).json({ success: false, error: 'Invalid or expired access token', code: 'UNAUTHORIZED' });
    }
  };
}

export function optionalAuth(secret?: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      next();
      return;
    }
    try {
      const decoded = verifyAccessToken(token, secret || getJwtSecret());
      void isTokenRevoked(decoded)
        .then((revoked) => {
          if (!revoked) req.user = decoded;
          next();
        })
        .catch(() => {
          req.user = decoded;
          next();
        });
    } catch {
      next();
    }
  };
}

export function requireInternalToken(req: Request, res: Response, next: NextFunction): void {
  const expected = getInternalServiceToken();
  const provided = typeof req.headers['x-internal-token'] === 'string' ? req.headers['x-internal-token'] : '';
  if (!provided || !timingSafeEqualStr(provided, expected)) {
    res.status(403).json({ success: false, error: 'Forbidden internal call', code: 'FORBIDDEN' });
    return;
  }
  next();
}
