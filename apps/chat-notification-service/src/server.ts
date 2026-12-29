import express from 'express';
import helmet from 'helmet';
import { createHealthRouter, disableApiCaching, type KafkaConsumerHandle } from '@infliq/shared';
import { db, logger, PORT, redis } from './config';
import { errorHandler } from './middlewares';
import mainRoutes from './routes/mainRoutes';
import { startNotificationConsumer } from './services/notificationConsumer';

const app = express();
disableApiCaching(app);
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

app.use(
  createHealthRouter('chat-notification-service', async () => {
    await db.raw('SELECT 1');
    return true;
  }) as unknown as express.RequestHandler
);

app.use(mainRoutes);
app.use(errorHandler);

let consumerHandle: KafkaConsumerHandle | null = null;
startNotificationConsumer()
  .then((handle) => {
    consumerHandle = handle;
  })
  .catch((err) => {
    logger.error('Failed to start notification Kafka consumer', {
      error: err instanceof Error ? err.message : String(err),
    });
  });

const server = app.listen(PORT, () => {
  logger.info('chat-notification-service listening (Notifications + Firebase FCM)', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      Promise.allSettled([
        consumerHandle?.disconnect(),
        redis.quit(),
        db.destroy(),
      ]).finally(() => process.exit(0));
    });
  });
}
