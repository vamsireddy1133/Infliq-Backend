import { z } from 'zod';
import { db } from '../config';

export const registerDeviceSchema = z.object({
  token: z.string().min(20).max(512),
  platform: z.enum(['android', 'ios', 'web']).default('android'),
  deviceName: z.string().max(120).optional().default(''),
});

export const unregisterDeviceSchema = z.object({
  token: z.string().min(10).max(512),
});

export const internalSendSchema = z.object({
  userId: z.string().uuid(),
  actorId: z.string().uuid().nullable().optional(),
  type: z.string().min(2).max(48),
  title: z.string().max(160).default('INFLIQ'),
  body: z.string().max(500),
  targetType: z.string().max(32).nullable().optional(),
  targetId: z.string().uuid().nullable().optional(),
  data: z.record(z.string()).optional().default({}),
});

export const NotificationModel = {
  async create(input: {
    user_id: string;
    actor_id?: string | null;
    type: string;
    title: string;
    body: string;
    target_type?: string | null;
    target_id?: string | null;
    data?: Record<string, unknown>;
  }) {
    const [row] = await db('notifications')
      .insert({
        user_id: input.user_id,
        actor_id: input.actor_id ?? null,
        type: input.type,
        title: input.title,
        body: input.body,
        target_type: input.target_type ?? null,
        target_id: input.target_id ?? null,
        data: JSON.stringify(input.data ?? {}),
      })
      .returning('*');
    return row;
  },

  async listByUser(userId: string, opts: { limit: number; offset: number; unreadOnly?: boolean }) {
    const q = db('notifications')
      .where({ user_id: userId })
      .orderBy('created_at', 'desc')
      .limit(opts.limit)
      .offset(opts.offset);
    if (opts.unreadOnly) q.andWhere({ is_read: false });
    return q;
  },

  async countUnread(userId: string): Promise<number> {
    const row = await db('notifications').where({ user_id: userId, is_read: false }).count('* as cnt').first();
    return Number(row?.cnt || 0);
  },

  markRead(id: string, userId: string) {
    return db('notifications').where({ id, user_id: userId }).update({ is_read: true }).returning('*');
  },

  markAllRead(userId: string) {
    return db('notifications').where({ user_id: userId, is_read: false }).update({ is_read: true });
  },

  remove(id: string, userId: string) {
    return db('notifications').where({ id, user_id: userId }).delete();
  },

  async upsertDeviceToken(userId: string, token: string, platform: string, deviceName: string) {
    const [row] = await db('device_tokens')
      .insert({ user_id: userId, token, platform, device_name: deviceName })
      .onConflict('token')
      .merge({ user_id: userId, platform, device_name: deviceName, updated_at: db.fn.now() })
      .returning('*');
    return row;
  },

  removeDeviceToken(userId: string, token: string) {
    return db('device_tokens').where({ user_id: userId, token }).delete();
  },

  removeStaleTokens(tokens: string[]) {
    if (tokens.length === 0) return Promise.resolve(0);
    return db('device_tokens').whereIn('token', tokens).delete();
  },

  async listDeviceTokens(userId: string): Promise<Array<{ token: string; platform: string }>> {
    return db('device_tokens').select('token', 'platform').where({ user_id: userId });
  },
};
