import { redis } from '../config';

export function timelineKey(userId: string): string {
  return `feed:home:${userId}`;
}

export const TimelineModel = {
  getPostIds(userId: string, offset: number, limit: number) {
    return redis.zrevrange(timelineKey(userId), offset, offset + limit - 1);
  },

  async pushToTimelines(userIds: string[], postId: string, createdAt: number) {
    const pipeline = redis.pipeline();
    for (const uid of userIds) {
      const key = timelineKey(uid);
      pipeline.zadd(key, createdAt, postId);
      pipeline.zremrangebyrank(key, 0, -501);
    }
    await pipeline.exec();
  },

  async removeFromTimelines(userIds: string[], postId: string) {
    if (userIds.length === 0) return;
    const pipeline = redis.pipeline();
    for (const uid of userIds) {
      pipeline.zrem(timelineKey(uid), postId);
    }
    await pipeline.exec();
  },

  warmTimeline(userId: string, posts: Array<Record<string, unknown>>) {
    if (posts.length === 0) return;
    const pipeline = redis.pipeline();
    for (const p of posts) {
      const score = new Date(String(p.created_at)).getTime() || Date.now();
      pipeline.zadd(timelineKey(userId), score, String(p.id));
    }
    pipeline.exec().catch(() => {});
  },
};
