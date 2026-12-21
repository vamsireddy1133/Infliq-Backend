import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createDb, createLogger } from '@infliq/shared';

export const logger = createLogger('payment-service');
export const PORT = Number(process.env.PORT || 3007);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.PAYMENTS_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_payments';

export const DEFAULT_PROVIDER = process.env.PAYMENT_PROVIDER === 'stripe' ? 'stripe' : 'razorpay';
export const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';
export const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
