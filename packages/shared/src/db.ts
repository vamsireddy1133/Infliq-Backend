import knex, { type Knex } from 'knex';

export function createDb(databaseUrl: string, migrationsDir?: string): Knex {
  let schema: string | undefined;
  let cleanUrl = databaseUrl;
  let urlRequestsSsl = false;

  try {
    const parsed = new URL(databaseUrl);
    const schemaParam = parsed.searchParams.get('schema');
    if (schemaParam) {
      schema = schemaParam;
      parsed.searchParams.delete('schema');
    }
    const sslMode = parsed.searchParams.get('sslmode');
    if (sslMode && sslMode !== 'disable') {
      urlRequestsSsl = true;
      parsed.searchParams.delete('sslmode');
    }
    cleanUrl = parsed.toString();
  } catch {
    // Use raw URL as-is
  }

  const useSsl = process.env.DB_SSL === 'true' || urlRequestsSsl;
  return knex({
    client: 'pg',
    connection: useSsl
      ? { connectionString: cleanUrl, ssl: { rejectUnauthorized: false } }
      : cleanUrl,
    ...(schema ? { searchPath: [schema, 'public'] } : {}),
    pool: {
      min: Number(process.env.DB_POOL_MIN || 2),
      max: Number(process.env.DB_POOL_MAX || 10),
    },
    ...(migrationsDir
      ? {
          migrations: {
            directory: migrationsDir,
            tableName: 'knex_migrations',
            ...(schema ? { schemaName: schema } : {}),
          },
        }
      : {}),
  });
}
