import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createDb, createKafkaProducer, createLogger, createRedisClient, type KafkaProducerClient } from '@infliq/shared';

export const logger = createLogger('engagement-service');
export const PORT = Number(process.env.PORT || 3005);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.ENGAGEMENT_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_engagement';
export const POSTS_SERVICE_URL = process.env.POSTS_SERVICE_URL || 'http://localhost:3003';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
export const redis = createRedisClient();
export const kafkaProducer: KafkaProducerClient = createKafkaProducer('engagement-service', logger);
