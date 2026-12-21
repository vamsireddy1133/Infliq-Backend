import { z } from 'zod';
import { db } from '../config';

export const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const AdminModel = {
  findActiveByEmail(email: string) {
    return db('admins').whereRaw('LOWER(email) = LOWER(?)', [email]).andWhere({ is_active: true }).first();
  },
};
