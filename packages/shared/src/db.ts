import knex, { type Knex } from 'knex';
import { Signer } from '@aws-sdk/rds-signer';

export function createDb(databaseUrl: string, migrationsDir?: string): Knex {
  let schema: string | undefined;
  let cleanUrl = databaseUrl;
  let urlRequestsSsl = false;
  let urlRequestsIam = false;
  let parsedUrl: URL | null = null;

  try {
    const parsed = new URL(databaseUrl);
    parsedUrl = parsed;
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
    const authParam = parsed.searchParams.get('auth');
    if (authParam && authParam.toLowerCase() === 'iam') {
      urlRequestsIam = true;
      parsed.searchParams.delete('auth');
    }
    cleanUrl = parsed.toString();
  } catch {
    // Use raw URL as-is
  }

  const useSsl = process.env.DB_SSL === 'true' || urlRequestsSsl;
  const useIamAuth =
    process.env.DB_AUTH_MODE?.toLowerCase() === 'iam' ||
    process.env.RDS_IAM_AUTH === 'true' ||
    urlRequestsIam;

  let connection: Knex.Config['connection'];

  if (useIamAuth && parsedUrl) {
    const host = parsedUrl.hostname;
    const port = Number(parsedUrl.port || 5432);
    const user = decodeURIComponent(parsedUrl.username || 'postgres');
    const database = parsedUrl.pathname.replace(/^\//, '') || 'postgres';
    const region = process.env.RDS_REGION || process.env.AWS_REGION || 'ap-south-2';

    const signer = new Signer({
      region,
      hostname: host,
      port,
      username: user,
    });

    // pg v8 natively supports an async password provider function, called on
    // every new pool connection so 15-minute RDS IAM token expiry never breaks the pool.
    connection = {
      host,
      port,
      database,
      user,
      password: () => signer.getAuthToken(),
      ssl: { rejectUnauthorized: false },
    };
  } else {
    connection = useSsl
      ? { connectionString: cleanUrl, ssl: { rejectUnauthorized: false } }
      : cleanUrl;
  }

  return knex({
    client: 'pg',
    connection,
    ...(schema ? { searchPath: [schema, 'public'] } : {}),
    pool: {
      min: Number(process.env.DB_POOL_MIN || 1),
      max: Number(process.env.DB_POOL_MAX || 5),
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
