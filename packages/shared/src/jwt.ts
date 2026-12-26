import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import type { JwtUserPayload } from './types';

declare global {
  namespace Express {
    interface Request {
      user?: JwtUserPayload;
    }
  }
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET || 'dev-change-me-in-production-32-chars';
  if (process.env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  return secret;
}

export function signAccessToken(payload: Omit<JwtUserPayload, 'type'>, secret = getJwtSecret()): string {
  return jwt.sign({ ...payload, type: 'access' }, secret, {
    algorithm: 'HS256',
    expiresIn: '15m',
    jwtid: crypto.randomUUID(),
  });
}

export function signRefreshToken(payload: Omit<JwtUserPayload, 'type'>): string {
  const refreshSecret = process.env.JWT_REFRESH_SECRET || 'dev-refresh-change-me-32-chars';
  return jwt.sign({ ...payload, type: 'refresh' }, refreshSecret, {
    algorithm: 'HS256',
    expiresIn: '30d',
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

export function requireAuth(secret?: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ success: false, error: 'Missing access token', code: 'UNAUTHORIZED' });
      return;
    }
    try {
      req.user = verifyAccessToken(token, secret || getJwtSecret());
      next();
    } catch {
      res.status(401).json({ success: false, error: 'Invalid or expired access token', code: 'UNAUTHORIZED' });
    }
  };
}

export function optionalAuth(secret?: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (token) {
      try {
        req.user = verifyAccessToken(token, secret || getJwtSecret());
      } catch {
        // Ignore invalid token on optional routes
      }
    }
    next();
  };
}

export function requireInternalToken(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.INTERNAL_SERVICE_TOKEN || 'dev-internal-token';
  const provided = req.headers['x-internal-token'];
  if (!provided || provided !== expected) {
    res.status(403).json({ success: false, error: 'Forbidden internal call', code: 'FORBIDDEN' });
    return;
  }
  next();
}
