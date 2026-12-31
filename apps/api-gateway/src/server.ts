import express from 'express';
import { createHealthRouter, disableApiCaching } from '@infliq/shared';
import { logger, PORT, redis, serviceTargets } from './config';
import { corsMiddleware, rateLimitMiddleware, securityMiddleware } from './middlewares';
import { apiVersionMiddleware } from './middlewares/apiVersion';
import mainRoutes from './routes/mainRoutes';
import { startTypesenseSyncLoop } from './services/typesenseService';

const app = express();
disableApiCaching(app);
app.set('trust proxy', 1);
app.use(securityMiddleware);
app.use(corsMiddleware);
app.use(apiVersionMiddleware);
app.use(rateLimitMiddleware);

app.use(
  createHealthRouter('api-gateway', async () => {
    await redis.ping();
    return true;
  }) as unknown as express.RequestHandler
);
app.use(mainRoutes);
startTypesenseSyncLoop();

app.use((_req, res) => {
  res.status(404).json({ success: false, code: 'NOT_FOUND', error: 'Route not found' });
});

const server = app.listen(PORT, () => {
  logger.info('API Gateway listening', { port: PORT, docs: `http://localhost:${PORT}/docs`, targets: serviceTargets });
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    server.close(() => {
      redis.quit().finally(() => process.exit(0));
    });
  });
}
