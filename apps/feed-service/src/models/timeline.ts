import { FANOUT_CHUNK_SIZE, redis } from '../config';

export function timelineKey(userId: string): string {
  return `feed:home:${userId}`;
}

export const TimelineModel = {
  getPostIds(userId: string, offset: number, limit: number) {
    return redis.zrevrange(timelineKey(userId), offset, offset + limit - 1);
  },

  async exists(userId: string): Promise<boolean> {
    return (await redis.exists(timelineKey(userId))) > 0;
  },

  async clearTimeline(userId: string): Promise<void> {
    await redis.del(timelineKey(userId)).catch(() => {});
  },

  async pushToTimelines(userIds: string[], postId: string, createdAt: number) {
    for (let i = 0; i < userIds.length; i += FANOUT_CHUNK_SIZE) {
      const chunk = userIds.slice(i, i + FANOUT_CHUNK_SIZE);
      const pipeline = redis.pipeline();
      for (const uid of chunk) {
        const key = timelineKey(uid);
        pipeline.zadd(key, createdAt, postId);
        pipeline.zremrangebyrank(key, 0, -501);
        pipeline.expire(key, 3600);
      }
      await pipeline.exec();
    }
  },

  async removeFromTimelines(userIds: string[], postId: string) {
    for (let i = 0; i < userIds.length; i += FANOUT_CHUNK_SIZE) {
      const chunk = userIds.slice(i, i + FANOUT_CHUNK_SIZE);
      const pipeline = redis.pipeline();
      for (const uid of chunk) {
        pipeline.zrem(timelineKey(uid), postId);
      }
      await pipeline.exec();
    }
  },

  warmTimeline(userId: string, posts: Array<Record<string, unknown>>) {
    if (posts.length === 0) return;
    const key = timelineKey(userId);
    const pipeline = redis.pipeline();
    for (const p of posts) {
      const score = new Date(String(p.created_at)).getTime() || Date.now();
      pipeline.zadd(key, score, String(p.id));
    }
    pipeline.expire(key, 3600);
    pipeline.exec().catch(() => {});
  },
};
