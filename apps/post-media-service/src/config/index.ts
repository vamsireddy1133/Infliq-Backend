import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { S3Client } from '@aws-sdk/client-s3';
import {
  createDb,
  createKafkaProducer,
  createLogger,
  createMediaQueue,
  createRedisClient,
  type KafkaProducerClient,
} from '@infliq/shared';

export const logger = createLogger('post-media-service');
export const PORT = Number(process.env.PORT || 3003);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.POSTS_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_posts';

export const S3_BUCKET = process.env.S3_BUCKET || 'infliq-media-dev';
export const AWS_REGION = process.env.AWS_REGION || 'ap-south-1';
export const CDN_BASE_URL = (process.env.CDN_BASE_URL || 'https://media.infliq.com').replace(/\/$/, '');
export const SOCIAL_SERVICE_URL = (process.env.SOCIAL_SERVICE_URL || 'http://localhost:3002').replace(/\/$/, '');
export const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || 'infliq-internal-dev-token';

export const db = createDb(DATABASE_URL, path.resolve(__dirname, '../../migrations'));
export const redis = createRedisClient();
export const mediaQueue: ReturnType<typeof createMediaQueue> = createMediaQueue();
export const kafkaProducer: KafkaProducerClient = createKafkaProducer('post-media-service', logger);
export const s3 = new S3Client({ region: AWS_REGION });
