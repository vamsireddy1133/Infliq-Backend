import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import {
  createDb,
  createKafkaProducer,
  createLogger,
  createRedisClient,
  type KafkaProducerClient,
} from '@infliq/shared';

export const logger = createLogger('auth-user-service');
export const PORT = Number(process.env.PORT || 3001);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.AUTH_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_auth';
export const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev-refresh-change-me-32-chars';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
export const redis = createRedisClient();
export const kafkaProducer: KafkaProducerClient = createKafkaProducer('auth-user-service', logger);
