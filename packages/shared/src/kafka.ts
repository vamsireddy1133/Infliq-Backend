import crypto from 'crypto';
import { Kafka, logLevel, type Consumer, type Producer } from 'kafkajs';
import type Redis from 'ioredis';
import type { Logger } from './logger';

export const KAFKA_TOPICS = {
  POST_EVENTS: 'post.events',
  USER_EVENTS: 'user.events',
  MEDIA_EVENTS: 'media.events',
  ENGAGEMENT_EVENTS: 'engagement.events',
} as const;

export type KafkaTopic = (typeof KAFKA_TOPICS)[keyof typeof KAFKA_TOPICS];

export function dlqTopic(topic: string): string {
  return `${topic}.dlq`;
}

export interface EventEnvelope<T = Record<string, unknown>> {
  eventId: string;
  eventType: string;
  version: number;
  occurredAt: string;
  payload: T;
}

export interface KafkaProducerClient {
  publishEvent<T extends Record<string, unknown>>(
    topic: KafkaTopic | string,
    key: string,
    eventType: string,
    payload: T,
    version?: number
  ): Promise<EventEnvelope<T> | null>;
  disconnect(): Promise<void>;
}

export interface KafkaConsumerHandle {
  disconnect(): Promise<void>;
}

export function isKafkaEnabled(): boolean {
  return process.env.KAFKA_ENABLED !== 'false';
}

function getBrokers(): string[] {
  const raw = process.env.KAFKA_BROKERS || 'localhost:9092';
  return raw
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean);
}

function createKafkaInstance(clientId: string): Kafka {
  return new Kafka({
    clientId: process.env.KAFKA_CLIENT_ID || clientId,
    brokers: getBrokers(),
    logLevel: logLevel.WARN,
    retry: {
      initialRetryTime: 300,
      retries: 8,
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createKafkaProducer(clientId: string, logger: Logger): KafkaProducerClient {
  if (!isKafkaEnabled()) {
    logger.info('Kafka disabled via KAFKA_ENABLED=false; producer running in no-op mode');
    return {
      async publishEvent() {
        return null;
      },
      async disconnect() {},
    };
  }

  const kafka = createKafkaInstance(clientId);
  const producer: Producer = kafka.producer({
    idempotent: true,
    allowAutoTopicCreation: true,
    retry: { initialRetryTime: 300, retries: 5 },
  });

  let connectPromise: Promise<void> | null = null;
  let connected = false;

  async function ensureConnected(): Promise<void> {
    if (connected) return;
    if (!connectPromise) {
      connectPromise = producer
        .connect()
        .then(() => {
          connected = true;
          logger.info('Kafka producer connected', { clientId, brokers: getBrokers() });
        })
        .catch((err) => {
          connectPromise = null;
          throw err;
        });
    }
    await connectPromise;
  }

  return {
    async publishEvent<T extends Record<string, unknown>>(
      topic: KafkaTopic | string,
      key: string,
      eventType: string,
      payload: T,
      version = 1
    ): Promise<EventEnvelope<T>> {
      const envelope: EventEnvelope<T> = {
        eventId: crypto.randomUUID(),
        eventType,
        version,
        occurredAt: new Date().toISOString(),
        payload,
      };
      await ensureConnected();
      await producer.send({
        topic,
        acks: -1,
        messages: [{ key, value: JSON.stringify(envelope) }],
      });
      return envelope;
    },

    async disconnect(): Promise<void> {
      if (connected) {
        connected = false;
        await producer.disconnect().catch(() => {});
      }
    },
  };
}

export interface RunConsumerOptions {
  clientId: string;
  groupId: string;
  topics: Array<KafkaTopic | string>;
  redis?: Redis;
  logger: Logger;
  maxRetries?: number;
  baseBackoffMs?: number;
  onEvent: (envelope: EventEnvelope, meta: { topic: string; partition: number; offset: string }) => Promise<void>;
}

const IDEMPOTENCY_TTL_SECONDS = 604800; // 7 days

/**
 * Resilient KafkaJS consumer with:
 * - Manual at-least-once offset commits (commits offset + 1 only after success or DLQ)
 * - Redis idempotency guard (`kafka:processed:{groupId}:{eventId}`) written ONLY after handler succeeds
 * - Exponential backoff retries + `<topic>.dlq` dead-letter publishing for poison-pill messages
 */
export async function runKafkaConsumer(options: RunConsumerOptions): Promise<KafkaConsumerHandle> {
  const { clientId, groupId, topics, redis, logger, onEvent } = options;
  const maxRetries = options.maxRetries ?? 3;
  const baseBackoffMs = options.baseBackoffMs ?? 500;

  if (!isKafkaEnabled()) {
    logger.info('Kafka disabled via KAFKA_ENABLED=false; consumer skipped', { groupId, topics });
    return { async disconnect() {} };
  }

  const kafka = createKafkaInstance(clientId);
  const consumer: Consumer = kafka.consumer({ groupId, allowAutoTopicCreation: true });
  const dlqProducer: Producer = kafka.producer({ allowAutoTopicCreation: true });

  await consumer.connect();
  await dlqProducer.connect();

  for (const topic of topics) {
    await consumer.subscribe({ topic, fromBeginning: false });
  }

  logger.info('Kafka consumer subscribed', { groupId, topics, brokers: getBrokers() });

  await consumer.run({
    autoCommit: false,
    eachMessage: async ({ topic, partition, message }) => {
      const nextOffset = String(Number(message.offset) + 1);
      const rawValue = message.value?.toString('utf8') || '';

      let envelope: EventEnvelope;
      try {
        envelope = JSON.parse(rawValue) as EventEnvelope;
        if (!envelope.eventId || !envelope.eventType) {
          throw new Error('Malformed EventEnvelope: missing eventId or eventType');
        }
      } catch (parseErr) {
        const errorMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        logger.error('Poison-pill JSON sent to DLQ', { topic, partition, offset: message.offset, error: errorMsg });
        await dlqProducer
          .send({
            topic: dlqTopic(topic),
            messages: [
              {
                key: message.key?.toString('utf8') || 'malformed',
                value: JSON.stringify({
                  originalTopic: topic,
                  partition,
                  offset: message.offset,
                  error: errorMsg,
                  rawValue,
                  failedAt: new Date().toISOString(),
                }),
              },
            ],
          })
          .catch(() => {});
        await consumer.commitOffsets([{ topic, partition, offset: nextOffset }]);
        return;
      }

      const idempKey = `kafka:processed:${groupId}:${envelope.eventId}`;

      // Check idempotency BEFORE running handler (do NOT set key yet so retries aren't skipped)
      if (redis) {
        try {
          const seen = await redis.get(idempKey);
          if (seen) {
            logger.info('Skipping duplicate Kafka event', { groupId, eventId: envelope.eventId, eventType: envelope.eventType });
            await consumer.commitOffsets([{ topic, partition, offset: nextOffset }]);
            return;
          }
        } catch (redisErr) {
          logger.warn('Redis idempotency check failed; proceeding with handler', {
            error: redisErr instanceof Error ? redisErr.message : String(redisErr),
          });
        }
      }

      let lastErr: unknown;
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          await onEvent(envelope, { topic, partition, offset: message.offset });

          // Mark processed ONLY AFTER handler succeeds
          if (redis) {
            await redis.set(idempKey, '1', 'EX', IDEMPOTENCY_TTL_SECONDS).catch(() => {});
          }
          await consumer.commitOffsets([{ topic, partition, offset: nextOffset }]);
          return;
        } catch (err) {
          lastErr = err;
          logger.warn('Kafka handler attempt failed', {
            topic,
            groupId,
            eventId: envelope.eventId,
            eventType: envelope.eventType,
            attempt,
            maxRetries,
            error: err instanceof Error ? err.message : String(err),
          });
          if (attempt < maxRetries) {
            await sleep(baseBackoffMs * Math.pow(2, attempt - 1));
          }
        }
      }

      // Max retries exhausted -> publish to <topic>.dlq and commit offset + 1
      const finalError = lastErr instanceof Error ? lastErr.message : String(lastErr);
      logger.error('Kafka event exhausted retries; routing to DLQ', {
        topic,
        dlq: dlqTopic(topic),
        groupId,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        partition,
        offset: message.offset,
        error: finalError,
      });

      await dlqProducer
        .send({
          topic: dlqTopic(topic),
          messages: [
            {
              key: message.key?.toString('utf8') || envelope.eventId,
              value: JSON.stringify({
                originalTopic: topic,
                partition,
                offset: message.offset,
                groupId,
                error: finalError,
                failedAt: new Date().toISOString(),
                envelope,
              }),
            },
          ],
        })
        .catch((dlqErr) =>
          logger.error('Failed to publish to DLQ', {
            dlq: dlqTopic(topic),
            error: dlqErr instanceof Error ? dlqErr.message : String(dlqErr),
          })
        );

      await consumer.commitOffsets([{ topic, partition, offset: nextOffset }]);
    },
  });

  return {
    async disconnect(): Promise<void> {
      await Promise.allSettled([consumer.disconnect(), dlqProducer.disconnect()]);
    },
  };
}
