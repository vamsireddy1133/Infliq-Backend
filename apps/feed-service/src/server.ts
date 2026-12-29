import express from 'express';
import helmet from 'helmet';
import { createHealthRouter, disableApiCaching, type KafkaConsumerHandle } from '@infliq/shared';
import { logger, PORT, redis } from './config';
import { errorHandler } from './middlewares';
import mainRoutes from './routes/mainRoutes';
import { startFeedEventConsumer } from './services/fanoutService';

const app = express();
disableApiCaching(app);
app.use(helmet());
app.use(express.json({ limit: '512kb' }));

app.use(
  createHealthRouter('feed-service', async () => {
    await redis.ping();
    return true;
  })
);

let kafkaConsumer: KafkaConsumerHandle | null = null;
startFeedEventConsumer()
  .then((handle) => {
    kafkaConsumer = handle;
  })
  .catch((err) => {
    logger.error('Failed to start feed-service Kafka consumer', { error: err.message });
  });

app.use(mainRoutes);
app.use(errorHandler);

const server = app.listen(PORT, () => {
  logger.info('feed-service listening', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      Promise.allSettled([kafkaConsumer?.disconnect(), redis.quit()]).finally(() => process.exit(0));
    });
  });
}
