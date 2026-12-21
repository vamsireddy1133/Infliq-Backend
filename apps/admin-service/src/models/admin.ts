import { z } from 'zod';
import { db } from '../config';

export const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const adminBootstrapSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(120),
  password: z.string().min(8).max(128),
});

export const AdminModel = {
  async countAll(): Promise<number> {
    const [{ count }] = await db('admins').count('* as count');
    return Number(count || 0);
  },

  async create(data: { email: string; name: string; password_hash: string; role: string }) {
    const [admin] = await db('admins').insert(data).returning('*');
    return admin;
  },

  findActiveByEmail(email: string) {
    return db('admins').whereRaw('LOWER(email) = LOWER(?)', [email]).andWhere({ is_active: true }).first();
  },
};
