import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

import { S3Client } from '@aws-sdk/client-s3';
import { createKafkaProducer, createLogger, type KafkaProducerClient } from '@infliq/shared';

export const logger = createLogger('media-worker');
export const S3_BUCKET = process.env.S3_BUCKET || 'infliq-media-dev';
export const AWS_REGION = process.env.AWS_REGION || 'ap-south-1';
export const CDN_BASE_URL = (process.env.CDN_BASE_URL || 'https://media.infliq.com').replace(/\/$/, '');

export const s3 = new S3Client({ region: AWS_REGION });
export const kafkaProducer: KafkaProducerClient = createKafkaProducer('media-worker', logger);
