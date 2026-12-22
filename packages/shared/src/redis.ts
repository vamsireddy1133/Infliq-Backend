import Redis from 'ioredis';

export function createRedisClient(url = process.env.REDIS_URL || 'redis://localhost:6379'): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 500, 10000),
  });
  client.on('error', () => {
    // Prevent unhandled error event crashes/spam when Redis is temporarily unavailable
  });
  return client;
}

export function getBullRedisOptions(url = process.env.REDIS_URL || 'redis://localhost:6379') {
  const parsed = new URL(url);
  return {
    host: parsed.hostname || 'localhost',
    port: Number(parsed.port || 6379),
    password: parsed.password || undefined,
    db: parsed.pathname && parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : 0,
    maxRetriesPerRequest: null as null,
  };
}
