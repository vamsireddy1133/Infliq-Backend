import { z } from 'zod';
import type { UserSummary } from '@infliq/shared';
import { db } from '../config';
import { usernameValidator } from './auth';

const safeAvatarUrl = z
  .string()
  .url()
  .refine(
    (u) => {
      try {
        const parsed = new URL(u);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        if (parsed.pathname.toLowerCase().endsWith('.svg')) return false;
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Avatar must be a valid non-SVG HTTP(S) image URL' }
  );

// Matches Personal Information screen (Mobile 4:25097 & Web 3:51382)
export const updateProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  username: usernameValidator.optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(6).max(32).nullable().optional(),
  location: z.string().max(120).optional(),
  bio: z.string().max(500).optional(),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'DOB must be YYYY-MM-DD')
    .refine(
      (val) => {
        const d = new Date(`${val}T00:00:00Z`);
        if (Number.isNaN(d.getTime())) return false;
        const now = new Date();
        if (d.getTime() > now.getTime()) return false;
        const ageYears = (now.getTime() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
        return ageYears >= 13 && ageYears <= 120;
      },
      { message: 'You must be at least 13 years old and DOB cannot be in the future' }
    )
    .nullable()
    .optional(),
  gender: z.enum(['male', 'female', 'non_binary', 'prefer_not_to_say', 'other']).nullable().optional(),
  website: z.string().url().max(255).nullable().optional(),
  avatar: safeAvatarUrl.nullable().optional(),
  isPrivate: z.boolean().optional(),
  otp: z.string().min(4).max(8).optional(),
  verificationToken: z.string().min(16).max(128).optional(),
});

export function toUserSummary(row: Record<string, unknown>): UserSummary {
  return {
    id: String(row.id),
    username: String(row.username),
    name: String(row.name || ''),
    avatar: row.avatar ? String(row.avatar) : null,
    isVerified: Boolean(row.is_verified) && row.show_verified_badge !== false,
    isPrivate: Boolean(row.is_private),
    accountStatus: String(row.account_status || 'active'),
  };
}

export const ProfileModel = {
  findById(id: string) {
    return db('users').where({ id }).first();
  },

  findActiveById(id: string) {
    return db('users').where({ id, account_status: 'active' }).first();
  },

  findByUsername(username: string) {
    return db('users').whereRaw('LOWER(username) = LOWER(?)', [username]).first();
  },

  searchUsers(q: string, limit = 20, excludeUserId?: string) {
    const cleaned = q.trim().replace(/^@+/, '').trim();
    if (!cleaned) return Promise.resolve([]);
    const escaped = cleaned.replace(/[\\%_]/g, '\\$&');
    const pattern = `%${escaped}%`;
    const query = db('users')
      .where({ account_status: 'active' })
      .andWhere((qb) => {
        qb.whereRaw("LOWER(username) LIKE LOWER(?) ESCAPE '\\'", [pattern]).orWhereRaw(
          "LOWER(name) LIKE LOWER(?) ESCAPE '\\'",
          [pattern]
        );
      });
    if (excludeUserId) query.andWhereNot({ id: excludeUserId });
    return query.orderBy('is_verified', 'desc').orderBy('created_at', 'desc').limit(limit);
  },

  async listPublicUsers(params: { q?: string; excludeUserId?: string; limit: number; offset: number }) {
    const base = () => {
      const query = db('users').where({ account_status: 'active' });
      if (params.excludeUserId) query.andWhereNot({ id: params.excludeUserId });
      if (params.q && params.q.trim()) {
        const cleaned = params.q.trim().replace(/^@+/, '').trim();
        if (cleaned) {
          const escaped = cleaned.replace(/[\\%_]/g, '\\$&');
          const pattern = `%${escaped}%`;
          query.andWhere((qb) => {
            qb.whereRaw("LOWER(username) LIKE LOWER(?) ESCAPE '\\'", [pattern]).orWhereRaw(
              "LOWER(name) LIKE LOWER(?) ESCAPE '\\'",
              [pattern]
            );
          });
        }
      }
      return query;
    };

    const [countRow, rows] = await Promise.all([
      base().count('* as cnt').first(),
      base()
        .select('id', 'username', 'name', 'avatar', 'bio', 'location', 'is_verified', 'is_private', 'account_type', 'account_status', 'created_at')
        .orderBy('is_verified', 'desc')
        .orderBy('created_at', 'desc')
        .limit(params.limit)
        .offset(params.offset),
    ]);

    return { total: Number(countRow?.cnt || 0), rows };
  },

  findManyByIds(userIds: string[]) {
    return db('users').whereIn('id', userIds);
  },

  listUsers(limit: number, offset: number) {
    return db('users')
      .select(
        'id',
        'username',
        'email',
        'phone',
        'name',
        'avatar',
        'location',
        'account_type',
        'is_verified',
        'account_status',
        'role',
        'created_at'
      )
      .orderBy('created_at', 'desc')
      .limit(limit)
      .offset(offset);
  },

  async updateProfile(id: string, fields: Record<string, unknown>) {
    const [updated] = await db('users')
      .where({ id })
      .update({ ...fields, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },
};
