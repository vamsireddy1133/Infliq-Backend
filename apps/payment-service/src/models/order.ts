import { z } from 'zod';
import { db, DEFAULT_PROVIDER } from '../config';

export const createOrderSchema = z.object({
  amountMinor: z.number().int().positive().max(100_000_000),
  currency: z.enum(['INR', 'USD', 'EUR']).default('INR'),
  purpose: z.enum(['creator_tip', 'subscription', 'boost', 'badge']),
  provider: z.enum(['razorpay', 'stripe']).default(DEFAULT_PROVIDER),
  metadata: z.record(z.unknown()).default({}),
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
};
