import { db } from '../config';

export const FollowModel = {
  async follow(followerId: string, followingId: string): Promise<boolean> {
    const inserted = await db('follows')
      .insert({ follower_id: followerId, following_id: followingId })
      .onConflict(['follower_id', 'following_id'])
      .ignore()
      .returning('follower_id');
    return inserted.length > 0;
  },

  unfollow(followerId: string, followingId: string) {
    return db('follows').where({ follower_id: followerId, following_id: followingId }).del();
  },

  async isFollowing(followerId: string, followingId: string): Promise<boolean> {
    if (!followerId || !followingId) return false;
    const row = await db('follows').where({ follower_id: followerId, following_id: followingId }).first();
    return Boolean(row);
  },

  getFollowers(userId: string, limit: number, offset: number) {
    return db('follows').where({ following_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  getFollowing(userId: string, limit: number, offset: number) {
    return db('follows').where({ follower_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  getFollowingIds(userId: string, limit = 5000) {
    return db('follows').where({ follower_id: userId }).select('following_id').limit(limit);
  },

  getFollowerIds(userId: string, limit = 10000) {
    return db('follows').where({ following_id: userId }).select('follower_id').limit(limit);
  },

  async getFollowerCount(userId: string): Promise<number> {
    const [{ count }] = await db('follows').where({ following_id: userId }).count('* as count');
    return Number(count || 0);
  },

  async getCelebrityFollowingIds(userId: string, threshold: number): Promise<string[]> {
    const rows = await db('follows as f1')
      .join('follows as f2', 'f1.following_id', 'f2.following_id')
      .where('f1.follower_id', userId)
      .groupBy('f1.following_id')
      .havingRaw('COUNT(f2.follower_id) >= ?', [threshold])
      .select('f1.following_id')
      .limit(200);
    return rows.map((r: Record<string, unknown>) => String(r.following_id));
  },

  async getStats(userId: string) {
    const [{ count: followersCount }] = await db('follows').where({ following_id: userId }).count('* as count');
    const [{ count: followingCount }] = await db('follows').where({ follower_id: userId }).count('* as count');
    return {
      followersCount: Number(followersCount || 0),
      followingCount: Number(followingCount || 0),
    };
  },
};
