import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { createDb, createKafkaProducer, createLogger, createRedisClient, type KafkaProducerClient } from '@infliq/shared';

export const logger = createLogger('social-graph-service');
export const PORT = Number(process.env.PORT || 3002);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.SOCIAL_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_social';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
export const redis = createRedisClient();
export const kafkaProducer: KafkaProducerClient = createKafkaProducer('social-graph-service', logger);
