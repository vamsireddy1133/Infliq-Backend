import knex, { type Knex } from 'knex';

export function createDb(databaseUrl: string, migrationsDir?: string): Knex {
  const useSsl = process.env.DB_SSL === 'true' || databaseUrl.includes('sslmode=require');
  return knex({
    client: 'pg',
    connection: useSsl
      ? { connectionString: databaseUrl, ssl: { rejectUnauthorized: false } }
      : databaseUrl,
    pool: {
      min: Number(process.env.DB_POOL_MIN || 2),
      max: Number(process.env.DB_POOL_MAX || 10),
    },
    ...(migrationsDir
      ? {
          migrations: {
            directory: migrationsDir,
            tableName: 'knex_migrations',
          },
        }
      : {}),
  });
}
