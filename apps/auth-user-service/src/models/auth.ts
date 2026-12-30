import crypto from 'crypto';
import { z } from 'zod';
import { db } from '../config';

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'support',
  'infliq',
  'moderator',
  'mod',
  'system',
  'root',
  'help',
  'official',
  'api',
  'login',
  'register',
  'signup',
  'signin',
  'settings',
  'explore',
  'feed',
  'stories',
  'notifications',
  'messages',
  'profile',
  'security',
  'verified',
]);

export const usernameValidator = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(40, 'Username must be at most 40 characters')
  .regex(/^[a-zA-Z0-9._]+$/, 'Only letters, numbers, dots (.) and underscores (_) are allowed')
  .refine((v) => /[a-zA-Z]/.test(v), {
    message: 'Username must contain at least one letter',
  })
  .refine((v) => !v.startsWith('.') && !v.endsWith('.') && !v.includes('..'), {
    message: 'Username cannot start/end with a dot or contain consecutive dots',
  })
  .refine((v) => !RESERVED_USERNAMES.has(v.toLowerCase()), {
    message: 'This username is reserved',
  });

export const strongPasswordValidator = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), {
    message: 'Password must include at least one letter and one number',
  });

export const checkUsernameSchema = usernameValidator;

export const sendOtpSchema = z.object({
  target: z.string().min(5).max(255),
  purpose: z.enum(['register', 'reset_password', 'login', 'verify_contact']),
});

export const verifyOtpSchema = z.object({
  target: z.string().min(5).max(255),
  purpose: z.enum(['register', 'reset_password', 'login', 'verify_contact']),
  code: z.string().min(4).max(8),
});

export const registerSchema = z
  .object({
    username: usernameValidator,
    email: z.string().email().optional(),
    phone: z.string().min(6).max(32).optional(),
    otp: z.string().min(4).max(8).optional(),
    verificationToken: z.string().min(16).max(128).optional(),
    firebaseIdToken: z.string().min(20).optional(),
    password: strongPasswordValidator,
    confirmPassword: z.string().min(8).max(128).optional(),
    name: z.string().min(1).max(120).optional(),
    deviceName: z.string().max(120).optional(),
    deviceType: z.enum(['web', 'ios', 'android']).default('web'),
  })
  .refine((d) => Boolean(d.email || d.phone || d.firebaseIdToken), {
    message: 'Either email, mobile number (phone), or firebaseIdToken is required',
  })
  .refine((d) => Boolean(d.otp || d.verificationToken || d.firebaseIdToken), {
    message: 'OTP verification or firebaseIdToken is required to register',
    path: ['otp'],
  })
  .refine((d) => !d.confirmPassword || d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
  rememberMe: z.boolean().default(true),
  deviceName: z.string().max(120).optional(),
  deviceType: z.enum(['web', 'ios', 'android']).default('web'),
});

export const MAX_ACCOUNTS_PER_CONTACT = 5;

export function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^91\d{10}$/.test(cleaned)) return `+${cleaned}`;
  if (cleaned.startsWith('+')) return cleaned;
  return `+${cleaned}`;
}

export function looksLikePhone(raw: string): boolean {
  const trimmed = raw.trim();
  const digitsOnly = trimmed.replace(/\D/g, '');
  return digitsOnly.length >= 10 && !trimmed.includes('@') && !/[a-zA-Z]/.test(trimmed);
}

export function maskContact(target: string): string {
  const t = target.trim();
  if (t.includes('@')) {
    const [local, domain] = t.split('@');
    const visible = local.length <= 2 ? local[0] || '*' : `${local[0]}***${local[local.length - 1]}`;
    return `${visible}@${domain}`;
  }
  const digits = t.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `${t.startsWith('+') ? '+' : ''}******${digits.slice(-4)}`;
  }
  return '***';
}

export const selectAccountSchema = z.object({
  selectionToken: z.string().min(16).max(128),
  userId: z.string().uuid(),
});

export const verify2faLoginSchema = z.object({
  challengeToken: z.string().min(16).max(128),
  code: z.string().trim().min(4).max(16),
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().min(3).max(255),
});

export const resetPasswordSchema = z
  .object({
    identifier: z.string().min(3).max(255),
    userId: z.string().uuid().optional(),
    code: z.string().min(4).max(8).optional(),
    verificationToken: z.string().min(16).max(128).optional(),
    firebaseIdToken: z.string().min(20).optional(),
    newPassword: strongPasswordValidator,
    confirmPassword: z.string().min(8).max(128).optional(),
  })
  .refine((d) => Boolean(d.code || d.verificationToken || d.firebaseIdToken), {
    message: 'Verification code, verificationToken, or firebaseIdToken is required',
    path: ['code'],
  })
  .refine((d) => !d.confirmPassword || d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: strongPasswordValidator,
    confirmPassword: z.string().min(8).max(128),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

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

  findByUsername(username: string, excludeUserId?: string) {
    return db('users')
      .whereRaw('LOWER(username) = LOWER(?)', [username.trim()])
      .modify((qb) => {
        if (excludeUserId) qb.andWhereNot({ id: excludeUserId });
      })
      .first();
  },

  async countByEmail(email: string, excludeUserId?: string): Promise<number> {
    const row = await db('users')
      .whereRaw('LOWER(email) = LOWER(?)', [email.trim()])
      .andWhere({ email_verified: true })
      .modify((qb) => {
        if (excludeUserId) qb.andWhereNot({ id: excludeUserId });
      })
      .count('* as cnt')
      .first();
    return Number(row?.cnt || 0);
  },

  async countByPhone(phone: string, excludeUserId?: string): Promise<number> {
    const normPhone = normalizePhone(phone);
    const rawDigits = phone.replace(/\D/g, '').slice(-10);
    const row = await db('users')
      .where((qb) => {
        qb.orWhere('phone', phone.trim());
        if (normPhone && normPhone !== phone.trim()) qb.orWhere('phone', normPhone);
        if (rawDigits && rawDigits.length === 10) qb.orWhere('phone', rawDigits);
      })
      .andWhere({ phone_verified: true })
      .modify((qb) => {
        if (excludeUserId) qb.andWhereNot({ id: excludeUserId });
      })
      .count('* as cnt')
      .first();
    return Number(row?.cnt || 0);
  },

  async findAllByIdentifier(identifier: string) {
    const trimmed = identifier.trim();
    const digitsOnly = trimmed.replace(/\D/g, '');
    const maybePhone = looksLikePhone(trimmed);
    const normPhone = maybePhone ? normalizePhone(trimmed) : null;
    const last10 = maybePhone ? digitsOnly.slice(-10) : null;

    // Phone-like identifiers match phone FIRST so an older digit username cannot hijack a phone owner
    if (maybePhone) {
      const phoneMatches = await db('users')
        .where((qb) => {
          qb.orWhere('phone', trimmed);
          if (normPhone && normPhone !== trimmed) qb.orWhere('phone', normPhone);
          if (last10 && last10 !== trimmed && last10 !== normPhone) qb.orWhere('phone', last10);
        })
        .orderBy('created_at', 'asc');
      if (phoneMatches.length > 0) return phoneMatches;
    }

    return db('users')
      .whereRaw('LOWER(username) = LOWER(?)', [trimmed])
      .orWhere((qb) => {
        qb.whereRaw('LOWER(email) = LOWER(?)', [trimmed]).andWhere({ email_verified: true });
      })
      .orWhere('phone', trimmed)
      .modify((qb) => {
        if (normPhone && normPhone !== trimmed) qb.orWhere('phone', normPhone);
        if (last10 && last10 !== trimmed && last10 !== normPhone) qb.orWhere('phone', last10);
      })
      .orderBy('created_at', 'asc');
  },

  findAllByContact(contact: string) {
    const trimmed = contact.trim();
    const digitsOnly = trimmed.replace(/\D/g, '');
    const maybePhone = looksLikePhone(trimmed);
    const normPhone = maybePhone ? normalizePhone(trimmed) : null;
    const last10 = maybePhone ? digitsOnly.slice(-10) : null;
    return db('users')
      .where((qb) => {
        if (trimmed.includes('@')) {
          qb.whereRaw('LOWER(email) = LOWER(?)', [trimmed]).andWhere({ email_verified: true });
        } else if (maybePhone) {
          qb.where((pq) => {
            pq.orWhere('phone', trimmed);
            if (normPhone && normPhone !== trimmed) pq.orWhere('phone', normPhone);
            if (last10 && last10 !== trimmed && last10 !== normPhone) pq.orWhere('phone', last10);
          });
        } else {
          qb.orWhereRaw('LOWER(username) = LOWER(?)', [trimmed]);
        }
      })
      .orderBy('created_at', 'asc');
  },

  async findByIdentifier(identifier: string) {
    const rows = await this.findAllByIdentifier(identifier);
    return rows[0];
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
    return db.transaction(async (trx) => {
      // Advisory transaction locks serialize concurrent signups for the same email/phone
      if (data.email && data.email_verified) {
        const emailKey = `email:${data.email.toLowerCase()}`;
        await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [emailKey]);
        const row = await trx('users')
          .whereRaw('LOWER(email) = LOWER(?)', [data.email])
          .andWhere({ email_verified: true })
          .count('* as cnt')
          .first();
        if (Number(row?.cnt || 0) >= MAX_ACCOUNTS_PER_CONTACT) {
          const err = new Error(`Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per email address`) as Error & { statusCode?: number; code?: string };
          err.statusCode = 409;
          err.code = 'ACCOUNT_LIMIT_REACHED';
          throw err;
        }
      }
      if (data.phone && data.phone_verified) {
        const phoneKey = `phone:${normalizePhone(data.phone)}`;
        await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [phoneKey]);
        const normPhone = normalizePhone(data.phone);
        const last10 = data.phone.replace(/\D/g, '').slice(-10);
        const row = await trx('users')
          .where((qb) => {
            qb.orWhere('phone', data.phone);
            if (normPhone) qb.orWhere('phone', normPhone);
            if (last10.length === 10) qb.orWhere('phone', last10);
          })
          .andWhere({ phone_verified: true })
          .count('* as cnt')
          .first();
        if (Number(row?.cnt || 0) >= MAX_ACCOUNTS_PER_CONTACT) {
          const err = new Error(`Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per phone number`) as Error & { statusCode?: number; code?: string };
          err.statusCode = 409;
          err.code = 'ACCOUNT_LIMIT_REACHED';
          throw err;
        }
      }
      const [user] = await trx('users').insert(data).returning('*');
      return user;
    });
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

  /**
   * Atomic in-place refresh token rotation — preserves session id, created_at, and expires_at
   * while preventing concurrent rotation races.
   */
  async rotateRefreshTokenAtomic(
    oldTokenHash: string,
    newTokenHash: string,
    meta: { ipAddress: string; userAgent: string }
  ) {
    const [rotated] = await db('refresh_tokens')
      .where({ token_hash: oldTokenHash, revoked: false })
      .andWhere('expires_at', '>', new Date())
      .update({
        token_hash: newTokenHash,
        last_active_at: db.fn.now(),
        ip_address: meta.ipAddress,
        user_agent: meta.userAgent,
      })
      .returning('*');
    return rotated || null;
  },

  async consumeRefreshTokenAtomic(tokenHash: string) {
    const [consumed] = await db('refresh_tokens')
      .where({ token_hash: tokenHash, revoked: false })
      .andWhere('expires_at', '>', new Date())
      .update({ revoked: true, last_active_at: db.fn.now() })
      .returning('*');
    return consumed || null;
  },

  findRefreshTokenAnyState(tokenHash: string) {
    return db('refresh_tokens').where({ token_hash: tokenHash }).first();
  },

  revokeSessionById(id: string, userId?: string) {
    const query = db('refresh_tokens').where({ id, revoked: false });
    if (userId) query.andWhere({ user_id: userId });
    return query.update({ revoked: true });
  },

  async revokeRefreshTokenByHash(tokenHash: string) {
    const [row] = await db('refresh_tokens').where({ token_hash: tokenHash }).update({ revoked: true }).returning('*');
    return row || null;
  },

  async revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<string[]> {
    const query = db('refresh_tokens').where({ user_id: userId, revoked: false });
    if (exceptSessionId) query.andWhereNot({ id: exceptSessionId });
    const rows = await query.update({ revoked: true }).returning('id');
    return (rows as Array<{ id: string }>).map((r) => String(r.id));
  },

  listActiveSessions(userId: string) {
    return db('refresh_tokens')
      .where({ user_id: userId, revoked: false })
      .andWhere('expires_at', '>', new Date())
      .select('id', 'device_name', 'device_type', 'ip_address', 'last_active_at', 'created_at', 'expires_at')
      .orderBy('last_active_at', 'desc');
  },
};
