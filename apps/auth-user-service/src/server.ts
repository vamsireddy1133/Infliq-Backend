import express from 'express';
import helmet from 'helmet';
import { createHealthRouter, disableApiCaching } from '@infliq/shared';
import { db, kafkaProducer, logger, PORT, redis } from './config';
import { errorHandler } from './middlewares';
import mainRoutes from './routes/mainRoutes';

const app = express();
app.set('trust proxy', true);
disableApiCaching(app);
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

app.use(
  createHealthRouter('auth-user-service', async () => {
    await db.raw('SELECT 1');
    await redis.ping();
    return true;
  })
);

app.use(mainRoutes);
app.use(errorHandler);

const server = app.listen(PORT, () => {
  logger.info('auth-user-service listening', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      Promise.allSettled([kafkaProducer.disconnect(), db.destroy(), redis.quit()]).finally(() => process.exit(0));
    });
  });
}
