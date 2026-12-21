import { z } from 'zod';
import type { UserSummary } from '@infliq/shared';
import { db } from '../config';

// Matches Personal Information screen (Mobile 4:25097 & Web 3:51382)
export const updateProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._]+$/).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(6).max(32).nullable().optional(),
  location: z.string().max(120).optional(),
  bio: z.string().max(500).optional(),
  avatar: z.string().url().nullable().optional(),
  isPrivate: z.boolean().optional(),
});

export function toUserSummary(row: Record<string, unknown>): UserSummary {
  return {
    id: String(row.id),
    username: String(row.username),
    name: String(row.name || ''),
    avatar: row.avatar ? String(row.avatar) : null,
    isVerified: Boolean(row.is_verified),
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
