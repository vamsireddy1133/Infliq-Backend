import express from 'express';
import helmet from 'helmet';
import { createHealthRouter } from '@infliq/shared';
import { logger, PORT, redis, subscriber } from './config';
import { errorHandler } from './middlewares';
import mainRoutes from './routes/mainRoutes';
import { startFanoutSubscriber } from './services/fanoutService';

const app = express();
app.use(helmet());
app.use(express.json({ limit: '512kb' }));

app.use(
  createHealthRouter('feed-service', async () => {
    await redis.ping();
    return true;
  })
);

startFanoutSubscriber();
app.use(mainRoutes);
app.use(errorHandler);

const server = app.listen(PORT, () => {
  logger.info('feed-service listening', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      Promise.allSettled([redis.quit(), subscriber.quit()]).finally(() => process.exit(0));
    });
  });
}
