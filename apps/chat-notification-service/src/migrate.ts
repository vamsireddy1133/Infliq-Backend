import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { createDb, createLogger } from '@infliq/shared';

const logger = createLogger('chat-notification-service:migrate');
const dbUrl =
  process.env.DATABASE_URL ||
  process.env.NOTIFICATIONS_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/infliq_notifications';

async function run() {
  const db = createDb(dbUrl, path.resolve(__dirname, '../migrations'));
  try {
    const [batch, log] = await db.migrate.latest();
    logger.info('Migrations complete', { batch, migrations: log });
  } finally {
    await db.destroy();
  }
}

run().catch((err) => {
  logger.error('Migration failed', { error: err.message });
  process.exit(1);
});
