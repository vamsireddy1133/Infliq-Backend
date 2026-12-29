import crypto from 'crypto';
import { z } from 'zod';
import { db } from '../config';

export const sendOtpSchema = z.object({
  target: z.string().min(5).max(255), // phone number or email
  purpose: z.enum(['register', 'reset_password', 'login', 'verify_contact']),
});

export const verifyOtpSchema = z.object({
  target: z.string().min(5).max(255),
  purpose: z.enum(['register', 'reset_password', 'login', 'verify_contact']),
  code: z.string().min(4).max(8),
});

// Supports BOTH Mobile (phone + otp + username + password + confirmPassword) AND Web (email/phone + username + password)
export const registerSchema = z
  .object({
    username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._]+$/),
    email: z.string().email().optional(),
    phone: z.string().min(6).max(32).optional(),
    otp: z.string().min(4).max(8).optional(),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128).optional(),
    name: z.string().min(1).max(120).optional(),
    deviceName: z.string().max(120).optional(),
    deviceType: z.enum(['web', 'ios', 'android']).default('web'),
  })
  .refine((d) => Boolean(d.email || d.phone), {
    message: 'Either email or mobile number (phone) is required',
  })
  .refine((d) => !d.confirmPassword || d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  identifier: z.string().min(1), // username, email, or mobile number
  password: z.string().min(1),
  rememberMe: z.boolean().default(true),
  deviceName: z.string().max(120).optional(),
  deviceType: z.enum(['web', 'ios', 'android']).default('web'),
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().min(3).max(255), // email or mobile number
});

export const resetPasswordSchema = z
  .object({
    identifier: z.string().min(3).max(255),
    code: z.string().min(4).max(8),
    newPassword: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128).optional(),
  })
  .refine((d) => !d.confirmPassword || d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const checkUsernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(40, 'Username must be at most 40 characters')
  .regex(/^[a-zA-Z0-9._]+$/, 'Only letters, numbers, dots (.) and underscores (_) are allowed');

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export const AuthModel = {
  async findExistingUsernames(candidates: string[]): Promise<Set<string>> {
    const normalized = Array.from(new Set(candidates.map((c) => c.trim().toLowerCase()).filter(Boolean)));
    if (normalized.length === 0) return new Set();
    const rows = await db('users')
      .select(db.raw('LOWER(username) as username'))
      .whereRaw(`LOWER(username) IN (${normalized.map(() => '?').join(',')})`, normalized);
    return new Set((rows as Array<{ username: string }>).map((r) => String(r.username).toLowerCase()));
  },

  findConflict(params: { username: string; email?: string; phone?: string }) {
    return db('users')
      .where((qb) => {
        qb.whereRaw('LOWER(username) = LOWER(?)', [params.username]);
        if (params.email) qb.orWhereRaw('LOWER(email) = LOWER(?)', [params.email]);
        if (params.phone) qb.orWhere('phone', params.phone);
      })
      .first();
  },

  // Matches Web & Mobile Login ("Username / Email / Mobile")
  findByIdentifier(identifier: string) {
    const trimmed = identifier.trim();
    return db('users')
      .whereRaw('LOWER(username) = LOWER(?)', [trimmed])
      .orWhereRaw('LOWER(email) = LOWER(?)', [trimmed])
      .orWhere('phone', trimmed)
      .first();
  },

  async createUser(data: {
    username: string;
    email: string | null;
    phone: string | null;
    password_hash: string;
    name: string;
    phone_verified: boolean;
    email_verified: boolean;
  }) {
    const [user] = await db('users').insert(data).returning('*');
    return user;
  },

  async saveSession(data: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    deviceName: string;
    deviceType: string;
    ipAddress: string;
    userAgent: string;
  }) {
    const [session] = await db('refresh_tokens')
      .insert({
        user_id: data.userId,
        token_hash: data.tokenHash,
        expires_at: data.expiresAt,
        device_name: data.deviceName,
        device_type: data.deviceType,
        ip_address: data.ipAddress,
        user_agent: data.userAgent,
      })
      .returning('*');
    return session;
  },

  findValidRefreshToken(tokenHash: string) {
    return db('refresh_tokens')
      .where({ token_hash: tokenHash, revoked: false })
      .andWhere('expires_at', '>', new Date())
      .first();
  },

  revokeSessionById(id: string, userId?: string) {
    const query = db('refresh_tokens').where({ id });
    if (userId) query.andWhere({ user_id: userId });
    return query.update({ revoked: true });
  },

  revokeRefreshTokenByHash(tokenHash: string) {
    return db('refresh_tokens').where({ token_hash: tokenHash }).update({ revoked: true });
  },

  revokeAllUserSessions(userId: string, exceptSessionId?: string) {
    const query = db('refresh_tokens').where({ user_id: userId, revoked: false });
    if (exceptSessionId) query.andWhereNot({ id: exceptSessionId });
    return query.update({ revoked: true });
  },

  listActiveSessions(userId: string) {
    return db('refresh_tokens')
      .where({ user_id: userId, revoked: false })
      .andWhere('expires_at', '>', new Date())
      .select('id', 'device_name', 'device_type', 'ip_address', 'last_active_at', 'created_at', 'expires_at')
      .orderBy('last_active_at', 'desc');
  },
};
