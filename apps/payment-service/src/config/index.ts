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

export const EASEBUZZ_KEY = process.env.EASEBUZZ_KEY || '';
export const EASEBUZZ_SALT = process.env.EASEBUZZ_SALT || '';
export const EASEBUZZ_ENV = process.env.EASEBUZZ_ENV === 'prod' ? 'prod' : 'test';
export const EASEBUZZ_BASE_URL =
  EASEBUZZ_ENV === 'prod' ? 'https://pay.easebuzz.in' : 'https://testpay.easebuzz.in';
export const EASEBUZZ_SURL = process.env.EASEBUZZ_SURL || 'https://api.infliq.com/api/payments/webhooks/easebuzz';
export const EASEBUZZ_FURL = process.env.EASEBUZZ_FURL || 'https://api.infliq.com/api/payments/webhooks/easebuzz';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
