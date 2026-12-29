import express from 'express';
import helmet from 'helmet';
import { createHealthRouter, disableApiCaching } from '@infliq/shared';
import { db, logger, PORT, redis } from './config';
import { errorHandler } from './middlewares';
import mainRoutes from './routes/mainRoutes';

const app = express();
disableApiCaching(app);
app.use(helmet());
app.use(express.json({ limit: '512kb' }));

app.use(
  createHealthRouter('social-graph-service', async () => {
    await db.raw('SELECT 1');
    await redis.ping();
    return true;
  })
);

app.use(mainRoutes);
app.use(errorHandler);

const server = app.listen(PORT, () => {
  logger.info('social-graph-service listening', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      Promise.allSettled([db.destroy(), redis.quit()]).finally(() => process.exit(0));
    });
  });
}
