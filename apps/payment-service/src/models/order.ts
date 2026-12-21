import { z } from 'zod';
import { db } from '../config';

export const createOrderSchema = z.object({
  amountMinor: z.number().int().positive().max(100_000_000), // in paise (e.g., 49900 = INR 499.00)
  currency: z.enum(['INR']).default('INR'),
  purpose: z.enum(['creator_tip', 'subscription', 'boost', 'badge']),
  firstname: z.string().min(1).max(100).default('Infliq User'),
  email: z.string().email().default('user@infliq.com'),
  phone: z.string().min(6).max(20).default('9999999999'),
  surl: z.string().url().optional(),
  furl: z.string().url().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export const verifyPaymentSchema = z.object({
  easepayid: z.string().min(3).max(128),
  status: z.enum(['success', 'failure', 'userCancelled']).default('success'),
  hash: z.string().optional(),
});

export const OrderModel = {
  findByIdempotencyKey(idempotencyKey: string) {
    return db('payment_orders').where({ idempotency_key: idempotencyKey }).first();
  },

  async create(data: {
    user_id: string;
    idempotency_key: string;
    provider: string;
    provider_order_id: string;
    amount_minor: number;
    currency: string;
    purpose: string;
    metadata: string;
  }) {
    const [order] = await db('payment_orders').insert({ ...data, status: 'created' }).returning('*');
    return order;
  },

  listByUser(userId: string, limit: number) {
    return db('payment_orders').where({ user_id: userId }).orderBy('created_at', 'desc').limit(limit);
  },

  findByIdAndUser(id: string, userId: string) {
    return db('payment_orders').where({ id, user_id: userId }).first();
  },

  async markStatus(id: string, status: string, providerPaymentId?: string) {
    const [updated] = await db('payment_orders')
      .where({ id })
      .update({
        status,
        ...(providerPaymentId ? { provider_payment_id: providerPaymentId } : {}),
        updated_at: db.fn.now(),
      })
      .returning('*');
    return updated;
  },
};
