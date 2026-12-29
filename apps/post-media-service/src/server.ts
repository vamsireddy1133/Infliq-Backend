import express from 'express';
import helmet from 'helmet';
import { createHealthRouter, disableApiCaching, type KafkaConsumerHandle } from '@infliq/shared';
import { db, kafkaProducer, logger, mediaQueue, PORT, redis } from './config';
import { errorHandler } from './middlewares';
import mainRoutes from './routes/mainRoutes';
import { startMediaEventConsumer } from './services/mediaEventConsumer';

const app = express();
disableApiCaching(app);
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

app.use(
  createHealthRouter('post-media-service', async () => {
    await db.raw('SELECT 1');
    await redis.ping();
    return true;
  })
);

app.use(mainRoutes);
app.use(errorHandler);

let mediaConsumer: KafkaConsumerHandle | null = null;
startMediaEventConsumer()
  .then((handle) => {
    mediaConsumer = handle;
  })
  .catch((err) => {
    logger.error('Failed to start media.events Kafka consumer', { error: err.message });
  });

const server = app.listen(PORT, () => {
  logger.info('post-media-service listening', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      Promise.allSettled([
        mediaConsumer?.disconnect(),
        kafkaProducer.disconnect(),
        mediaQueue.close(),
        db.destroy(),
        redis.quit(),
      ]).finally(() => process.exit(0));
    });
  });
}
