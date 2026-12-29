import express from 'express';
import helmet from 'helmet';
import { createHealthRouter, disableApiCaching } from '@infliq/shared';
import { db, logger, PORT } from './config';
import { errorHandler, rawBodyJsonParser } from './middlewares';
import mainRoutes from './routes/mainRoutes';

const app = express();
disableApiCaching(app);
app.use(helmet());
app.use(rawBodyJsonParser);
app.use(express.urlencoded({ extended: true })); // Easebuzz webhooks/callbacks post form-urlencoded

app.use(
  createHealthRouter('payment-service', async () => {
    await db.raw('SELECT 1');
    return true;
  })
);

app.use(mainRoutes);
app.use(errorHandler);

const server = app.listen(PORT, () => {
  logger.info('payment-service listening (Easebuzz)', { port: PORT });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      db.destroy().finally(() => process.exit(0));
    });
  });
}
